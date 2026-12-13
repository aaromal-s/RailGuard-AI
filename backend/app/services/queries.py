from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from backend.app.db.models import (
    Assessment,
    Corridor,
    Inspection,
    MaintenanceEvent,
    MaintenanceHistoryCoverage,
    ModelVersion,
    SeverityReview,
    TrackSegment,
    User,
    WorkOrder,
)
from backend.app.schemas.corridors import LatestAssessmentSummary, SegmentSummaryOut
from backend.app.services.priority import compute_priority_ranking


def build_segment_summaries(
    db: Session,
    *,
    segment_id: int | None = None,
    corridor_code: str | None = None,
    track_code: str | None = None,
    severity: str | None = None,
    min_chainage_m: float | None = None,
    max_chainage_m: float | None = None,
) -> list[SegmentSummaryOut]:
    stmt = select(TrackSegment, Corridor).join(Corridor, TrackSegment.corridor_id == Corridor.id)
    if segment_id is not None:
        stmt = stmt.where(TrackSegment.id == segment_id)
    if corridor_code:
        stmt = stmt.where(Corridor.code == corridor_code)
    if track_code:
        stmt = stmt.where(TrackSegment.track_code == track_code)
    if min_chainage_m is not None:
        stmt = stmt.where(TrackSegment.end_chainage_m >= min_chainage_m)
    if max_chainage_m is not None:
        stmt = stmt.where(TrackSegment.start_chainage_m <= max_chainage_m)
    stmt = stmt.order_by(Corridor.code.asc(), TrackSegment.track_code.asc(), TrackSegment.start_chainage_m.asc())

    rows = db.execute(stmt).all()
    if not rows:
        return []

    seg_ids = [seg.id for seg, _ in rows]

    # Current assessments per segment
    current_assessments = {
        a.segment_id: a
        for a in db.scalars(
            select(Assessment).where(Assessment.segment_id.in_(seg_ids), Assessment.is_current_for_segment.is_(True))
        ).all()
    }
    insp_ids = [a.inspection_id for a in current_assessments.values()]
    inspections_by_id = {
        i.id: i
        for i in db.scalars(select(Inspection).where(Inspection.id.in_(insp_ids))).all()
    } if insp_ids else {}

    # Latest review per inspection
    reviews_by_insp: dict[int, SeverityReview] = {}
    if insp_ids:
        for r in db.scalars(
            select(SeverityReview)
            .where(SeverityReview.inspection_id.in_(insp_ids))
            .order_by(SeverityReview.reviewed_at.desc(), SeverityReview.id.desc())
        ).all():
            if r.inspection_id not in reviews_by_insp:
                reviews_by_insp[r.inspection_id] = r

    models_by_id = {m.id: m for m in db.scalars(select(ModelVersion)).all()}

    # Open work order counts
    open_wo_counts: dict[int, int] = dict(
        db.execute(
            select(WorkOrder.segment_id, func.count(WorkOrder.id))
            .where(WorkOrder.segment_id.in_(seg_ids), WorkOrder.status != "Closed")
            .group_by(WorkOrder.segment_id)
        ).all()
    )

    out: list[SegmentSummaryOut] = []
    for seg, corr in rows:
        a = current_assessments.get(seg.id)
        if a is not None:
            insp = inspections_by_id.get(a.inspection_id)
            rev = reviews_by_insp.get(a.inspection_id)
            mv = models_by_id.get(a.model_version_id)
            eff_grade = rev.grade if rev else a.predicted_grade
            ver_status = "verified" if rev else "awaiting_review"
            latest = LatestAssessmentSummary(
                assessment_id=a.id,
                inspection_id=a.inspection_id,
                observed_at=insp.observed_at if insp else None,
                available_at=insp.available_at if insp else None,
                measurement_basis=insp.measurement_basis if insp else None,
                segment_length_m=insp.segment_length_m if insp else None,
                quality_status=insp.quality_status if insp else None,
                predicted_grade=a.predicted_grade,
                verified_grade=rev.grade if rev else None,
                effective_grade=eff_grade,
                verification_status=ver_status,
                observed_longitudinal_mm=a.observed_longitudinal_mm,
                observed_gauge_mm=insp.gauge_deviation_mm if insp else None,
                observed_alignment_mm=insp.alignment_deviation_mm if insp else None,
                observed_cross_level_mm=insp.cross_level_mm if insp else None,
                observed_twist_mm=insp.twist_mm if insp else None,
                forecast_longitudinal_mm=a.forecast_longitudinal_mm,
                forecasted_change_mm=a.forecasted_change_mm,
                horizon_days=a.horizon_days,
                forecast_target_date=a.forecast_target_date,
                forecast_status=a.forecast_status,
                forecast_status_reason=a.forecast_status_reason,
                priority_reason=a.priority_reason,
                priority_policy_version=a.priority_policy_version,
                model_version_tag=mv.version_tag if mv else None,
                class_probabilities=a.class_probabilities_json or {},
                shap_explanation=a.shap_explanation_json or {},
            )
        else:
            latest = LatestAssessmentSummary()

        if severity and latest.effective_grade != severity:
            continue

        out.append(
            SegmentSummaryOut(
                id=seg.id,
                corridor_id=seg.corridor_id,
                corridor_code=corr.code,
                track_code=seg.track_code,
                segment_code=seg.segment_code,
                start_chainage_m=seg.start_chainage_m,
                end_chainage_m=seg.end_chainage_m,
                length_m=seg.length_m,
                track_type=seg.track_type,
                traffic_exposure_value=seg.traffic_exposure_value,
                traffic_exposure_unit=seg.traffic_exposure_unit,
                traffic_exposure_period=seg.traffic_exposure_period,
                geometry_geojson=seg.geometry_geojson,
                latest=latest,
                open_work_order_count=int(open_wo_counts.get(seg.id, 0)),
            )
        )
    return out


def build_ranked_maintenance_queue(
    db: Session,
    *,
    corridor_code: str | None = None,
    track_code: str | None = None,
    severity: str | None = None,
    awaiting_review_only: bool = False,
    forecast_status: str | None = None,
) -> list[dict[str, Any]]:
    summaries = build_segment_summaries(
        db,
        corridor_code=corridor_code,
        track_code=track_code,
        severity=severity,
    )
    seg_ids = [s.id for s in summaries]
    open_wos: dict[int, WorkOrder] = {}
    if seg_ids:
        for wo in db.scalars(
            select(WorkOrder)
            .where(WorkOrder.segment_id.in_(seg_ids), WorkOrder.status != "Closed")
            .order_by(WorkOrder.created_at.desc())
        ).all():
            if wo.segment_id not in open_wos:
                open_wos[wo.segment_id] = wo

    ranked_rows = []
    for s in summaries:
        if awaiting_review_only and s.latest.verification_status != "awaiting_review":
            continue
        if forecast_status and s.latest.forecast_status != forecast_status:
            continue

        eff_grade = s.latest.effective_grade or "Normal"
        sort_key, _, reason = compute_priority_ranking(
            effective_grade=eff_grade,
            forecast_status=s.latest.forecast_status,
            forecasted_change_mm=s.latest.forecasted_change_mm,
            traffic_exposure_value=s.traffic_exposure_value,
            traffic_exposure_unit=s.traffic_exposure_unit,
            segment_code=s.segment_code,
            verification_status=s.latest.verification_status,
        )
        wo = open_wos.get(s.id)
        ranked_rows.append(
            (
                sort_key,
                {
                    "segment_id": s.id,
                    "segment_code": s.segment_code,
                    "corridor_code": s.corridor_code,
                    "track_code": s.track_code,
                    "start_chainage_m": s.start_chainage_m,
                    "end_chainage_m": s.end_chainage_m,
                    "track_type": s.track_type,
                    "traffic_exposure_value": s.traffic_exposure_value,
                    "traffic_exposure_unit": s.traffic_exposure_unit,
                    "assessment_id": s.latest.assessment_id,
                    "inspection_id": s.latest.inspection_id,
                    "observed_at": s.latest.observed_at,
                    "predicted_grade": s.latest.predicted_grade,
                    "verified_grade": s.latest.verified_grade,
                    "effective_grade": s.latest.effective_grade,
                    "verification_status": s.latest.verification_status,
                    "observed_longitudinal_mm": s.latest.observed_longitudinal_mm,
                    "forecast_longitudinal_mm": s.latest.forecast_longitudinal_mm,
                    "forecasted_change_mm": s.latest.forecasted_change_mm,
                    "horizon_days": s.latest.horizon_days,
                    "forecast_target_date": s.latest.forecast_target_date,
                    "forecast_status": s.latest.forecast_status,
                    "forecast_status_reason": s.latest.forecast_status_reason,
                    "priority_policy_version": s.latest.priority_policy_version,
                    "priority_reason": s.latest.priority_reason or reason,
                    "open_work_order_id": wo.id if wo else None,
                    "open_work_order_status": wo.status if wo else None,
                },
            )
        )

    ranked_rows.sort(key=lambda pair: pair[0])
    return [row for _, row in ranked_rows]

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from backend.app.api.deps import get_current_user, require_roles
from backend.app.db.models import (
    Assessment,
    Corridor,
    CorridorForecast,
    Inspection,
    MaintenanceEvent,
    MaintenanceHistoryCoverage,
    SeverityReview,
    TrackSegment,
    User,
    WorkOrder,
)
from backend.app.db.session import get_db
from backend.app.schemas.corridors import (
    CorridorOut,
    InspectionHistoryItem,
    MaintenanceEventItem,
    ReinspectionRequest,
    SegmentDetailOut,
    SegmentSummaryOut,
)
from backend.app.services.audit import log_audit_event
from backend.app.services.queries import build_segment_summaries

router = APIRouter(tags=["corridors-segments"])


@router.get("/corridors", response_model=list[CorridorOut])
def list_corridors(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    corridors = db.scalars(select(Corridor).order_by(Corridor.code.asc())).all()
    tracks_by_corridor: dict[int, set[str]] = {}
    for cid, track_code in db.execute(select(TrackSegment.corridor_id, TrackSegment.track_code).distinct()).all():
        tracks_by_corridor.setdefault(cid, set()).add(track_code)
    result = []
    for c in corridors:
        tracks = sorted(tracks_by_corridor.get(c.id, set()))
        result.append(
            CorridorOut(
                id=c.id,
                code=c.code,
                name=c.name,
                description=c.description,
                default_segment_length_m=c.default_segment_length_m,
                default_horizon_days=c.default_horizon_days,
                tracks=tracks,
            )
        )
    return result


@router.get("/segments", response_model=list[SegmentSummaryOut])
def list_segments(
    corridor: str | None = Query(default=None),
    track: str | None = Query(default=None),
    severity: str | None = Query(default=None),
    min_chainage_m: float | None = Query(default=None),
    max_chainage_m: float | None = Query(default=None),
    inspected_after: str | None = Query(default=None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    items = build_segment_summaries(
        db,
        corridor_code=corridor,
        track_code=track,
        severity=severity,
        min_chainage_m=min_chainage_m,
        max_chainage_m=max_chainage_m,
    )
    if inspected_after:
        items = [
            s
            for s in items
            if s.latest.observed_at is not None and s.latest.observed_at.isoformat() >= inspected_after
        ]
    return items


@router.get("/segments/{segment_id}", response_model=SegmentDetailOut)
def get_segment_detail(
    segment_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    seg = db.get(TrackSegment, segment_id)
    if seg is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Segment not found")

    all_summaries = build_segment_summaries(db, segment_id=segment_id)
    summary = all_summaries[0] if all_summaries else None
    if summary is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Segment summary not found")

    events = db.scalars(
        select(MaintenanceEvent)
        .where(MaintenanceEvent.segment_id == segment_id)
        .order_by(MaintenanceEvent.completed_at.desc())
    ).all()
    coverages = db.scalars(
        select(MaintenanceHistoryCoverage)
        .where(MaintenanceHistoryCoverage.segment_id == segment_id)
        .order_by(MaintenanceHistoryCoverage.covered_to.desc())
    ).all()
    wos = db.scalars(
        select(WorkOrder)
        .where(WorkOrder.segment_id == segment_id, WorkOrder.status != "Closed")
        .order_by(WorkOrder.created_at.desc())
    ).all()

    return SegmentDetailOut(
        segment=summary,
        maintenance_events=[
            MaintenanceEventItem(
                id=e.id,
                activity_type=e.activity_type,
                geometry_changed=e.geometry_changed,
                completed_at=e.completed_at,
                available_at=e.available_at,
                notes=e.notes,
                work_order_id=e.work_order_id,
            )
            for e in events
        ],
        maintenance_coverages=[
            {
                "id": c.id,
                "covered_from": c.covered_from,
                "covered_to": c.covered_to,
                "known_from": c.known_from,
                "source_note": c.source_note,
            }
            for c in coverages
        ],
        open_work_orders=[
            {
                "id": w.id,
                "title": w.title,
                "status": w.status,
                "priority_grade_snapshot": w.priority_grade_snapshot,
                "created_at": w.created_at,
            }
            for w in wos
        ],
    )


@router.get("/segments/{segment_id}/history")
def get_segment_history(
    segment_id: int,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    seg = db.get(TrackSegment, segment_id)
    if seg is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Segment not found")

    total = int(
        db.scalar(select(func.count(Inspection.id)).where(Inspection.segment_id == segment_id)) or 0
    )
    offset = (page - 1) * page_size
    page_insps = db.scalars(
        select(Inspection)
        .where(Inspection.segment_id == segment_id)
        .order_by(Inspection.observed_at.desc(), Inspection.id.desc())
        .offset(offset)
        .limit(page_size)
    ).all()

    insp_ids = [i.id for i in page_insps]
    assessments_by_insp = {}
    if insp_ids:
        for a in db.scalars(
            select(Assessment)
            .where(Assessment.inspection_id.in_(insp_ids))
            .order_by(Assessment.predicted_at.desc())
        ).all():
            if a.inspection_id not in assessments_by_insp:
                assessments_by_insp[a.inspection_id] = a

    reviews_by_insp: dict[int, list[dict]] = {}
    if insp_ids:
        raw_reviews = db.scalars(
            select(SeverityReview)
            .where(SeverityReview.inspection_id.in_(insp_ids))
            .order_by(SeverityReview.reviewed_at.desc(), SeverityReview.id.desc())
        ).all()
        reviewer_ids = {r.reviewer_id for r in raw_reviews}
        users_by_id = (
            {u.id: u.full_name for u in db.scalars(select(User).where(User.id.in_(reviewer_ids))).all()}
            if reviewer_ids
            else {}
        )
        for r in raw_reviews:
            reviews_by_insp.setdefault(r.inspection_id, []).append(
                {
                    "id": r.id,
                    "grade": r.grade,
                    "is_correction": r.is_correction,
                    "correction_reason": r.correction_reason,
                    "reviewer_name": users_by_id.get(r.reviewer_id, "Unknown"),
                    "reviewed_at": r.reviewed_at,
                }
            )

    items = []
    for i in page_insps:
        a = assessments_by_insp.get(i.id)
        revs = reviews_by_insp.get(i.id, [])
        items.append(
            InspectionHistoryItem(
                inspection_id=i.id,
                source_system=i.source_system,
                source_record_id=i.source_record_id,
                observed_at=i.observed_at,
                available_at=i.available_at,
                measurement_basis=i.measurement_basis,
                segment_length_m=i.segment_length_m,
                quality_status=i.quality_status,
                quality_flags=i.quality_flags_json or [],
                gauge_deviation_mm=i.gauge_deviation_mm,
                longitudinal_level_abs_max_mm=i.longitudinal_level_abs_max_mm,
                alignment_deviation_mm=i.alignment_deviation_mm,
                cross_level_mm=i.cross_level_mm,
                twist_mm=i.twist_mm,
                twist_base_m=i.twist_base_m,
                predicted_grade=a.predicted_grade if a else None,
                verified_grade=revs[0]["grade"] if revs else None,
                forecast_longitudinal_mm=a.forecast_longitudinal_mm if a else None,
                forecasted_change_mm=a.forecasted_change_mm if a else None,
                forecast_status=a.forecast_status if a else None,
                reviews=revs,
            )
        )

    return {"items": items, "total": total, "page": page, "page_size": page_size}


@router.post("/segments/{segment_id}/request-reinspection")
def request_reinspection(
    segment_id: int,
    payload: ReinspectionRequest,
    user: User = Depends(require_roles("inspector", "planner", "admin")),
    db: Session = Depends(get_db),
):
    seg = db.get(TrackSegment, segment_id)
    if seg is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Segment not found")

    log_audit_event(
        db,
        actor_id=user.id,
        action="reinspection_requested",
        entity_type="track_segment",
        entity_id=seg.id,
        details={"segment_code": seg.segment_code, "reason": payload.reason},
    )
    db.commit()
    return {
        "status": "requested",
        "segment_id": seg.id,
        "segment_code": seg.segment_code,
        "reason": payload.reason,
    }


@router.get("/corridors/{corridor_id}/forecast")
def get_corridor_forecast(
    corridor_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    corridor = db.get(Corridor, corridor_id)
    if corridor is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Corridor not found")

    cf = db.scalar(
        select(CorridorForecast)
        .where(CorridorForecast.corridor_id == corridor_id)
        .order_by(CorridorForecast.generated_at.desc(), CorridorForecast.id.desc())
        .limit(1)
    )
    if cf is None:
        return {
            "corridor_id": corridor.id,
            "corridor_code": corridor.code,
            "corridor_name": corridor.name,
            "status": "insufficient_history",
            "status_reason": "No corridor forecast has been generated yet.",
            "observed_periods": 0,
            "coverage_ratio": 0.0,
            "observed_series": [],
            "forecast_series": [],
            "backtest_metrics": {},
        }

    return {
        "corridor_id": corridor.id,
        "corridor_code": corridor.code,
        "corridor_name": corridor.name,
        "generated_at": cf.generated_at,
        "period_unit": cf.period_unit,
        "status": cf.status,
        "status_reason": cf.status_reason,
        "observed_periods": cf.observed_periods,
        "coverage_ratio": cf.coverage_ratio,
        "observed_series": cf.observed_series_json,
        "forecast_series": cf.forecast_series_json,
        "backtest_metrics": cf.backtest_metrics_json,
    }


def _classify_deviation(mm_val: float | None) -> str:
    if mm_val is None:
        return "Normal"
    if mm_val >= 16.0:
        return "High"
    if mm_val >= 10.0:
        return "Moderate"
    if mm_val >= 6.0:
        return "Low"
    return "Normal"


@router.get("/corridors/{corridor_id}/timeline")
def get_corridor_timeline(
    corridor_id: int,
    track: str | None = Query(default=None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    corridor = db.get(Corridor, corridor_id)
    if corridor is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Corridor not found")

    seg_stmt = select(TrackSegment).where(TrackSegment.corridor_id == corridor_id)
    if track:
        seg_stmt = seg_stmt.where(TrackSegment.track_code == track)
    segs = db.scalars(seg_stmt.order_by(TrackSegment.track_code.asc(), TrackSegment.start_chainage_m.asc())).all()
    if not segs:
        return {"corridor_code": corridor.code, "periods": [], "snapshots": {}}

    seg_ids = [s.id for s in segs]
    insps = db.scalars(
        select(Inspection)
        .where(Inspection.segment_id.in_(seg_ids))
        .order_by(Inspection.observed_at.asc(), Inspection.id.asc())
    ).all()
    if not insps:
        return {"corridor_code": corridor.code, "periods": [], "snapshots": {}}

    insp_ids = [i.id for i in insps]
    assessments_by_insp: dict[int, Assessment] = {}
    for a in db.scalars(
        select(Assessment).where(Assessment.inspection_id.in_(insp_ids)).order_by(Assessment.predicted_at.desc())
    ).all():
        assessments_by_insp.setdefault(a.inspection_id, a)

    reviews_by_insp: dict[int, SeverityReview] = {}
    for r in db.scalars(
        select(SeverityReview).where(SeverityReview.inspection_id.in_(insp_ids)).order_by(SeverityReview.reviewed_at.desc())
    ).all():
        reviews_by_insp.setdefault(r.inspection_id, r)

    periods = sorted({i.observed_at.strftime("%Y-%m") for i in insps})
    # Keep at most last 18 monthly snapshots so UI scrubber stays fast & crisp
    if len(periods) > 18:
        periods = periods[-18:]

    # Build cumulative latest inspection per segment at each monthly cutoff
    insps_by_seg: dict[int, list[Inspection]] = {}
    for i in insps:
        insps_by_seg.setdefault(i.segment_id, []).append(i)

    snapshots: dict[str, dict] = {}
    for period in periods:
        seg_map: dict[str, dict] = {}
        counts = {"Normal": 0, "Low": 0, "Moderate": 0, "High": 0}
        long_vals: list[float] = []
        for seg in segs:
            latest_for_period = None
            for cand in insps_by_seg.get(seg.id, []):
                if cand.observed_at.strftime("%Y-%m") <= period:
                    latest_for_period = cand
                else:
                    break
            if latest_for_period is None:
                continue
            a = assessments_by_insp.get(latest_for_period.id)
            rev = reviews_by_insp.get(latest_for_period.id)
            grade = (
                rev.grade
                if rev
                else (a.predicted_grade if a else latest_for_period.source_label or _classify_deviation(latest_for_period.longitudinal_level_abs_max_mm))
            )
            counts[grade] = counts.get(grade, 0) + 1
            long_vals.append(float(latest_for_period.longitudinal_level_abs_max_mm))
            seg_map[str(seg.id)] = {
                "effective_grade": grade,
                "observed_longitudinal_mm": round(float(latest_for_period.longitudinal_level_abs_max_mm), 2),
                "verification_status": "verified" if rev else "awaiting_review",
                "forecasted_change_mm": round(float(a.forecasted_change_mm), 2) if (a and a.forecasted_change_mm is not None) else None,
            }

        sorted_vals = sorted(long_vals)
        mid = len(sorted_vals) // 2
        median_mm = (
            round((sorted_vals[mid - 1] + sorted_vals[mid]) / 2.0, 2)
            if sorted_vals and len(sorted_vals) % 2 == 0
            else (round(sorted_vals[mid], 2) if sorted_vals else 0.0)
        )
        snapshots[period] = {
            "summary": {
                "normal": counts["Normal"],
                "warning": counts["Low"] + counts["Moderate"],
                "high": counts["High"],
                "median_mm": median_mm,
            },
            "segments": seg_map,
        }

    return {"corridor_code": corridor.code, "periods": periods, "snapshots": snapshots}

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

import pandas as pd
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.app.core.config import load_priority_policy
from backend.app.db.models import (
    Assessment,
    Corridor,
    CorridorForecast,
    Inspection,
    MaintenanceEvent,
    MaintenanceHistoryCoverage,
    ModelVersion,
    SeverityReview,
    TrackSegment,
)
from backend.app.services.priority import compute_priority_ranking
from ml.scoring.predictor import score_single_inspection
from ml.training.timeseries import backtest_and_forecast_corridor, build_corridor_monthly_panel


def _load_segment_scoring_frames(
    db: Session,
    segment_id: int,
) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame, TrackSegment]:
    seg = db.get(TrackSegment, segment_id)
    if seg is None:
        raise ValueError(f"TrackSegment {segment_id} not found")

    inspections = db.scalars(
        select(Inspection)
        .where(Inspection.segment_id == segment_id, Inspection.quality_status != "rejected")
        .order_by(Inspection.observed_at.asc())
    ).all()

    insp_rows = [
        {
            "id": i.id,
            "segment_id": i.segment_id,
            "observed_at": i.observed_at,
            "available_at": i.available_at,
            "measurement_basis": i.measurement_basis,
            "segment_length_m": i.segment_length_m,
            "quality_status": i.quality_status,
            "gauge_deviation_mm": i.gauge_deviation_mm,
            "longitudinal_level_abs_max_mm": i.longitudinal_level_abs_max_mm,
            "alignment_deviation_mm": i.alignment_deviation_mm,
            "cross_level_mm": i.cross_level_mm,
            "twist_mm": i.twist_mm,
            "twist_base_m": i.twist_base_m,
            "traffic_exposure_value": seg.traffic_exposure_value,
            "track_type": seg.track_type,
        }
        for i in inspections
    ]
    insp_df = pd.DataFrame(insp_rows)

    events = db.scalars(
        select(MaintenanceEvent).where(MaintenanceEvent.segment_id == segment_id)
    ).all()
    me_df = pd.DataFrame(
        [
            {
                "segment_id": e.segment_id,
                "geometry_changed": e.geometry_changed,
                "completed_at": e.completed_at,
                "available_at": e.available_at,
            }
            for e in events
        ]
    )

    covs = db.scalars(
        select(MaintenanceHistoryCoverage).where(MaintenanceHistoryCoverage.segment_id == segment_id)
    ).all()
    cov_df = pd.DataFrame(
        [
            {
                "segment_id": c.segment_id,
                "covered_from": c.covered_from,
                "covered_to": c.covered_to,
                "known_from": c.known_from,
            }
            for c in covs
        ]
    )

    return insp_df, me_df, cov_df, seg


def score_and_persist_inspection(
    db: Session,
    *,
    inspection_id: int,
    model_version_id: int,
    as_of_time: datetime | None = None,
) -> Assessment:
    insp = db.get(Inspection, inspection_id)
    if insp is None:
        raise ValueError(f"Inspection {inspection_id} not found")
    mv = db.get(ModelVersion, model_version_id)
    if mv is None:
        raise ValueError(f"ModelVersion {model_version_id} not found")

    policy = load_priority_policy()
    defaults = policy.get("defaults", {})
    policy_version = policy.get("policy_version", "priority-policy-v1.0")
    required_basis = defaults.get("required_measurement_basis", "EN_13848_D1_25M_CHORD")

    insp_df, me_df, cov_df, seg = _load_segment_scoring_frames(db, insp.segment_id)
    corridor = db.get(Corridor, seg.corridor_id)
    horizon_days = corridor.default_horizon_days if corridor else int(defaults.get("forecast_horizon_days", 30))
    req_len = corridor.default_segment_length_m if corridor else float(defaults.get("segment_length_m", 100.0))

    result = score_single_inspection(
        inspection_id=insp.id,
        inspections_df=insp_df,
        maintenance_events_df=me_df,
        coverage_df=cov_df,
        artifact_dir=mv.artifact_dir,
        required_basis=required_basis,
        required_segment_length_m=req_len,
        horizon_days=horizon_days,
        as_of_time=as_of_time,
    )

    # Check latest verified review on this inspection
    latest_review = db.scalar(
        select(SeverityReview)
        .where(SeverityReview.inspection_id == insp.id)
        .order_by(SeverityReview.reviewed_at.desc(), SeverityReview.id.desc())
    )
    effective_grade = latest_review.grade if latest_review else result["predicted_grade"]
    verification_status = "verified" if latest_review else "awaiting_review"

    _, scalar_score, priority_reason = compute_priority_ranking(
        effective_grade=effective_grade,
        forecast_status=result["forecast_status"],
        forecasted_change_mm=result["forecasted_change_mm"],
        traffic_exposure_value=seg.traffic_exposure_value,
        traffic_exposure_unit=seg.traffic_exposure_unit,
        segment_code=seg.segment_code,
        verification_status=verification_status,
    )

    # Upsert assessment for (inspection_id, model_version_id)
    assessment = db.scalar(
        select(Assessment).where(
            Assessment.inspection_id == insp.id,
            Assessment.model_version_id == mv.id,
        )
    )
    now = as_of_time or datetime.now(timezone.utc)

    if assessment is None:
        assessment = Assessment(
            inspection_id=insp.id,
            segment_id=insp.segment_id,
            model_version_id=mv.id,
            predicted_at=now,
            predicted_grade=result["predicted_grade"],
            class_probabilities_json=result["class_probabilities"],
            observed_longitudinal_mm=result["observed_longitudinal_mm"],
            forecast_longitudinal_mm=result["forecast_longitudinal_mm"],
            forecasted_change_mm=result["forecasted_change_mm"],
            horizon_days=result["horizon_days"],
            forecast_target_date=result["forecast_target_date"],
            forecast_status=result["forecast_status"],
            forecast_status_reason=result["forecast_status_reason"],
            shap_explanation_json=result["shap_explanation"],
            priority_policy_version=policy_version,
            priority_rank_score=scalar_score,
            priority_reason=priority_reason,
            is_current_for_segment=False,
        )
        db.add(assessment)
    else:
        assessment.predicted_at = now
        assessment.predicted_grade = result["predicted_grade"]
        assessment.class_probabilities_json = result["class_probabilities"]
        assessment.observed_longitudinal_mm = result["observed_longitudinal_mm"]
        assessment.forecast_longitudinal_mm = result["forecast_longitudinal_mm"]
        assessment.forecasted_change_mm = result["forecasted_change_mm"]
        assessment.horizon_days = result["horizon_days"]
        assessment.forecast_target_date = result["forecast_target_date"]
        assessment.forecast_status = result["forecast_status"]
        assessment.forecast_status_reason = result["forecast_status_reason"]
        assessment.shap_explanation_json = result["shap_explanation"]
        assessment.priority_policy_version = policy_version
        assessment.priority_rank_score = scalar_score
        assessment.priority_reason = priority_reason

    db.flush()
    refresh_segment_current_assessment(db, insp.segment_id)
    db.commit()
    db.refresh(assessment)
    return assessment


def refresh_segment_current_assessment(db: Session, segment_id: int) -> None:
    """
    Ensure `is_current_for_segment` points to the assessment belonging to the latest
    eligible inspection on this segment under the active model version, and recompute
    its priority_reason & forecast staleness after reviews or repairs.
    """
    seg = db.get(TrackSegment, segment_id)
    if seg is None:
        return
    active_model = db.scalar(select(ModelVersion).where(ModelVersion.status == "active"))
    if active_model is None:
        return

    all_seg_assessments = db.scalars(
        select(Assessment).where(Assessment.segment_id == segment_id)
    ).all()
    for a in all_seg_assessments:
        a.is_current_for_segment = False

    # Find latest eligible inspection that has an assessment under the active model
    stmt = (
        select(Assessment)
        .join(Inspection, Assessment.inspection_id == Inspection.id)
        .where(
            Assessment.segment_id == segment_id,
            Assessment.model_version_id == active_model.id,
            Inspection.quality_status != "rejected",
        )
        .order_by(Inspection.observed_at.desc(), Inspection.id.desc())
        .limit(1)
    )
    current = db.scalar(stmt)
    if current is None:
        return

    insp = db.get(Inspection, current.inspection_id)
    latest_review = db.scalar(
        select(SeverityReview)
        .where(SeverityReview.inspection_id == current.inspection_id)
        .order_by(SeverityReview.reviewed_at.desc(), SeverityReview.id.desc())
    )
    effective_grade = latest_review.grade if latest_review else current.predicted_grade
    verification_status = "verified" if latest_review else "awaiting_review"

    # Check if a geometry-changing repair happened after this inspection
    if insp is not None:
        post_repair = db.scalar(
            select(MaintenanceEvent)
            .where(
                MaintenanceEvent.segment_id == segment_id,
                MaintenanceEvent.geometry_changed.is_(True),
                MaintenanceEvent.completed_at > insp.observed_at,
            )
            .limit(1)
        )
        if post_repair is not None and current.forecast_status != "stale_repair":
            current.forecast_status = "stale_repair"
            current.forecast_longitudinal_mm = None
            current.forecasted_change_mm = None
            current.forecast_status_reason = (
                f"Geometry-changing repair ({post_repair.activity_type}) completed on "
                f"{post_repair.completed_at.strftime('%Y-%m-%d')} after this inspection; "
                "pre-repair forecast is stale until a comparable post-repair inspection is recorded."
            )

    _, scalar_score, priority_reason = compute_priority_ranking(
        effective_grade=effective_grade,
        forecast_status=current.forecast_status,
        forecasted_change_mm=current.forecasted_change_mm,
        traffic_exposure_value=seg.traffic_exposure_value,
        traffic_exposure_unit=seg.traffic_exposure_unit,
        segment_code=seg.segment_code,
        verification_status=verification_status,
    )
    current.priority_rank_score = scalar_score
    current.priority_reason = priority_reason
    current.is_current_for_segment = True


def recompute_corridor_forecast(db: Session, corridor_id: int, model_version_id: int) -> CorridorForecast:
    corridor = db.get(Corridor, corridor_id)
    if corridor is None:
        raise ValueError(f"Corridor {corridor_id} not found")

    segments = db.scalars(select(TrackSegment).where(TrackSegment.corridor_id == corridor_id)).all()
    seg_ids = [s.id for s in segments]
    inspections = db.scalars(
        select(Inspection)
        .where(Inspection.segment_id.in_(seg_ids), Inspection.quality_status != "rejected")
        .order_by(Inspection.observed_at.asc())
    ).all() if seg_ids else []

    insp_df = pd.DataFrame(
        [
            {
                "id": i.id,
                "segment_id": i.segment_id,
                "observed_at": i.observed_at,
                "measurement_basis": i.measurement_basis,
                "segment_length_m": i.segment_length_m,
                "quality_status": i.quality_status,
                "longitudinal_level_abs_max_mm": i.longitudinal_level_abs_max_mm,
            }
            for i in inspections
        ]
    )
    policy = load_priority_policy().get("defaults", {})
    panel_df = build_corridor_monthly_panel(
        insp_df,
        total_panel_segments=len(segments),
        required_basis=policy.get("required_measurement_basis", "EN_13848_D1_25M_CHORD"),
        segment_length_m=corridor.default_segment_length_m,
    )
    ts_res = backtest_and_forecast_corridor(
        panel_df,
        min_coverage=float(policy.get("min_corridor_panel_coverage", 0.60)),
        min_consecutive_periods=int(policy.get("min_corridor_consecutive_periods", 12)),
    )

    cf = CorridorForecast(
        corridor_id=corridor_id,
        model_version_id=model_version_id,
        generated_at=datetime.now(timezone.utc),
        period_unit="month",
        observed_series_json=ts_res["observed_series"],
        forecast_series_json=ts_res["forecast_series"],
        coverage_ratio=ts_res["coverage_ratio"],
        observed_periods=ts_res["observed_periods"],
        status=ts_res["status"],
        status_reason=ts_res["status_reason"],
        backtest_metrics_json=ts_res["backtest_metrics"],
    )
    db.add(cf)
    db.flush()
    return cf

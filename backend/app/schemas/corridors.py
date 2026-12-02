from __future__ import annotations

from datetime import datetime
from typing import Any
from pydantic import BaseModel


class CorridorOut(BaseModel):
    id: int
    code: str
    name: str
    description: str | None = None
    default_segment_length_m: float
    default_horizon_days: int
    tracks: list[str] = []


class LatestAssessmentSummary(BaseModel):
    assessment_id: int | None = None
    inspection_id: int | None = None
    observed_at: datetime | None = None
    available_at: datetime | None = None
    measurement_basis: str | None = None
    segment_length_m: float | None = None
    quality_status: str | None = None
    predicted_grade: str | None = None
    verified_grade: str | None = None
    effective_grade: str | None = None
    verification_status: str = "unassessed"  # unassessed | awaiting_review | verified
    observed_longitudinal_mm: float | None = None
    observed_gauge_mm: float | None = None
    observed_alignment_mm: float | None = None
    observed_cross_level_mm: float | None = None
    observed_twist_mm: float | None = None
    forecast_longitudinal_mm: float | None = None
    forecasted_change_mm: float | None = None
    horizon_days: int | None = None
    forecast_target_date: datetime | None = None
    forecast_status: str | None = None
    forecast_status_reason: str | None = None
    priority_reason: str | None = None
    priority_policy_version: str | None = None
    model_version_tag: str | None = None
    class_probabilities: dict[str, float] = {}
    shap_explanation: dict[str, Any] = {}


class SegmentSummaryOut(BaseModel):
    id: int
    corridor_id: int
    corridor_code: str
    track_code: str
    segment_code: str
    start_chainage_m: float
    end_chainage_m: float
    length_m: float
    track_type: str
    traffic_exposure_value: float | None = None
    traffic_exposure_unit: str | None = None
    traffic_exposure_period: str | None = None
    geometry_geojson: dict[str, Any] | None = None
    latest: LatestAssessmentSummary
    open_work_order_count: int = 0


class InspectionHistoryItem(BaseModel):
    inspection_id: int
    source_system: str
    source_record_id: str
    observed_at: datetime
    available_at: datetime
    measurement_basis: str
    segment_length_m: float
    quality_status: str
    quality_flags: list[str]
    gauge_deviation_mm: float | None = None
    longitudinal_level_abs_max_mm: float
    alignment_deviation_mm: float | None = None
    cross_level_mm: float | None = None
    twist_mm: float | None = None
    twist_base_m: float | None = None
    predicted_grade: str | None = None
    verified_grade: str | None = None
    forecast_longitudinal_mm: float | None = None
    forecasted_change_mm: float | None = None
    forecast_status: str | None = None
    reviews: list[dict[str, Any]] = []


class MaintenanceEventItem(BaseModel):
    id: int
    activity_type: str
    geometry_changed: bool
    completed_at: datetime
    available_at: datetime
    notes: str | None = None
    work_order_id: int | None = None


class SegmentDetailOut(BaseModel):
    segment: SegmentSummaryOut
    maintenance_events: list[MaintenanceEventItem] = []
    maintenance_coverages: list[dict[str, Any]] = []
    open_work_orders: list[dict[str, Any]] = []


class ReinspectionRequest(BaseModel):
    reason: str

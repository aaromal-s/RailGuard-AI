from __future__ import annotations

from datetime import datetime
from typing import Literal
from pydantic import BaseModel


class MaintenanceQueueItemOut(BaseModel):
    segment_id: int
    segment_code: str
    corridor_code: str
    track_code: str
    start_chainage_m: float
    end_chainage_m: float
    track_type: str
    traffic_exposure_value: float | None = None
    traffic_exposure_unit: str | None = None
    assessment_id: int | None = None
    inspection_id: int | None = None
    observed_at: datetime | None = None
    predicted_grade: str | None = None
    verified_grade: str | None = None
    effective_grade: str | None = None
    verification_status: str
    observed_longitudinal_mm: float | None = None
    forecast_longitudinal_mm: float | None = None
    forecasted_change_mm: float | None = None
    horizon_days: int | None = None
    forecast_target_date: datetime | None = None
    forecast_status: str | None = None
    forecast_status_reason: str | None = None
    priority_policy_version: str | None = None
    priority_reason: str | None = None
    open_work_order_id: int | None = None
    open_work_order_status: str | None = None


class WorkOrderCreateRequest(BaseModel):
    segment_id: int
    title: str
    description: str | None = None
    due_date: datetime | None = None
    assigned_to_id: int | None = None


class WorkOrderUpdateRequest(BaseModel):
    status: Literal["Open", "Assigned", "In Progress", "Closed"] | None = None
    assigned_to_id: int | None = None
    due_date: datetime | None = None
    note: str | None = None
    completion_notes: str | None = None
    geometry_changed: bool | None = None


class WorkOrderEventOut(BaseModel):
    id: int
    actor_id: int
    actor_name: str
    from_status: str | None = None
    to_status: str
    note: str | None = None
    created_at: datetime


class WorkOrderOut(BaseModel):
    id: int
    segment_id: int
    segment_code: str
    corridor_code: str
    track_code: str
    assessment_id: int | None = None
    policy_version: str
    title: str
    description: str | None = None
    status: str
    priority_grade_snapshot: str
    priority_reason_snapshot: str
    requested_by_id: int
    requested_by_name: str
    assigned_to_id: int | None = None
    assigned_to_name: str | None = None
    due_date: datetime | None = None
    closed_at: datetime | None = None
    completion_notes: str | None = None
    geometry_changed: bool | None = None
    created_at: datetime
    updated_at: datetime
    events: list[WorkOrderEventOut] = []


SimulationStrategy = Literal["risk_reduction", "speed_recovery", "prevent_drift"]


class PossessionSimulationRequest(BaseModel):
    corridor: str | None = None
    track: str | None = None
    possession_hours: float = 6.0
    max_budget_k: float = 60.0
    strategy: SimulationStrategy = "risk_reduction"
    include_with_open_wo: bool = False
    selected_segment_ids: list[int] | None = None


class SimulatedSegmentOut(BaseModel):
    segment_id: int
    segment_code: str
    corridor_code: str
    track_code: str
    start_chainage_m: float
    end_chainage_m: float
    length_m: float
    track_type: str
    traffic_exposure_value: float | None = None
    effective_grade: str
    after_grade: str
    forecast_status: str | None = None
    forecasted_change_mm: float | None = None
    vision_condition: str | None = None
    intervention_type: str
    estimated_hours: float
    estimated_cost_k: float
    before_longitudinal_mm: float
    after_longitudinal_mm: float
    before_tqi: float
    after_tqi: float
    tqi_gain: float
    before_speed_kmh: int
    after_speed_kmh: int
    line_speed_kmh: int
    tsr_lifted: bool
    before_ctri: int
    after_ctri: int
    ctri_reduction: int
    delay_saved_min: float
    priority_score: float
    selected: bool
    selection_mode: Literal["auto", "manual"]
    open_work_order_id: int | None = None
    open_work_order_status: str | None = None


class SimulationCorridorMetricsOut(BaseModel):
    segment_count: int
    avg_tqi: float
    avg_ctri: float
    avg_longitudinal_mm: float
    projected_30d_mean_mm: float
    high_risk_count: int
    restricted_segments_count: int
    min_speed_kmh: int
    total_delay_minutes_per_run: float


class SimulationSummaryDeltaOut(BaseModel):
    selected_count: int
    hours_used: float
    possession_hours_limit: float
    hours_utilization_pct: float
    budget_used_k: float
    max_budget_k: float
    budget_utilization_pct: float
    tqi_lift: float
    ctri_reduction_pct: float
    delay_minutes_saved_per_run: float
    tsrs_lifted_count: int
    high_risk_resolved_count: int
    drift_prevented_mm_total: float


class ChainageProfilePointOut(BaseModel):
    segment_id: int
    segment_code: str
    track_code: str
    chainage_label: str
    start_chainage_m: float
    before_speed_kmh: int
    after_speed_kmh: int
    before_longitudinal_mm: float
    after_longitudinal_mm: float
    selected: bool


class PossessionSimulationResponse(BaseModel):
    corridor_code: str
    track_filter: str | None = None
    strategy: SimulationStrategy
    manual_override: bool
    baseline: SimulationCorridorMetricsOut
    projected: SimulationCorridorMetricsOut
    delta: SimulationSummaryDeltaOut
    segments: list[SimulatedSegmentOut]
    chainage_profile: list[ChainageProfilePointOut]


class PossessionDispatchRequest(BaseModel):
    segment_ids: list[int]
    strategy: SimulationStrategy = "risk_reduction"
    possession_hours: float = 6.0
    due_date: datetime | None = None
    assigned_to_id: int | None = None
    note: str | None = None


class PossessionDispatchResponse(BaseModel):
    created_count: int
    skipped_count: int
    skipped_segment_codes: list[str]
    created_work_orders: list[WorkOrderOut]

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

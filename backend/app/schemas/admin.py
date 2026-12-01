from __future__ import annotations

from datetime import datetime
from typing import Any, Literal
from pydantic import BaseModel, EmailStr


class UserCreateRequest(BaseModel):
    email: EmailStr
    full_name: str
    password: str
    role: Literal["inspector", "planner", "admin"]


class UserUpdateRequest(BaseModel):
    full_name: str | None = None
    role: Literal["inspector", "planner", "admin"] | None = None
    is_active: bool | None = None
    password: str | None = None


class ModelVersionOut(BaseModel):
    id: int
    version_tag: str
    status: str
    classifier_name: str
    regressor_name: str
    timeseries_name: str
    schema_version: str
    training_period_start: datetime | None = None
    training_period_end: datetime | None = None
    test_period_start: datetime | None = None
    test_period_end: datetime | None = None
    provenance: dict[str, Any] = {}
    activated_at: datetime | None = None
    created_at: datetime


class AuditEventOut(BaseModel):
    id: int
    actor_id: int | None = None
    actor_email: str | None = None
    action: str
    entity_type: str
    entity_id: str
    details_json: dict[str, Any]
    created_at: datetime

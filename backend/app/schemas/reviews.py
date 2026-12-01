from __future__ import annotations

from datetime import datetime
from typing import Literal
from pydantic import BaseModel, model_validator


class ReviewCreateRequest(BaseModel):
    grade: Literal["Normal", "Low", "Moderate", "High"]
    correction_reason: str | None = None


class ReviewOut(BaseModel):
    id: int
    inspection_id: int
    reviewer_id: int
    reviewer_name: str
    grade: str
    is_correction: bool
    correction_reason: str | None = None
    reviewed_at: datetime
    available_at: datetime

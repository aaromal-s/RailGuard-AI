from __future__ import annotations

from datetime import datetime
from typing import Any
from pydantic import BaseModel


class ImportValidationIssue(BaseModel):
    row_number: int
    field: str
    severity: str  # error | warning | duplicate
    reason: str
    source_record_id: str | None = None


class ImportOut(BaseModel):
    id: int
    filename: str
    status: str
    total_rows: int
    accepted_rows: int
    duplicate_rows: int
    warning_rows: int
    error_rows: int
    created_at: datetime
    committed_at: datetime | None = None
    uploaded_by_name: str | None = None
    issues: list[ImportValidationIssue] = []
    preview_rows: list[dict[str, Any]] = []
    scoring_progress: dict[str, int] = {}


class ImportCommitOut(BaseModel):
    import_id: int
    status: str
    already_committed: bool
    inserted_inspections: int
    enqueued_jobs: int
    skipped_duplicates: int

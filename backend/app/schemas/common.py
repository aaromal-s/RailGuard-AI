from __future__ import annotations

from datetime import datetime
from typing import Generic, TypeVar
from pydantic import BaseModel

T = TypeVar("T")


class PaginatedResponse(BaseModel, Generic[T]):
    items: list[T]
    total: int
    page: int
    page_size: int


class ApiErrorDetail(BaseModel):
    code: str
    message: str
    field: str | None = None
    details: dict | None = None

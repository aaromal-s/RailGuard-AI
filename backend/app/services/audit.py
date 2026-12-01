from __future__ import annotations

from typing import Any
from sqlalchemy.orm import Session
from backend.app.db.models import AuditEvent


def log_audit_event(
    db: Session,
    *,
    actor_id: int | None,
    action: str,
    entity_type: str,
    entity_id: int | str,
    details: dict[str, Any] | None = None,
) -> AuditEvent:
    ev = AuditEvent(
        actor_id=actor_id,
        action=action,
        entity_type=entity_type,
        entity_id=str(entity_id),
        details_json=details or {},
    )
    db.add(ev)
    return ev

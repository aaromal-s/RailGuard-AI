from __future__ import annotations

from datetime import datetime, timezone
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.app.core.config import load_priority_policy
from backend.app.db.models import (
    Assessment,
    MaintenanceEvent,
    MaintenanceHistoryCoverage,
    SeverityReview,
    TrackSegment,
    WorkOrder,
    WorkOrderEvent,
)
from backend.app.services.audit import log_audit_event
from backend.app.services.scoring_service import refresh_segment_current_assessment


ALLOWED_TRANSITIONS = {
    "Open": {"Assigned", "In Progress", "Closed"},
    "Assigned": {"In Progress", "Closed"},
    "In Progress": {"Closed"},
    "Closed": set(),
}


def create_work_order(
    db: Session,
    *,
    segment_id: int,
    title: str,
    description: str | None,
    due_date: datetime | None,
    assigned_to_id: int | None,
    requested_by_id: int,
) -> WorkOrder:
    seg = db.get(TrackSegment, segment_id)
    if seg is None:
        raise ValueError("Segment not found")

    current_assessment = db.scalar(
        select(Assessment)
        .where(Assessment.segment_id == segment_id, Assessment.is_current_for_segment.is_(True))
    )
    policy_version = load_priority_policy().get("policy_version", "priority-policy-v1.0")

    grade_snapshot = "Unassessed"
    reason_snapshot = "Manual planner work order without active assessment"
    if current_assessment is not None:
        latest_rev = db.scalar(
            select(SeverityReview)
            .where(SeverityReview.inspection_id == current_assessment.inspection_id)
            .order_by(SeverityReview.reviewed_at.desc(), SeverityReview.id.desc())
        )
        grade_snapshot = latest_rev.grade if latest_rev else current_assessment.predicted_grade
        reason_snapshot = current_assessment.priority_reason
        policy_version = current_assessment.priority_policy_version

    initial_status = "Assigned" if assigned_to_id is not None else "Open"
    wo = WorkOrder(
        segment_id=segment_id,
        assessment_id=current_assessment.id if current_assessment else None,
        policy_version=policy_version,
        title=title,
        description=description,
        status=initial_status,
        priority_grade_snapshot=grade_snapshot,
        priority_reason_snapshot=reason_snapshot,
        requested_by_id=requested_by_id,
        assigned_to_id=assigned_to_id,
        due_date=due_date,
    )
    db.add(wo)
    db.flush()

    db.add(
        WorkOrderEvent(
            work_order_id=wo.id,
            actor_id=requested_by_id,
            from_status=None,
            to_status=initial_status,
            note=f"Work order created ({grade_snapshot})",
        )
    )
    log_audit_event(
        db,
        actor_id=requested_by_id,
        action="work_order_created",
        entity_type="work_order",
        entity_id=wo.id,
        details={
            "segment_code": seg.segment_code,
            "assessment_id": wo.assessment_id,
            "policy_version": policy_version,
            "status": initial_status,
        },
    )
    db.commit()
    db.refresh(wo)
    return wo


def update_work_order(
    db: Session,
    *,
    work_order_id: int,
    actor_id: int,
    new_status: str | None = None,
    assigned_to_id: int | None = None,
    due_date: datetime | None = None,
    note: str | None = None,
    completion_notes: str | None = None,
    geometry_changed: bool | None = None,
) -> WorkOrder:
    wo = db.get(WorkOrder, work_order_id)
    if wo is None:
        raise ValueError("Work order not found")

    old_status = wo.status
    target_status = new_status or old_status

    if target_status != old_status and target_status not in ALLOWED_TRANSITIONS.get(old_status, set()):
        raise ValueError(f"Invalid work order transition from '{old_status}' to '{target_status}'")

    if assigned_to_id is not None:
        wo.assigned_to_id = assigned_to_id
        if old_status == "Open" and new_status is None:
            target_status = "Assigned"

    if due_date is not None:
        wo.due_date = due_date

    now = datetime.now(timezone.utc)
    if target_status == "Closed":
        if not (completion_notes or "").strip():
            raise ValueError("completion_notes is required when closing a work order")
        geom_flag = True if geometry_changed is None else bool(geometry_changed)
        wo.closed_at = now
        wo.completion_notes = completion_notes
        wo.geometry_changed = geom_flag

        # Record MaintenanceEvent & extend MaintenanceHistoryCoverage
        me = MaintenanceEvent(
            segment_id=wo.segment_id,
            work_order_id=wo.id,
            activity_type=wo.title,
            geometry_changed=geom_flag,
            completed_at=now,
            available_at=now,
            notes=completion_notes,
            recorded_by_id=actor_id,
        )
        db.add(me)

        # Extend or add coverage window ending at now
        latest_cov = db.scalar(
            select(MaintenanceHistoryCoverage)
            .where(MaintenanceHistoryCoverage.segment_id == wo.segment_id)
            .order_by(MaintenanceHistoryCoverage.covered_to.desc())
        )
        if latest_cov is not None and latest_cov.covered_to < now:
            latest_cov.covered_to = now
        elif latest_cov is None:
            db.add(
                MaintenanceHistoryCoverage(
                    segment_id=wo.segment_id,
                    covered_from=wo.created_at,
                    covered_to=now,
                    known_from=now,
                    source_note=f"Work order #{wo.id} closure",
                )
            )

    wo.status = target_status
    wo.updated_at = now

    if target_status != old_status or note or completion_notes:
        db.add(
            WorkOrderEvent(
                work_order_id=wo.id,
                actor_id=actor_id,
                from_status=old_status,
                to_status=target_status,
                note=completion_notes if target_status == "Closed" else (note or f"Status updated to {target_status}"),
            )
        )

    db.flush()
    if target_status == "Closed" and wo.geometry_changed:
        # Pre-repair forecast becomes stale immediately
        refresh_segment_current_assessment(db, wo.segment_id)

    log_audit_event(
        db,
        actor_id=actor_id,
        action="work_order_updated",
        entity_type="work_order",
        entity_id=wo.id,
        details={
            "from_status": old_status,
            "to_status": target_status,
            "geometry_changed": wo.geometry_changed,
        },
    )
    db.commit()
    db.refresh(wo)
    return wo

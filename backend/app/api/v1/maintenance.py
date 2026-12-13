from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.app.api.deps import get_current_user, require_roles
from backend.app.db.models import Corridor, TrackSegment, User, WorkOrder
from backend.app.db.session import get_db
from backend.app.schemas.maintenance import (
    MaintenanceQueueItemOut,
    PossessionDispatchRequest,
    PossessionDispatchResponse,
    PossessionSimulationRequest,
    PossessionSimulationResponse,
    WorkOrderCreateRequest,
    WorkOrderEventOut,
    WorkOrderOut,
    WorkOrderUpdateRequest,
)
from backend.app.services.queries import build_ranked_maintenance_queue
from backend.app.services.simulator import dispatch_possession_plan, simulate_possession_plan
from backend.app.services.work_orders import create_work_order, update_work_order

router = APIRouter(tags=["maintenance-work-orders"])


def _serialize_work_order(db: Session, wo: WorkOrder) -> WorkOrderOut:
    seg = db.get(TrackSegment, wo.segment_id)
    corr = db.get(Corridor, seg.corridor_id) if seg else None
    users = {u.id: u.full_name for u in db.scalars(select(User)).all()}
    return WorkOrderOut(
        id=wo.id,
        segment_id=wo.segment_id,
        segment_code=seg.segment_code if seg else "",
        corridor_code=corr.code if corr else "",
        track_code=seg.track_code if seg else "",
        assessment_id=wo.assessment_id,
        policy_version=wo.policy_version,
        title=wo.title,
        description=wo.description,
        status=wo.status,
        priority_grade_snapshot=wo.priority_grade_snapshot,
        priority_reason_snapshot=wo.priority_reason_snapshot,
        requested_by_id=wo.requested_by_id,
        requested_by_name=users.get(wo.requested_by_id, "Unknown"),
        assigned_to_id=wo.assigned_to_id,
        assigned_to_name=users.get(wo.assigned_to_id) if wo.assigned_to_id else None,
        due_date=wo.due_date,
        closed_at=wo.closed_at,
        completion_notes=wo.completion_notes,
        geometry_changed=wo.geometry_changed,
        created_at=wo.created_at,
        updated_at=wo.updated_at,
        events=[
            WorkOrderEventOut(
                id=ev.id,
                actor_id=ev.actor_id,
                actor_name=users.get(ev.actor_id, "Unknown"),
                from_status=ev.from_status,
                to_status=ev.to_status,
                note=ev.note,
                created_at=ev.created_at,
            )
            for ev in wo.events
        ],
    )


@router.get("/maintenance/queue", response_model=list[MaintenanceQueueItemOut])
def get_maintenance_queue(
    corridor: str | None = Query(default=None),
    track: str | None = Query(default=None),
    severity: str | None = Query(default=None),
    awaiting_review: bool = Query(default=False),
    forecast_status: str | None = Query(default=None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rows = build_ranked_maintenance_queue(
        db,
        corridor_code=corridor,
        track_code=track,
        severity=severity,
        awaiting_review_only=awaiting_review,
        forecast_status=forecast_status,
    )
    return [MaintenanceQueueItemOut(**r) for r in rows]


@router.get("/work-orders")
def list_work_orders(
    status_filter: str | None = Query(default=None, alias="status"),
    corridor: str | None = Query(default=None),
    track: str | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    stmt = (
        select(WorkOrder)
        .join(TrackSegment, WorkOrder.segment_id == TrackSegment.id)
        .join(Corridor, TrackSegment.corridor_id == Corridor.id)
    )
    if status_filter:
        stmt = stmt.where(WorkOrder.status == status_filter)
    if corridor:
        stmt = stmt.where(Corridor.code == corridor)
    if track:
        stmt = stmt.where(TrackSegment.track_code == track)
    stmt = stmt.order_by(WorkOrder.created_at.desc(), WorkOrder.id.desc())

    all_wos = db.scalars(stmt).all()
    total = len(all_wos)
    start = (page - 1) * page_size
    items = [_serialize_work_order(db, wo) for wo in all_wos[start : start + page_size]]
    assignable_users = [
        {"id": u.id, "full_name": u.full_name, "role": u.role}
        for u in db.scalars(select(User).where(User.is_active.is_(True)).order_by(User.full_name.asc())).all()
    ]
    return {
        "items": items,
        "total": total,
        "page": page,
        "page_size": page_size,
        "assignable_users": assignable_users,
    }


@router.post("/work-orders", response_model=WorkOrderOut, status_code=status.HTTP_201_CREATED)
def create_new_work_order(
    payload: WorkOrderCreateRequest,
    user: User = Depends(require_roles("planner", "admin")),
    db: Session = Depends(get_db),
):
    try:
        wo = create_work_order(
            db,
            segment_id=payload.segment_id,
            title=payload.title,
            description=payload.description,
            due_date=payload.due_date,
            assigned_to_id=payload.assigned_to_id,
            requested_by_id=user.id,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    return _serialize_work_order(db, wo)


@router.get("/work-orders/{work_order_id}", response_model=WorkOrderOut)
def get_work_order_detail(
    work_order_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    wo = db.get(WorkOrder, work_order_id)
    if wo is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Work order not found")
    return _serialize_work_order(db, wo)


@router.patch("/work-orders/{work_order_id}", response_model=WorkOrderOut)
def patch_work_order(
    work_order_id: int,
    payload: WorkOrderUpdateRequest,
    user: User = Depends(require_roles("planner", "admin")),
    db: Session = Depends(get_db),
):
    try:
        wo = update_work_order(
            db,
            work_order_id=work_order_id,
            actor_id=user.id,
            new_status=payload.status,
            assigned_to_id=payload.assigned_to_id,
            due_date=payload.due_date,
            note=payload.note,
            completion_notes=payload.completion_notes,
            geometry_changed=payload.geometry_changed,
        )
    except ValueError as exc:
        msg = str(exc)
        code = status.HTTP_404_NOT_FOUND if "not found" in msg.lower() else status.HTTP_422_UNPROCESSABLE_CONTENT
        raise HTTPException(status_code=code, detail=msg) from exc
    return _serialize_work_order(db, wo)


@router.post("/maintenance/simulate", response_model=PossessionSimulationResponse)
def simulate_maintenance_possession(
    payload: PossessionSimulationRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return simulate_possession_plan(db, payload)


@router.post(
    "/maintenance/dispatch-plan",
    response_model=PossessionDispatchResponse,
    status_code=status.HTTP_201_CREATED,
)
def dispatch_maintenance_possession_plan(
    payload: PossessionDispatchRequest,
    user: User = Depends(require_roles("planner", "admin")),
    db: Session = Depends(get_db),
):
    if not payload.segment_ids:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Select at least one segment to dispatch work orders.",
        )
    created, skipped = dispatch_possession_plan(
        db,
        segment_ids=payload.segment_ids,
        strategy=payload.strategy,
        possession_hours=payload.possession_hours,
        actor_id=user.id,
        due_date=payload.due_date,
        assigned_to_id=payload.assigned_to_id,
        note=payload.note,
    )
    return PossessionDispatchResponse(
        created_count=len(created),
        skipped_count=len(skipped),
        skipped_segment_codes=skipped,
        created_work_orders=[_serialize_work_order(db, wo) for wo in created],
    )

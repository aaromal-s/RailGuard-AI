from __future__ import annotations

from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.app.api.deps import require_roles
from backend.app.db.models import Assessment, Inspection, SeverityReview, User
from backend.app.db.session import get_db
from backend.app.schemas.reviews import ReviewCreateRequest, ReviewOut
from backend.app.services.audit import log_audit_event
from backend.app.services.scoring_service import refresh_segment_current_assessment

router = APIRouter(tags=["reviews"])


@router.post("/inspections/{inspection_id}/reviews", response_model=ReviewOut, status_code=status.HTTP_201_CREATED)
def submit_severity_review(
    inspection_id: int,
    payload: ReviewCreateRequest,
    user: User = Depends(require_roles("inspector", "admin")),
    db: Session = Depends(get_db),
):
    insp = db.get(Inspection, inspection_id)
    if insp is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Inspection not found")

    latest_assessment = db.scalar(
        select(Assessment)
        .where(Assessment.inspection_id == inspection_id)
        .order_by(Assessment.predicted_at.desc())
        .limit(1)
    )
    baseline_grade = latest_assessment.predicted_grade if latest_assessment else insp.source_label
    is_correction = baseline_grade is not None and payload.grade != baseline_grade
    if is_correction and not (payload.correction_reason or "").strip():
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="correction_reason is required when correcting the predicted severity grade.",
        )

    now = datetime.now(timezone.utc)
    rev = SeverityReview(
        inspection_id=inspection_id,
        reviewer_id=user.id,
        grade=payload.grade,
        is_correction=is_correction,
        correction_reason=payload.correction_reason.strip() if payload.correction_reason else None,
        reviewed_at=now,
        available_at=now,
    )
    db.add(rev)
    db.flush()

    refresh_segment_current_assessment(db, insp.segment_id)
    log_audit_event(
        db,
        actor_id=user.id,
        action="severity_review_submitted",
        entity_type="inspection",
        entity_id=insp.id,
        details={
            "grade": payload.grade,
            "is_correction": is_correction,
            "baseline_grade": baseline_grade,
            "correction_reason": rev.correction_reason,
        },
    )
    db.commit()
    db.refresh(rev)

    return ReviewOut(
        id=rev.id,
        inspection_id=rev.inspection_id,
        reviewer_id=rev.reviewer_id,
        reviewer_name=user.full_name,
        grade=rev.grade,
        is_correction=rev.is_correction,
        correction_reason=rev.correction_reason,
        reviewed_at=rev.reviewed_at,
        available_at=rev.available_at,
    )

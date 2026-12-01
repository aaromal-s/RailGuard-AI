from __future__ import annotations

from datetime import datetime, timedelta, timezone
from sqlalchemy import and_, or_, select
from sqlalchemy.orm import Session

from backend.app.db.models import ScoringJob


def enqueue_scoring_job(db: Session, inspection_id: int, model_version_id: int, max_attempts: int = 3) -> tuple[ScoringJob, bool]:
    """
    Idempotently enqueue a scoring job deduplicated by (inspection_id, model_version_id).
    Returns (job, created_new).
    """
    existing = db.scalar(
        select(ScoringJob).where(
            ScoringJob.inspection_id == inspection_id,
            ScoringJob.model_version_id == model_version_id,
        )
    )
    if existing is not None:
        return existing, False

    job = ScoringJob(
        inspection_id=inspection_id,
        model_version_id=model_version_id,
        status="pending",
        attempts=0,
        max_attempts=max_attempts,
    )
    db.add(job)
    db.flush()
    return job, True


def claim_next_scoring_job(
    db: Session,
    worker_id: str,
    lease_seconds: int = 60,
) -> ScoringJob | None:
    """
    Transactionally claim one eligible scoring job using PostgreSQL FOR UPDATE SKIP LOCKED.
    Claims 'pending' jobs or 'leased' jobs whose lease has expired and attempts < max_attempts.
    """
    now = datetime.now(timezone.utc)
    stmt = (
        select(ScoringJob)
        .where(
            and_(
                ScoringJob.attempts < ScoringJob.max_attempts,
                or_(
                    ScoringJob.status == "pending",
                    and_(
                        ScoringJob.status == "leased",
                        ScoringJob.lease_expires_at < now,
                    ),
                ),
            )
        )
        .order_by(ScoringJob.created_at.asc(), ScoringJob.id.asc())
        .with_for_update(skip_locked=True)
        .limit(1)
    )
    job = db.scalar(stmt)
    if job is None:
        return None

    job.status = "leased"
    job.attempts += 1
    job.lease_owner = worker_id
    job.lease_expires_at = now + timedelta(seconds=lease_seconds)
    job.updated_at = now
    db.commit()
    db.refresh(job)
    return job


def mark_job_completed(db: Session, job_id: int) -> None:
    now = datetime.now(timezone.utc)
    job = db.get(ScoringJob, job_id)
    if job is not None:
        job.status = "completed"
        job.lease_owner = None
        job.lease_expires_at = None
        job.completed_at = now
        job.updated_at = now
        db.commit()


def mark_job_failed(db: Session, job_id: int, error_message: str) -> None:
    now = datetime.now(timezone.utc)
    job = db.get(ScoringJob, job_id)
    if job is not None:
        job.last_error = error_message[:2000]
        job.lease_owner = None
        job.lease_expires_at = None
        job.status = "failed" if job.attempts >= job.max_attempts else "pending"
        job.updated_at = now
        db.commit()

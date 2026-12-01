from __future__ import annotations

import logging
import os
import socket
import time

from sqlalchemy.orm import Session

from backend.app.core.config import get_settings
from backend.app.db.session import SessionLocal
from backend.app.services.queue import claim_next_scoring_job, mark_job_completed, mark_job_failed
from backend.app.services.scoring_service import score_and_persist_inspection

logging.basicConfig(level=logging.INFO, format="%(asctime)s [worker] %(levelname)s %(message)s")
logger = logging.getLogger(__name__)


def process_one_job(db: Session, worker_id: str, lease_seconds: int = 60) -> bool:
    job = claim_next_scoring_job(db, worker_id=worker_id, lease_seconds=lease_seconds)
    if job is None:
        return False

    logger.info("Claimed scoring job id=%s inspection_id=%s attempt=%s", job.id, job.inspection_id, job.attempts)
    try:
        score_and_persist_inspection(
            db,
            inspection_id=job.inspection_id,
            model_version_id=job.model_version_id,
        )
        mark_job_completed(db, job.id)
        logger.info("Completed scoring job id=%s", job.id)
    except Exception as exc:
        logger.exception("Scoring job id=%s failed: %s", job.id, exc)
        mark_job_failed(db, job.id, str(exc))
    return True


def run_worker_loop() -> None:
    settings = get_settings()
    worker_id = f"{socket.gethostname()}-{os.getpid()}"
    logger.info("Starting durable scoring worker %s", worker_id)
    while True:
        did_work = False
        try:
            with SessionLocal() as db:
                did_work = process_one_job(db, worker_id=worker_id, lease_seconds=settings.worker_lease_seconds)
        except Exception as exc:
            logger.exception("Worker loop error: %s", exc)
        if not did_work:
            time.sleep(settings.worker_poll_interval_seconds)


if __name__ == "__main__":
    run_worker_loop()

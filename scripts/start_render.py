from __future__ import annotations

import gc
import logging
import os
import subprocess
import sys
import time
import traceback

from sqlalchemy import text

from backend.app.db.session import engine
from scripts.seed_db import seed_database

logging.basicConfig(level=logging.INFO, format="%(asctime)s [startup] %(levelname)s %(message)s")
logger = logging.getLogger("railguard.startup")


def wait_for_database(max_attempts: int = 30, delay_seconds: float = 2.0) -> None:
    for attempt in range(1, max_attempts + 1):
        try:
            with engine.connect() as conn:
                conn.execute(text("SELECT 1"))
            logger.info("Database connection verified on attempt %s/%s.", attempt, max_attempts)
            return
        except Exception as exc:
            logger.warning("Waiting for database (%s/%s): %s", attempt, max_attempts, exc)
            if attempt == max_attempts:
                raise
            time.sleep(delay_seconds)


def main() -> None:
    try:
        logger.info("Step 1/4: Checking PostgreSQL readiness...")
        wait_for_database()

        logger.info("Step 2/4: Applying Alembic schema migrations...")
        subprocess.run(
            [sys.executable, "-m", "alembic", "-c", "backend/alembic.ini", "upgrade", "head"],
            check=True,
        )

        logger.info("Step 3/4: Running idempotent database seed & scoring check...")
        summary = seed_database()
        logger.info("Seed summary: %s", summary)
        gc.collect()

        port = os.environ.get("PORT", "8000")
        logger.info("Step 4/4: Starting Uvicorn server on 0.0.0.0:%s...", port)
        os.execv(
            sys.executable,
            [
                sys.executable,
                "-m",
                "uvicorn",
                "backend.app.main:app",
                "--host",
                "0.0.0.0",
                "--port",
                port,
            ],
        )
    except Exception:
        traceback.print_exc()
        sys.exit(1)


if __name__ == "__main__":
    main()

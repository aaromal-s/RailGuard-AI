from __future__ import annotations

import os
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker

# Point tests to dedicated PostgreSQL test database unless overridden
TEST_DB_URL = os.environ.get(
    "TEST_DATABASE_URL",
    "postgresql+psycopg://rail_user:rail_pass@127.0.0.1:5432/rail_track_test_db",
)
os.environ["DATABASE_URL"] = TEST_DB_URL
os.environ["DEMO_MODE"] = "true"

from backend.app.core.config import get_settings
get_settings.cache_clear()

from backend.app.db.base import Base
from backend.app.db import models  # noqa: F401
from backend.app.db.session import get_db
from backend.app.main import app
from scripts.seed_db import seed_database


@pytest.fixture(scope="session")
def test_engine():
    engine = create_engine(TEST_DB_URL, pool_pre_ping=True, future=True)
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    yield engine
    engine.dispose()


@pytest.fixture(scope="session")
def seeded_test_db(test_engine):
    TestingSessionLocal = sessionmaker(bind=test_engine, autoflush=False, autocommit=False, expire_on_commit=False)
    with TestingSessionLocal() as db:
        seed_database(db)
    return TestingSessionLocal


@pytest.fixture()
def db_session(seeded_test_db):
    db = seeded_test_db()
    try:
        yield db
    finally:
        db.close()


@pytest.fixture()
def client(seeded_test_db):
    def override_get_db():
        db = seeded_test_db()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


def login_as(client: TestClient, role: str) -> dict[str, str]:
    res = client.post("/api/v1/auth/demo-login", json={"role": role})
    assert res.status_code == 200, res.text
    csrf = res.json()["csrf_token"]
    return {"X-CSRF-Token": csrf}

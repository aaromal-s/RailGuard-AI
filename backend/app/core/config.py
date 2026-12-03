from functools import lru_cache
from pathlib import Path
from typing import Any
import yaml
from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


ROOT_DIR = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(ROOT_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_env: str = "development"
    demo_mode: bool = True
    secret_key: str = "dev-only-change-in-production-rail-track-secret-key-2026"
    session_cookie_name: str = "rail_session"
    csrf_cookie_name: str = "rail_csrf"
    session_ttl_hours: int = 24
    cookie_secure: bool = False

    database_url: str = "postgresql+psycopg://rail_user:rail_pass@localhost:5432/rail_track_db"

    seed_reference_date: str = "2026-12-01T00:00:00Z"
    artifacts_dir: str = "artifacts"
    sample_data_dir: str = "data/sample"
    config_dir: str = "config"

    worker_poll_interval_seconds: float = 1.5
    worker_lease_seconds: int = 60
    worker_max_attempts: int = 3
    embedded_worker: bool = False

    @field_validator("database_url", mode="before")
    @classmethod
    def _normalize_postgres_driver(cls, v: Any) -> Any:
        if isinstance(v, str):
            if v.startswith("postgres://"):
                return "postgresql+psycopg://" + v[len("postgres://") :]
            if v.startswith("postgresql://") and "+psycopg" not in v:
                return "postgresql+psycopg://" + v[len("postgresql://") :]
        return v

    @property
    def artifacts_path(self) -> Path:
        p = Path(self.artifacts_dir)
        return p if p.is_absolute() else ROOT_DIR / p

    @property
    def sample_data_path(self) -> Path:
        p = Path(self.sample_data_dir)
        return p if p.is_absolute() else ROOT_DIR / p

    @property
    def config_path(self) -> Path:
        p = Path(self.config_dir)
        return p if p.is_absolute() else ROOT_DIR / p


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()


@lru_cache(maxsize=1)
def load_priority_policy() -> dict[str, Any]:
    path = get_settings().config_path / "priority_policy.yaml"
    with path.open("r", encoding="utf-8") as f:
        return yaml.safe_load(f)


@lru_cache(maxsize=1)
def load_data_contract() -> dict[str, Any]:
    path = get_settings().config_path / "data_contract.yaml"
    with path.open("r", encoding="utf-8") as f:
        return yaml.safe_load(f)

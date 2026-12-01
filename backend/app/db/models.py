from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    JSON,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from backend.app.db.base import Base


class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint("role IN ('inspector', 'planner', 'admin')", name="ck_users_role"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, nullable=False, index=True)
    full_name: Mapped[str] = mapped_column(String(255), nullable=False)
    password_hash: Mapped[str] = mapped_column(String(512), nullable=False)
    role: Mapped[str] = mapped_column(String(32), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())

    sessions: Mapped[list["UserSession"]] = relationship(back_populates="user")


class UserSession(Base):
    __tablename__ = "sessions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    token_hash: Mapped[str] = mapped_column(String(128), unique=True, nullable=False, index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    csrf_token: Mapped[str] = mapped_column(String(128), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    user: Mapped["User"] = relationship(back_populates="sessions")


class Corridor(Base):
    __tablename__ = "corridors"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    code: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    default_segment_length_m: Mapped[float] = mapped_column(Float, nullable=False, default=100.0)
    default_horizon_days: Mapped[int] = mapped_column(Integer, nullable=False, default=30)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())

    segments: Mapped[list["TrackSegment"]] = relationship(back_populates="corridor")
    forecasts: Mapped[list["CorridorForecast"]] = relationship(back_populates="corridor")


class TrackSegment(Base):
    __tablename__ = "track_segments"
    __table_args__ = (
        CheckConstraint("end_chainage_m > start_chainage_m", name="ck_segment_chainage_order"),
        CheckConstraint("length_m > 0", name="ck_segment_length_positive"),
        UniqueConstraint("corridor_id", "track_code", "start_chainage_m", "end_chainage_m", name="uq_segment_location"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    corridor_id: Mapped[int] = mapped_column(ForeignKey("corridors.id", ondelete="CASCADE"), nullable=False, index=True)
    track_code: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    segment_code: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    start_chainage_m: Mapped[float] = mapped_column(Float, nullable=False)
    end_chainage_m: Mapped[float] = mapped_column(Float, nullable=False)
    length_m: Mapped[float] = mapped_column(Float, nullable=False)
    track_type: Mapped[str] = mapped_column(String(64), nullable=False)
    traffic_exposure_value: Mapped[float | None] = mapped_column(Float, nullable=True)
    traffic_exposure_unit: Mapped[str | None] = mapped_column(String(64), nullable=True)
    traffic_exposure_period: Mapped[str | None] = mapped_column(String(64), nullable=True)
    geometry_geojson: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())

    corridor: Mapped["Corridor"] = relationship(back_populates="segments")
    inspections: Mapped[list["Inspection"]] = relationship(back_populates="segment")
    assessments: Mapped[list["Assessment"]] = relationship(back_populates="segment")
    maintenance_events: Mapped[list["MaintenanceEvent"]] = relationship(back_populates="segment")
    maintenance_coverages: Mapped[list["MaintenanceHistoryCoverage"]] = relationship(back_populates="segment")
    work_orders: Mapped[list["WorkOrder"]] = relationship(back_populates="segment")


class InspectionImport(Base):
    __tablename__ = "inspection_imports"
    __table_args__ = (
        CheckConstraint("status IN ('staged', 'committed', 'failed')", name="ck_import_status"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    uploaded_by_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    filename: Mapped[str] = mapped_column(String(255), nullable=False)
    dataset_scope: Mapped[str] = mapped_column(String(64), nullable=False, default="live")
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="staged")
    total_rows: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    accepted_rows: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    duplicate_rows: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    warning_rows: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    error_rows: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    staged_payload_json: Mapped[list[dict[str, Any]]] = mapped_column(JSON, nullable=False, default=list)
    validation_report_json: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    committed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())

    uploaded_by: Mapped["User"] = relationship()


class Inspection(Base):
    __tablename__ = "inspections"
    __table_args__ = (
        UniqueConstraint("dataset_scope", "source_system", "source_record_id", name="uq_inspection_source_identity"),
        CheckConstraint("quality_status IN ('valid', 'flagged_review', 'rejected')", name="ck_inspection_quality_status"),
        CheckConstraint(
            "source_label IS NULL OR source_label IN ('Normal', 'Low', 'Moderate', 'High')",
            name="ck_inspection_source_label",
        ),
        Index("ix_inspections_segment_observed", "segment_id", "observed_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    import_id: Mapped[int | None] = mapped_column(ForeignKey("inspection_imports.id", ondelete="SET NULL"), nullable=True)
    segment_id: Mapped[int] = mapped_column(ForeignKey("track_segments.id", ondelete="CASCADE"), nullable=False, index=True)
    source_system: Mapped[str] = mapped_column(String(64), nullable=False)
    source_record_id: Mapped[str] = mapped_column(String(128), nullable=False)
    dataset_scope: Mapped[str] = mapped_column(String(64), nullable=False, default="live")
    observed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    available_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    measurement_basis: Mapped[str] = mapped_column(String(64), nullable=False)
    segment_length_m: Mapped[float] = mapped_column(Float, nullable=False, default=100.0)
    quality_status: Mapped[str] = mapped_column(String(32), nullable=False, default="valid")
    quality_flags_json: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)

    gauge_deviation_mm: Mapped[float | None] = mapped_column(Float, nullable=True)
    longitudinal_level_abs_max_mm: Mapped[float] = mapped_column(Float, nullable=False)
    alignment_deviation_mm: Mapped[float | None] = mapped_column(Float, nullable=True)
    cross_level_mm: Mapped[float | None] = mapped_column(Float, nullable=True)
    twist_mm: Mapped[float | None] = mapped_column(Float, nullable=True)
    twist_base_m: Mapped[float | None] = mapped_column(Float, nullable=True)

    source_label: Mapped[str | None] = mapped_column(String(32), nullable=True)
    raw_payload_json: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    payload_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())

    segment: Mapped["TrackSegment"] = relationship(back_populates="inspections")
    reviews: Mapped[list["SeverityReview"]] = relationship(back_populates="inspection", order_by="SeverityReview.reviewed_at.desc()")
    scoring_jobs: Mapped[list["ScoringJob"]] = relationship(back_populates="inspection")
    assessments: Mapped[list["Assessment"]] = relationship(back_populates="inspection")


class SeverityReview(Base):
    __tablename__ = "severity_reviews"
    __table_args__ = (
        CheckConstraint("grade IN ('Normal', 'Low', 'Moderate', 'High')", name="ck_review_grade"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    inspection_id: Mapped[int] = mapped_column(ForeignKey("inspections.id", ondelete="CASCADE"), nullable=False, index=True)
    reviewer_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    grade: Mapped[str] = mapped_column(String(32), nullable=False)
    is_correction: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    correction_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    reviewed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    available_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())

    inspection: Mapped["Inspection"] = relationship(back_populates="reviews")
    reviewer: Mapped["User"] = relationship()


class ModelVersion(Base):
    __tablename__ = "model_versions"
    __table_args__ = (
        CheckConstraint("status IN ('candidate', 'active', 'archived', 'rolled_back')", name="ck_model_status"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    version_tag: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="candidate")
    classifier_name: Mapped[str] = mapped_column(String(128), nullable=False)
    regressor_name: Mapped[str] = mapped_column(String(128), nullable=False)
    timeseries_name: Mapped[str] = mapped_column(String(128), nullable=False)
    schema_version: Mapped[str] = mapped_column(String(32), nullable=False)
    artifact_dir: Mapped[str] = mapped_column(String(512), nullable=False)
    metrics_json: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    provenance_json: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    feature_list_json: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    class_order_json: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    training_period_start: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    training_period_end: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    test_period_start: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    test_period_end: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    activated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    activated_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())


class ScoringJob(Base):
    __tablename__ = "scoring_jobs"
    __table_args__ = (
        UniqueConstraint("inspection_id", "model_version_id", name="uq_scoring_job_inspection_model"),
        CheckConstraint("status IN ('pending', 'leased', 'completed', 'failed')", name="ck_scoring_job_status"),
        Index("ix_scoring_jobs_status_lease", "status", "lease_expires_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    inspection_id: Mapped[int] = mapped_column(ForeignKey("inspections.id", ondelete="CASCADE"), nullable=False, index=True)
    model_version_id: Mapped[int] = mapped_column(ForeignKey("model_versions.id", ondelete="CASCADE"), nullable=False, index=True)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="pending")
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    max_attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=3)
    lease_owner: Mapped[str | None] = mapped_column(String(128), nullable=True)
    lease_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_error: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now())
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    inspection: Mapped["Inspection"] = relationship(back_populates="scoring_jobs")
    model_version: Mapped["ModelVersion"] = relationship()


class Assessment(Base):
    __tablename__ = "assessments"
    __table_args__ = (
        UniqueConstraint("inspection_id", "model_version_id", name="uq_assessment_inspection_model"),
        CheckConstraint("predicted_grade IN ('Normal', 'Low', 'Moderate', 'High')", name="ck_assessment_grade"),
        CheckConstraint(
            "forecast_status IN ('fresh', 'stale_repair', 'unavailable_insufficient_history', 'unavailable_basis_mismatch', 'unavailable_model')",
            name="ck_assessment_forecast_status",
        ),
        Index("ix_assessments_segment_current", "segment_id", "is_current_for_segment"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    inspection_id: Mapped[int] = mapped_column(ForeignKey("inspections.id", ondelete="CASCADE"), nullable=False, index=True)
    segment_id: Mapped[int] = mapped_column(ForeignKey("track_segments.id", ondelete="CASCADE"), nullable=False, index=True)
    model_version_id: Mapped[int] = mapped_column(ForeignKey("model_versions.id", ondelete="CASCADE"), nullable=False, index=True)
    predicted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    predicted_grade: Mapped[str] = mapped_column(String(32), nullable=False)
    class_probabilities_json: Mapped[dict[str, float]] = mapped_column(JSON, nullable=False, default=dict)
    observed_longitudinal_mm: Mapped[float] = mapped_column(Float, nullable=False)
    forecast_longitudinal_mm: Mapped[float | None] = mapped_column(Float, nullable=True)
    forecasted_change_mm: Mapped[float | None] = mapped_column(Float, nullable=True)
    horizon_days: Mapped[int] = mapped_column(Integer, nullable=False, default=30)
    forecast_target_date: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    forecast_status: Mapped[str] = mapped_column(String(64), nullable=False, default="fresh")
    forecast_status_reason: Mapped[str] = mapped_column(Text, nullable=False)
    shap_explanation_json: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    priority_policy_version: Mapped[str] = mapped_column(String(64), nullable=False)
    priority_rank_score: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    priority_reason: Mapped[str] = mapped_column(Text, nullable=False)
    is_current_for_segment: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())

    inspection: Mapped["Inspection"] = relationship(back_populates="assessments")
    segment: Mapped["TrackSegment"] = relationship(back_populates="assessments")
    model_version: Mapped["ModelVersion"] = relationship()


class CorridorForecast(Base):
    __tablename__ = "corridor_forecasts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    corridor_id: Mapped[int] = mapped_column(ForeignKey("corridors.id", ondelete="CASCADE"), nullable=False, index=True)
    model_version_id: Mapped[int] = mapped_column(ForeignKey("model_versions.id", ondelete="CASCADE"), nullable=False, index=True)
    generated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    period_unit: Mapped[str] = mapped_column(String(32), nullable=False, default="month")
    observed_series_json: Mapped[list[dict[str, Any]]] = mapped_column(JSON, nullable=False, default=list)
    forecast_series_json: Mapped[list[dict[str, Any]]] = mapped_column(JSON, nullable=False, default=list)
    coverage_ratio: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    observed_periods: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    status: Mapped[str] = mapped_column(String(64), nullable=False, default="available")
    status_reason: Mapped[str] = mapped_column(Text, nullable=False, default="")
    backtest_metrics_json: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)

    corridor: Mapped["Corridor"] = relationship(back_populates="forecasts")
    model_version: Mapped["ModelVersion"] = relationship()


class MaintenanceEvent(Base):
    __tablename__ = "maintenance_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    segment_id: Mapped[int] = mapped_column(ForeignKey("track_segments.id", ondelete="CASCADE"), nullable=False, index=True)
    work_order_id: Mapped[int | None] = mapped_column(ForeignKey("work_orders.id", ondelete="SET NULL"), nullable=True)
    activity_type: Mapped[str] = mapped_column(String(128), nullable=False)
    geometry_changed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    completed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    available_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    recorded_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())

    segment: Mapped["TrackSegment"] = relationship(back_populates="maintenance_events")


class MaintenanceHistoryCoverage(Base):
    __tablename__ = "maintenance_history_coverage"
    __table_args__ = (
        CheckConstraint("covered_to >= covered_from", name="ck_maint_coverage_range"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    segment_id: Mapped[int] = mapped_column(ForeignKey("track_segments.id", ondelete="CASCADE"), nullable=False, index=True)
    covered_from: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    covered_to: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    known_from: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    source_note: Mapped[str | None] = mapped_column(String(255), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())

    segment: Mapped["TrackSegment"] = relationship(back_populates="maintenance_coverages")


class WorkOrder(Base):
    __tablename__ = "work_orders"
    __table_args__ = (
        CheckConstraint("status IN ('Open', 'Assigned', 'In Progress', 'Closed')", name="ck_work_order_status"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    segment_id: Mapped[int] = mapped_column(ForeignKey("track_segments.id", ondelete="CASCADE"), nullable=False, index=True)
    assessment_id: Mapped[int | None] = mapped_column(ForeignKey("assessments.id", ondelete="SET NULL"), nullable=True)
    policy_version: Mapped[str] = mapped_column(String(64), nullable=False)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="Open", index=True)
    priority_grade_snapshot: Mapped[str] = mapped_column(String(32), nullable=False)
    priority_reason_snapshot: Mapped[str] = mapped_column(Text, nullable=False)
    requested_by_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    assigned_to_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    due_date: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    completion_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    geometry_changed: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now())

    segment: Mapped["TrackSegment"] = relationship(back_populates="work_orders")
    assessment: Mapped["Assessment | None"] = relationship()
    requested_by: Mapped["User"] = relationship(foreign_keys=[requested_by_id])
    assigned_to: Mapped["User | None"] = relationship(foreign_keys=[assigned_to_id])
    events: Mapped[list["WorkOrderEvent"]] = relationship(back_populates="work_order", order_by="WorkOrderEvent.created_at.asc()")


class WorkOrderEvent(Base):
    __tablename__ = "work_order_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    work_order_id: Mapped[int] = mapped_column(ForeignKey("work_orders.id", ondelete="CASCADE"), nullable=False, index=True)
    actor_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    from_status: Mapped[str | None] = mapped_column(String(32), nullable=True)
    to_status: Mapped[str] = mapped_column(String(32), nullable=False)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())

    work_order: Mapped["WorkOrder"] = relationship(back_populates="events")
    actor: Mapped["User"] = relationship()


class AuditEvent(Base):
    __tablename__ = "audit_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    actor_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True, index=True)
    action: Mapped[str] = mapped_column(String(128), nullable=False, index=True)
    entity_type: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    entity_id: Mapped[str] = mapped_column(String(64), nullable=False)
    details_json: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), index=True)

    actor: Mapped["User | None"] = relationship()

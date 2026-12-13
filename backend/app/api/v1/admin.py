from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path

import pandas as pd
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.app.api.deps import require_roles
from backend.app.core.config import get_settings
from backend.app.core.security import hash_password
from backend.app.db.models import (
    AuditEvent,
    Corridor,
    Inspection,
    MaintenanceEvent,
    MaintenanceHistoryCoverage,
    ModelVersion,
    SeverityReview,
    TrackSegment,
    User,
)
from backend.app.db.session import get_db
from backend.app.schemas.admin import AuditEventOut, ModelVersionOut, UserCreateRequest, UserUpdateRequest
from backend.app.schemas.auth import UserOut
from backend.app.services.audit import log_audit_event
from backend.app.services.queue import enqueue_scoring_job
from backend.app.services.scoring_service import recompute_corridor_forecast
from ml.scoring.predictor import load_model_bundle
from ml.training.train import train_and_evaluate

router = APIRouter(tags=["admin"])


@router.get("/admin/users", response_model=list[UserOut])
def list_users(
    user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    return db.scalars(select(User).order_by(User.id.asc())).all()


@router.post("/admin/users", response_model=UserOut, status_code=status.HTTP_201_CREATED)
def create_user(
    payload: UserCreateRequest,
    user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    email = payload.email.lower().strip()
    if db.scalar(select(User).where(User.email == email)) is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Email already exists")

    new_user = User(
        email=email,
        full_name=payload.full_name.strip(),
        password_hash=hash_password(payload.password),
        role=payload.role,
        is_active=True,
    )
    db.add(new_user)
    db.flush()
    log_audit_event(
        db,
        actor_id=user.id,
        action="admin_user_created",
        entity_type="user",
        entity_id=new_user.id,
        details={"email": email, "role": payload.role},
    )
    db.commit()
    db.refresh(new_user)
    return new_user


@router.patch("/admin/users/{user_id}", response_model=UserOut)
def update_user(
    user_id: int,
    payload: UserUpdateRequest,
    user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    target = db.get(User, user_id)
    if target is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")

    if payload.full_name is not None:
        target.full_name = payload.full_name.strip()
    if payload.role is not None:
        target.role = payload.role
    if payload.is_active is not None:
        target.is_active = payload.is_active
    if payload.password:
        target.password_hash = hash_password(payload.password)

    log_audit_event(
        db,
        actor_id=user.id,
        action="admin_user_updated",
        entity_type="user",
        entity_id=target.id,
        details={"role": target.role, "is_active": target.is_active},
    )
    db.commit()
    db.refresh(target)
    return target


@router.get("/admin/audit-events")
def list_audit_events(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=100),
    action: str | None = Query(default=None),
    user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    stmt = select(AuditEvent)
    if action:
        stmt = stmt.where(AuditEvent.action == action)
    stmt = stmt.order_by(AuditEvent.created_at.desc(), AuditEvent.id.desc())

    all_events = db.scalars(stmt).all()
    total = len(all_events)
    start = (page - 1) * page_size
    page_events = all_events[start : start + page_size]

    emails_by_id = {u.id: u.email for u in db.scalars(select(User)).all()}
    items = [
        AuditEventOut(
            id=ev.id,
            actor_id=ev.actor_id,
            actor_email=emails_by_id.get(ev.actor_id) if ev.actor_id else None,
            action=ev.action,
            entity_type=ev.entity_type,
            entity_id=ev.entity_id,
            details_json=ev.details_json,
            created_at=ev.created_at,
        )
        for ev in page_events
    ]
    return {"items": items, "total": total, "page": page, "page_size": page_size}


@router.get("/admin/model-versions", response_model=list[ModelVersionOut])
def list_model_versions(
    user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    mvs = db.scalars(select(ModelVersion).order_by(ModelVersion.created_at.desc(), ModelVersion.id.desc())).all()
    return [
        ModelVersionOut(
            id=m.id,
            version_tag=m.version_tag,
            status=m.status,
            classifier_name=m.classifier_name,
            regressor_name=m.regressor_name,
            timeseries_name=m.timeseries_name,
            schema_version=m.schema_version,
            training_period_start=m.training_period_start,
            training_period_end=m.training_period_end,
            test_period_start=m.test_period_start,
            test_period_end=m.test_period_end,
            provenance=m.provenance_json,
            activated_at=m.activated_at,
            created_at=m.created_at,
        )
        for m in mvs
    ]


@router.post("/admin/model-versions/{model_id}/activate", response_model=ModelVersionOut)
def activate_model_version(
    model_id: int,
    user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    target = db.get(ModelVersion, model_id)
    if target is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Model version not found")

    artifact_path = Path(target.artifact_dir)
    if not (artifact_path / "manifest.json").exists() or not (artifact_path / "classifier_pipeline.joblib").exists():
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Model bundle artifacts are missing or invalid",
        )

    now = datetime.now(timezone.utc)
    previous_active = db.scalars(select(ModelVersion).where(ModelVersion.status == "active")).all()
    for prev in previous_active:
        if prev.id != target.id:
            prev.status = "rolled_back" if target.created_at < prev.created_at else "archived"

    target.status = "active"
    target.activated_at = now
    target.activated_by_id = user.id
    load_model_bundle.cache_clear()

    # Enqueue reassessment for latest eligible inspection of each segment
    segments = db.scalars(select(TrackSegment)).all()
    enqueued = 0
    for seg in segments:
        latest_insp = db.scalar(
            select(Inspection)
            .where(Inspection.segment_id == seg.id, Inspection.quality_status != "rejected")
            .order_by(Inspection.observed_at.desc(), Inspection.id.desc())
            .limit(1)
        )
        if latest_insp is not None:
            _, created = enqueue_scoring_job(db, latest_insp.id, target.id)
            if created:
                enqueued += 1

    # Recompute corridor forecast under newly active model
    for corr in db.scalars(select(Corridor)).all():
        recompute_corridor_forecast(db, corr.id, target.id)

    log_audit_event(
        db,
        actor_id=user.id,
        action="model_version_activated",
        entity_type="model_version",
        entity_id=target.id,
        details={"version_tag": target.version_tag, "reassessment_jobs_enqueued": enqueued},
    )
    db.commit()
    db.refresh(target)

    return ModelVersionOut(
        id=target.id,
        version_tag=target.version_tag,
        status=target.status,
        classifier_name=target.classifier_name,
        regressor_name=target.regressor_name,
        timeseries_name=target.timeseries_name,
        schema_version=target.schema_version,
        training_period_start=target.training_period_start,
        training_period_end=target.training_period_end,
        test_period_start=target.test_period_start,
        test_period_end=target.test_period_end,
        provenance=target.provenance_json,
        activated_at=target.activated_at,
        created_at=target.created_at,
    )


@router.post("/admin/retrain", response_model=ModelVersionOut, status_code=status.HTTP_201_CREATED)
def trigger_offline_retrain(
    user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """
    Trigger supervised model retraining on verified field reviews + trusted seeded history.
    Creates a candidate ModelVersion that can be inspected and activated.
    """
    settings = get_settings()
    segments = {s.id: s for s in db.scalars(select(TrackSegment)).all()}
    insps = db.scalars(
        select(Inspection).where(Inspection.quality_status != "rejected").order_by(Inspection.observed_at.asc())
    ).all()

    latest_reviews: dict[int, SeverityReview] = {}
    for rev in db.scalars(select(SeverityReview).order_by(SeverityReview.reviewed_at.desc())).all():
        if rev.inspection_id not in latest_reviews:
            latest_reviews[rev.inspection_id] = rev

    rows = []
    for i in insps:
        seg = segments.get(i.segment_id)
        if seg is None:
            continue
        rev = latest_reviews.get(i.id)
        true_grade = rev.grade if rev else i.source_label
        if not true_grade:
            continue
        label_avail = rev.available_at if rev else i.available_at
        rows.append(
            {
                "id": i.id,
                "segment_id": i.segment_id,
                "segment_code": seg.segment_code,
                "observed_at": i.observed_at,
                "available_at": i.available_at,
                "label_available_at": label_avail,
                "measurement_basis": i.measurement_basis,
                "segment_length_m": i.segment_length_m,
                "quality_status": i.quality_status,
                "gauge_deviation_mm": i.gauge_deviation_mm,
                "longitudinal_level_abs_max_mm": i.longitudinal_level_abs_max_mm,
                "alignment_deviation_mm": i.alignment_deviation_mm,
                "cross_level_mm": i.cross_level_mm,
                "twist_mm": i.twist_mm,
                "twist_base_m": i.twist_base_m,
                "traffic_exposure_value": seg.traffic_exposure_value,
                "track_type": seg.track_type,
                "true_grade": true_grade,
            }
        )

    insp_df = pd.DataFrame(rows)
    me_df = pd.DataFrame(
        [
            {
                "segment_id": e.segment_id,
                "geometry_changed": e.geometry_changed,
                "completed_at": e.completed_at,
                "available_at": e.available_at,
            }
            for e in db.scalars(select(MaintenanceEvent)).all()
        ]
    )
    cov_df = pd.DataFrame(
        [
            {
                "segment_id": c.segment_id,
                "covered_from": c.covered_from,
                "covered_to": c.covered_to,
                "known_from": c.known_from,
            }
            for c in db.scalars(select(MaintenanceHistoryCoverage)).all()
        ]
    )

    version_tag = f"retrain-{datetime.now(timezone.utc).strftime('%Y%m%d-%H%M%S')}"
    res = train_and_evaluate(
        inspections_df=insp_df,
        maintenance_events_df=me_df,
        coverage_df=cov_df,
        total_panel_segments=len(segments),
        artifacts_root=settings.artifacts_path,
        version_tag=version_tag,
        provenance_source="verified_reviews_plus_seeded_history",
    )
    man = res["manifest"]
    mv = ModelVersion(
        version_tag=man["version_tag"],
        status="candidate",
        classifier_name=man["classifier_name"],
        regressor_name=man["regressor_name"],
        timeseries_name=man["timeseries_name"],
        schema_version=man["schema_version"],
        artifact_dir=res["artifact_dir"],
        metrics_json=res["evaluation_metrics"],
        provenance_json=man["provenance"],
        feature_list_json=man["feature_list"],
        class_order_json=man["class_order"],
        training_period_start=datetime.fromisoformat(man["training_period_start"]),
        training_period_end=datetime.fromisoformat(man["training_period_end"]),
        test_period_start=datetime.fromisoformat(man["test_period_start"]),
        test_period_end=datetime.fromisoformat(man["test_period_end"]),
    )
    db.add(mv)
    db.flush()
    log_audit_event(
        db,
        actor_id=user.id,
        action="model_retrain_completed",
        entity_type="model_version",
        entity_id=mv.id,
        details={"version_tag": mv.version_tag, "classifier": mv.classifier_name, "regressor": mv.regressor_name},
    )
    db.commit()
    db.refresh(mv)

    return ModelVersionOut(
        id=mv.id,
        version_tag=mv.version_tag,
        status=mv.status,
        classifier_name=mv.classifier_name,
        regressor_name=mv.regressor_name,
        timeseries_name=mv.timeseries_name,
        schema_version=mv.schema_version,
        training_period_start=mv.training_period_start,
        training_period_end=mv.training_period_end,
        test_period_start=mv.test_period_start,
        test_period_end=mv.test_period_end,
        provenance=mv.provenance_json,
        activated_at=mv.activated_at,
        created_at=mv.created_at,
    )

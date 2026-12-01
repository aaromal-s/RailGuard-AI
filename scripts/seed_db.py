from __future__ import annotations

import hashlib
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pandas as pd
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.app.core.config import get_settings
from backend.app.core.security import hash_password
from backend.app.db.models import (
    Corridor,
    Inspection,
    MaintenanceEvent,
    MaintenanceHistoryCoverage,
    ModelVersion,
    ScoringJob,
    SeverityReview,
    TrackSegment,
    User,
    WorkOrder,
)
from backend.app.db.session import SessionLocal
from backend.app.services.audit import log_audit_event
from backend.app.services.scoring_service import recompute_corridor_forecast, score_and_persist_inspection
from backend.app.services.work_orders import create_work_order
from scripts.bootstrap_training import run_sample_training
from scripts.generate_demo_data import generate_demo_dataset


def _parse_dt(val: str) -> datetime:
    dt = datetime.fromisoformat(str(val).replace("Z", "+00:00"))
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def seed_database(db: Session | None = None) -> dict[str, str | int]:
    own_session = db is None
    if db is None:
        db = SessionLocal()

    try:
        settings = get_settings()
        sample_dir = settings.sample_data_path
        if not (sample_dir / "segments.json").exists():
            generate_demo_dataset(sample_dir, settings.seed_reference_date)

        # 1. Seed demo users idempotently when demo_mode is enabled
        demo_users_spec = [
            ("inspector@railtrack.demo", "A. Nair (Senior Track Inspector)", "inspector", "RailDemo!2026"),
            ("planner@railtrack.demo", "M. Patel (Maintenance Planner)", "planner", "RailDemo!2026"),
            ("admin@railtrack.demo", "R. Verma (System Administrator)", "admin", "RailDemo!2026"),
        ]
        users_by_role: dict[str, User] = {}
        for email, name, role, pwd in demo_users_spec:
            u = db.scalar(select(User).where(User.email == email))
            if u is None:
                u = User(
                    email=email,
                    full_name=name,
                    password_hash=hash_password(pwd),
                    role=role,
                    is_active=True,
                )
                db.add(u)
                db.flush()
            users_by_role[role] = u

        # 2. Seed corridor & segments idempotently
        corr_data = json.loads((sample_dir / "corridor.json").read_text(encoding="utf-8"))
        corridor = db.scalar(select(Corridor).where(Corridor.code == corr_data["code"]))
        if corridor is None:
            corridor = Corridor(**corr_data)
            db.add(corridor)
            db.flush()

        segments_data = json.loads((sample_dir / "segments.json").read_text(encoding="utf-8"))
        seg_by_code: dict[str, TrackSegment] = {}
        for sd in segments_data:
            seg = db.scalar(select(TrackSegment).where(TrackSegment.segment_code == sd["segment_code"]))
            if seg is None:
                seg = TrackSegment(
                    corridor_id=corridor.id,
                    track_code=sd["track_code"],
                    segment_code=sd["segment_code"],
                    start_chainage_m=sd["start_chainage_m"],
                    end_chainage_m=sd["end_chainage_m"],
                    length_m=sd["length_m"],
                    track_type=sd["track_type"],
                    traffic_exposure_value=sd["traffic_exposure_value"],
                    traffic_exposure_unit=sd["traffic_exposure_unit"],
                    traffic_exposure_period=sd["traffic_exposure_period"],
                    geometry_geojson=sd["geometry_geojson"],
                )
                db.add(seg)
                db.flush()
            seg_by_code[seg.segment_code] = seg

        # 3. Ensure trained demo model bundle exists and is registered as active ModelVersion
        version_tag = "demo-v1.0.0"
        artifact_dir = settings.artifacts_path / version_tag
        if not (artifact_dir / "manifest.json").exists():
            run_sample_training(version_tag=version_tag)

        manifest = json.loads((artifact_dir / "manifest.json").read_text(encoding="utf-8"))
        eval_metrics = json.loads((artifact_dir / "evaluation_metrics.json").read_text(encoding="utf-8"))

        mv = db.scalar(select(ModelVersion).where(ModelVersion.version_tag == version_tag))
        if mv is None:
            # Archive any prior active model only if none exists yet
            existing_active = db.scalar(select(ModelVersion).where(ModelVersion.status == "active"))
            mv = ModelVersion(
                version_tag=version_tag,
                status="archived" if existing_active else "active",
                classifier_name=manifest["classifier_name"],
                regressor_name=manifest["regressor_name"],
                timeseries_name=manifest["timeseries_name"],
                schema_version=manifest["schema_version"],
                artifact_dir=str(artifact_dir),
                metrics_json=eval_metrics,
                provenance_json=manifest["provenance"],
                feature_list_json=manifest["feature_list"],
                class_order_json=manifest["class_order"],
                training_period_start=_parse_dt(manifest["training_period_start"]),
                training_period_end=_parse_dt(manifest["training_period_end"]),
                test_period_start=_parse_dt(manifest["test_period_start"]),
                test_period_end=_parse_dt(manifest["test_period_end"]),
                activated_at=datetime.now(timezone.utc) if not existing_active else None,
                activated_by_id=users_by_role["admin"].id if not existing_active else None,
            )
            db.add(mv)
            db.flush()

        active_mv = db.scalar(select(ModelVersion).where(ModelVersion.status == "active")) or mv

        # 4. Seed MaintenanceHistoryCoverage & MaintenanceEvent idempotently
        existing_cov_count = len(db.scalars(select(MaintenanceHistoryCoverage)).all())
        if existing_cov_count == 0:
            cov_df = pd.read_csv(sample_dir / "maintenance_coverage_seed.csv")
            for row in cov_df.to_dict(orient="records"):
                seg = seg_by_code.get(row["segment_code"])
                if seg:
                    db.add(
                        MaintenanceHistoryCoverage(
                            segment_id=seg.id,
                            covered_from=_parse_dt(row["covered_from"]),
                            covered_to=_parse_dt(row["covered_to"]),
                            known_from=_parse_dt(row["known_from"]),
                            source_note=row.get("source_note"),
                        )
                    )

        existing_me_count = len(db.scalars(select(MaintenanceEvent)).all())
        if existing_me_count == 0:
            me_df = pd.read_csv(sample_dir / "maintenance_events_seed.csv")
            for row in me_df.to_dict(orient="records"):
                seg = seg_by_code.get(row["segment_code"])
                if seg:
                    db.add(
                        MaintenanceEvent(
                            segment_id=seg.id,
                            activity_type=row["activity_type"],
                            geometry_changed=bool(row["geometry_changed"]),
                            completed_at=_parse_dt(row["completed_at"]),
                            available_at=_parse_dt(row["available_at"]),
                            notes=row.get("notes"),
                            recorded_by_id=users_by_role["planner"].id,
                        )
                    )
        db.flush()

        # 5. Seed Inspections & Reviews idempotently
        insp_df = pd.read_csv(sample_dir / "inspections_seed.csv")
        inserted_insps = 0
        inspector_id = users_by_role["inspector"].id

        def _num_or_none(v):
            return None if pd.isna(v) else float(v)

        for row in insp_df.to_dict(orient="records"):
            seg = seg_by_code.get(row["segment_code"])
            if seg is None:
                continue
            existing_insp = db.scalar(
                select(Inspection).where(
                    Inspection.dataset_scope == "demo_seed",
                    Inspection.source_system == row["source_system"],
                    Inspection.source_record_id == row["source_record_id"],
                )
            )
            if existing_insp is not None:
                continue

            obs_dt = _parse_dt(row["inspected_at"])
            avail_dt = _parse_dt(row["available_at"])
            payload_hash = hashlib.sha256(
                json.dumps(row, sort_keys=True, default=str).encode("utf-8")
            ).hexdigest()

            insp = Inspection(
                segment_id=seg.id,
                source_system=row["source_system"],
                source_record_id=row["source_record_id"],
                dataset_scope="demo_seed",
                observed_at=obs_dt,
                available_at=avail_dt,
                measurement_basis=row["measurement_basis"],
                segment_length_m=float(row["segment_length_m"]),
                quality_status="valid",
                quality_flags_json=[],
                gauge_deviation_mm=_num_or_none(row.get("gauge_deviation_mm")),
                longitudinal_level_abs_max_mm=float(row["longitudinal_level_abs_max_mm"]),
                alignment_deviation_mm=_num_or_none(row.get("alignment_deviation_mm")),
                cross_level_mm=_num_or_none(row.get("cross_level_mm")),
                twist_mm=_num_or_none(row.get("twist_mm")),
                twist_base_m=_num_or_none(row.get("twist_base_m")),
                source_label=row.get("source_label"),
                raw_payload_json={},
                payload_hash=payload_hash,
            )
            db.add(insp)
            db.flush()
            inserted_insps += 1

            if bool(row.get("is_verified")) and row.get("source_label"):
                db.add(
                    SeverityReview(
                        inspection_id=insp.id,
                        reviewer_id=inspector_id,
                        grade=str(row["source_label"]),
                        is_correction=False,
                        reviewed_at=avail_dt + timedelta(hours=1),
                        available_at=avail_dt + timedelta(hours=1),
                    )
                )

        db.commit()

        # 6. Score latest inspection per segment so all segments have live assessments & SHAP
        scored_count = 0
        for seg in seg_by_code.values():
            latest_insp = db.scalar(
                select(Inspection)
                .where(Inspection.segment_id == seg.id, Inspection.quality_status != "rejected")
                .order_by(Inspection.observed_at.desc(), Inspection.id.desc())
                .limit(1)
            )
            if latest_insp is not None:
                job = db.scalar(
                    select(ScoringJob).where(
                        ScoringJob.inspection_id == latest_insp.id,
                        ScoringJob.model_version_id == active_mv.id,
                    )
                )
                if job is None:
                    score_and_persist_inspection(db, inspection_id=latest_insp.id, model_version_id=active_mv.id)
                    db.add(
                        ScoringJob(
                            inspection_id=latest_insp.id,
                            model_version_id=active_mv.id,
                            status="completed",
                            attempts=1,
                            completed_at=datetime.now(timezone.utc),
                        )
                    )
                    db.commit()
                    scored_count += 1

        # 7. Ensure CorridorForecast exists
        if not corridor.forecasts:
            recompute_corridor_forecast(db, corridor.id, active_mv.id)
            db.commit()

        # 8. Seed initial sample work orders if none exist
        if len(db.scalars(select(WorkOrder)).all()) == 0:
            seg_sample_1 = seg_by_code.get("CORR-01-UP-0200")
            seg_sample_2 = seg_by_code.get("CORR-01-DOWN-0400")
            if seg_sample_1:
                create_work_order(
                    db,
                    segment_id=seg_sample_1.id,
                    title="Mechanized Tamping & Geometry Verification",
                    description="Verify longitudinal-level excursion and schedule tamping crew.",
                    due_date=datetime.now(timezone.utc) + timedelta(days=7),
                    assigned_to_id=users_by_role["planner"].id,
                    requested_by_id=users_by_role["planner"].id,
                )
            if seg_sample_2:
                create_work_order(
                    db,
                    segment_id=seg_sample_2.id,
                    title="Post-Repair Follow-Up Geometry Check",
                    description="Confirm track stabilization after recent spot tamping.",
                    due_date=datetime.now(timezone.utc) + timedelta(days=5),
                    assigned_to_id=None,
                    requested_by_id=users_by_role["planner"].id,
                )

        log_audit_event(
            db,
            actor_id=users_by_role["admin"].id,
            action="demo_seed_completed",
            entity_type="corridor",
            entity_id=corridor.id,
            details={"inserted_inspections": inserted_insps, "scored_segments": scored_count},
        )
        db.commit()
        return {
            "corridor": corridor.code,
            "segments": len(seg_by_code),
            "inserted_inspections": inserted_insps,
            "scored_segments": scored_count,
            "active_model": active_mv.version_tag,
        }
    finally:
        if own_session:
            db.close()


if __name__ == "__main__":
    summary = seed_database()
    print(json.dumps(summary, indent=2))

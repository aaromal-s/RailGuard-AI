from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path
from sqlalchemy import select

from backend.app.db.models import (
    Assessment,
    Inspection,
    MaintenanceEvent,
    ModelVersion,
    ScoringJob,
    TrackSegment,
)
from backend.app.services.queue import claim_next_scoring_job, enqueue_scoring_job, mark_job_failed
from backend.app.worker import process_one_job
from tests.conftest import login_as


def test_role_permissions_and_csrf_enforced(client):
    # Unauthenticated access rejected
    assert client.get("/api/v1/dashboard").status_code == 401

    # Planner cannot upload CSVs, review grades, or access admin
    planner_hdr = login_as(client, "planner")
    r_up = client.post(
        "/api/v1/inspection-imports",
        files={"file": ("test.csv", b"source_system,source_record_id\n", "text/csv")},
        headers=planner_hdr,
    )
    assert r_up.status_code == 403

    r_adm = client.get("/api/v1/admin/users")
    assert r_adm.status_code == 403

    # Missing CSRF token on mutating request rejected
    r_no_csrf = client.post("/api/v1/work-orders", json={"segment_id": 1, "title": "No CSRF"})
    assert r_no_csrf.status_code == 403

    # Inspector cannot create work orders or access admin
    insp_hdr = login_as(client, "inspector")
    r_wo = client.post(
        "/api/v1/work-orders",
        json={"segment_id": 1, "title": "Unauthorized WO"},
        headers=insp_hdr,
    )
    assert r_wo.status_code == 403
    assert client.get("/api/v1/admin/model-versions").status_code == 403


def test_csv_import_validation_idempotency_and_scoring_queue(client, db_session):
    insp_hdr = login_as(client, "inspector")

    # 1. Invalid CSV preview reports row number, field, and reason, and preserves plausible extreme row
    invalid_csv = Path("data/sample/invalid_rows.csv").read_bytes()
    res_bad = client.post(
        "/api/v1/inspection-imports",
        files={"file": ("invalid_rows.csv", invalid_csv, "text/csv")},
        headers=insp_hdr,
    )
    assert res_bad.status_code == 201, res_bad.text
    bad_body = res_bad.json()
    assert bad_body["error_rows"] == 3
    assert bad_body["accepted_rows"] == 1
    assert bad_body["warning_rows"] == 1
    assert any(iss["row_number"] == 2 and iss["field"] == "segment_code" for iss in bad_body["issues"])

    # Downloadable error CSV
    err_csv = client.get(f"/api/v1/inspection-imports/{bad_body['id']}/errors.csv")
    assert err_csv.status_code == 200
    assert "CORR-99-UNKNOWN" in err_csv.text or "Unknown segment_code" in err_csv.text

    # 2. Clean CSV upload -> commit -> double commit idempotency -> worker scoring
    clean_csv = Path("data/sample/clean_inspections.csv").read_bytes()
    res_clean = client.post(
        "/api/v1/inspection-imports",
        files={"file": ("clean_inspections.csv", clean_csv, "text/csv")},
        headers=insp_hdr,
    )
    assert res_clean.status_code == 201
    clean_id = res_clean.json()["id"]
    assert res_clean.json()["accepted_rows"] == 2

    c1 = client.post(f"/api/v1/inspection-imports/{clean_id}/commit", headers=insp_hdr)
    assert c1.status_code == 200
    assert c1.json()["already_committed"] is False
    assert c1.json()["inserted_inspections"] == 2
    assert c1.json()["enqueued_jobs"] == 2

    # Second commit returns existing outcome idempotently
    c2 = client.post(f"/api/v1/inspection-imports/{clean_id}/commit", headers=insp_hdr)
    assert c2.status_code == 200
    assert c2.json()["already_committed"] is True

    # Identical reimport skips duplicates
    dup_csv = Path("data/sample/duplicate_import.csv").read_bytes()
    res_dup = client.post(
        "/api/v1/inspection-imports",
        files={"file": ("duplicate_import.csv", dup_csv, "text/csv")},
        headers=insp_hdr,
    )
    assert res_dup.status_code == 201
    assert res_dup.json()["duplicate_rows"] == 1
    assert res_dup.json()["accepted_rows"] == 0

    # Conflicting payload for existing identity is rejected
    conflict_csv = (
        "source_system,source_record_id,segment_code,inspected_at,measurement_basis,"
        "gauge_deviation_mm,longitudinal_level_abs_max_mm,alignment_deviation_mm,"
        "cross_level_mm,twist_mm,twist_base_m,segment_length_m,quality_flag,source_label\n"
        "TRV-CAR-02,LIVE-CLEAN-001,CORR-01-UP-0300,2026-12-01T09:00:00Z,EN_13848_D1_25M_CHORD,"
        "4.8,19.9,7.2,4.9,4.6,3.0,100.0,OK,\n"
    ).encode("utf-8")
    res_conf = client.post(
        "/api/v1/inspection-imports",
        files={"file": ("conflict.csv", conflict_csv, "text/csv")},
        headers=insp_hdr,
    )
    assert res_conf.status_code == 201
    assert res_conf.json()["error_rows"] == 1
    assert any("Conflicting payload" in iss["reason"] for iss in res_conf.json()["issues"])

    # Run worker to score queued jobs
    while process_one_job(db_session, worker_id="pytest-worker"):
        pass

    # Verify scored inspection has SHAP & inspector review correction works
    live_insp = db_session.scalar(
        select(Inspection).where(Inspection.source_record_id == "LIVE-CLEAN-001")
    )
    assert live_insp is not None
    ass = db_session.scalar(select(Assessment).where(Assessment.inspection_id == live_insp.id))
    assert ass is not None
    assert ass.shap_explanation_json["status"] == "available"

    # Correction without reason is rejected; with reason succeeds
    bad_rev = client.post(
        f"/api/v1/inspections/{live_insp.id}/reviews",
        json={"grade": "High"},
        headers=insp_hdr,
    )
    if ass.predicted_grade != "High":
        assert bad_rev.status_code == 422

    ok_rev = client.post(
        f"/api/v1/inspections/{live_insp.id}/reviews",
        json={"grade": "High", "correction_reason": "Field gauge escalation observed"},
        headers=insp_hdr,
    )
    assert ok_rev.status_code == 201
    assert ok_rev.json()["grade"] == "High"


def test_retry_safe_scoring_lease_recovery(db_session):
    mv = db_session.scalar(select(ModelVersion).where(ModelVersion.status == "active"))
    insp = db_session.scalar(select(Inspection).limit(1))
    assert mv is not None and insp is not None

    job, _ = enqueue_scoring_job(db_session, insp.id, mv.id, max_attempts=3)
    db_session.commit()

    # Simulate stale expired lease
    job.status = "leased"
    job.attempts = 1
    job.lease_owner = "dead-worker"
    job.lease_expires_at = datetime.now(timezone.utc) - timedelta(seconds=120)
    db_session.commit()

    reclaimed = claim_next_scoring_job(db_session, worker_id="recovery-worker", lease_seconds=30)
    assert reclaimed is not None
    assert reclaimed.id == job.id
    assert reclaimed.attempts == 2

    # Failing below max_attempts returns to pending; failing at max_attempts marks failed
    mark_job_failed(db_session, reclaimed.id, "Transient error")
    db_session.refresh(reclaimed)
    assert reclaimed.status == "pending"

    reclaimed2 = claim_next_scoring_job(db_session, worker_id="recovery-worker", lease_seconds=30)
    assert reclaimed2 is not None
    assert reclaimed2.attempts == 3
    mark_job_failed(db_session, reclaimed2.id, "Terminal error")
    db_session.refresh(reclaimed2)
    assert reclaimed2.status == "failed"


def test_priority_queue_ordering_and_stale_forecast_after_repair(client, db_session):
    planner_hdr = login_as(client, "planner")
    queue_res = client.get("/api/v1/maintenance/queue")
    assert queue_res.status_code == 200
    queue = queue_res.json()
    assert len(queue) == 24

    # High cases must appear ahead of Moderate, Low, Normal (including unknown-history High!)
    sev_order = {"High": 4, "Moderate": 3, "Low": 2, "Normal": 1}
    ranks = [sev_order[item["effective_grade"] or "Normal"] for item in queue]
    assert ranks == sorted(ranks, reverse=True)

    # Create, assign, progress, and close a work order with geometry_changed=True on top segment
    top_seg = queue[0]
    wo_create = client.post(
        "/api/v1/work-orders",
        json={"segment_id": top_seg["segment_id"], "title": "Emergency Tamping"},
        headers=planner_hdr,
    )
    assert wo_create.status_code == 201
    wo_id = wo_create.json()["id"]

    # Assign -> In Progress -> Close
    assert (
        client.patch(
            f"/api/v1/work-orders/{wo_id}",
            json={"status": "In Progress", "note": "Crew on site"},
            headers=planner_hdr,
        ).status_code
        == 200
    )
    close_res = client.patch(
        f"/api/v1/work-orders/{wo_id}",
        json={
            "status": "Closed",
            "completion_notes": "Tamping completed over full 100 m segment.",
            "geometry_changed": True,
        },
        headers=planner_hdr,
    )
    assert close_res.status_code == 200
    assert close_res.json()["status"] == "Closed"

    # Verify pre-repair forecast is now stale_repair!
    seg_detail = client.get(f"/api/v1/segments/{top_seg['segment_id']}").json()
    assert seg_detail["segment"]["latest"]["forecast_status"] == "stale_repair"
    assert seg_detail["segment"]["latest"]["forecast_longitudinal_mm"] is None


def test_admin_model_retrain_activation_and_rollback(client):
    admin_hdr = login_as(client, "admin")
    models_before = client.get("/api/v1/admin/model-versions").json()
    orig_active = next(m for m in models_before if m["status"] == "active")

    # Retrain candidate model
    retrain_res = client.post("/api/v1/admin/retrain", headers=admin_hdr)
    assert retrain_res.status_code == 201, retrain_res.text
    cand = retrain_res.json()
    assert cand["status"] == "candidate"

    # Activate candidate
    act_res = client.post(f"/api/v1/admin/model-versions/{cand['id']}/activate", headers=admin_hdr)
    assert act_res.status_code == 200
    assert act_res.json()["status"] == "active"

    # Rollback to original active model
    rb_res = client.post(f"/api/v1/admin/model-versions/{orig_active['id']}/activate", headers=admin_hdr)
    assert rb_res.status_code == 200
    assert rb_res.json()["status"] == "active"

    # Audit trail recorded
    audits = client.get("/api/v1/admin/audit-events").json()
    actions = [ev["action"] for ev in audits["items"]]
    assert "model_version_activated" in actions


def test_possession_simulator_and_batch_dispatch_rbac(client):
    # Inspector can run simulation read-only, but cannot dispatch work orders
    insp_hdr = login_as(client, "inspector")
    sim_res = client.post(
        "/api/v1/maintenance/simulate",
        json={"possession_hours": 5.0, "max_budget_k": 50.0, "strategy": "speed_recovery"},
        headers=insp_hdr,
    )
    assert sim_res.status_code == 200, sim_res.text
    sim_body = sim_res.json()
    assert sim_body["delta"]["hours_used"] <= 5.0
    assert sim_body["delta"]["selected_count"] >= 1
    assert len(sim_body["chainage_profile"]) >= 1

    target_ids = [s["segment_id"] for s in sim_body["segments"] if s["selected"] and not s["open_work_order_id"]]
    assert target_ids, "Expected at least one simulated dispatchable segment"

    forbidden_dispatch = client.post(
        "/api/v1/maintenance/dispatch-plan",
        json={"segment_ids": target_ids[:2], "strategy": "speed_recovery", "possession_hours": 5.0},
        headers=insp_hdr,
    )
    assert forbidden_dispatch.status_code == 403

    # Planner can batch-dispatch and duplicate dispatch skips existing open WOs
    planner_hdr = login_as(client, "planner")
    ok_dispatch = client.post(
        "/api/v1/maintenance/dispatch-plan",
        json={"segment_ids": target_ids[:2], "strategy": "speed_recovery", "possession_hours": 5.0, "note": "Night gang A"},
        headers=planner_hdr,
    )
    assert ok_dispatch.status_code == 201, ok_dispatch.text
    d1 = ok_dispatch.json()
    assert d1["created_count"] == len(target_ids[:2])
    assert d1["skipped_count"] == 0

    repeat_dispatch = client.post(
        "/api/v1/maintenance/dispatch-plan",
        json={"segment_ids": target_ids[:2], "strategy": "speed_recovery", "possession_hours": 5.0},
        headers=planner_hdr,
    )
    assert repeat_dispatch.status_code == 201
    assert repeat_dispatch.json()["created_count"] == 0
    assert repeat_dispatch.json()["skipped_count"] == len(target_ids[:2])

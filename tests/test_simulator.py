from __future__ import annotations

from datetime import datetime, timezone
import sys
from types import ModuleType
from unittest.mock import MagicMock

from backend.app.schemas.corridors import LatestAssessmentSummary, SegmentSummaryOut
from backend.app.schemas.maintenance import PossessionSimulationRequest
from backend.app.services import simulator


def _make_segment(
    *,
    seg_id: int,
    code: str,
    start_m: float,
    track_type: str = "Ballasted",
    grade: str = "High",
    long_mm: float = 18.5,
    twist_mm: float = 8.4,
    cross_mm: float = 6.5,
    change_mm: float = 2.1,
    traffic: float = 42.0,
    open_wo_count: int = 0,
) -> SegmentSummaryOut:
    return SegmentSummaryOut(
        id=seg_id,
        corridor_id=1,
        corridor_code="CORR-01",
        track_code="UP",
        segment_code=code,
        start_chainage_m=start_m,
        end_chainage_m=start_m + 100.0,
        length_m=100.0,
        track_type=track_type,
        traffic_exposure_value=traffic,
        traffic_exposure_unit="MGT/yr",
        traffic_exposure_period="annual",
        geometry_geojson=None,
        open_work_order_count=open_wo_count,
        latest=LatestAssessmentSummary(
            assessment_id=seg_id * 10,
            inspection_id=seg_id * 100,
            observed_at=datetime(2026, 12, 1, tzinfo=timezone.utc),
            effective_grade=grade,
            predicted_grade=grade,
            verification_status="verified",
            observed_longitudinal_mm=long_mm,
            observed_twist_mm=twist_mm,
            observed_cross_level_mm=cross_mm,
            forecasted_change_mm=change_mm,
            forecast_status="fresh",
            class_probabilities={"High": 0.9 if grade == "High" else 0.1},
        ),
    )


def test_engineering_helpers_match_en13848_thresholds():
    assert simulator.compute_tqi(0.0) == 9.9
    assert simulator.compute_tqi(20.0) == 5.2

    spd_high, line_ballasted, restricted = simulator.compute_tsr_speed(22.5, 9.8, 7.0, "High", "Ballasted")
    assert spd_high == 40
    assert line_ballasted == 110
    assert restricted is True

    spd_mod, line_slab, restricted_mod = simulator.compute_tsr_speed(12.5, 4.0, 5.0, "Moderate", "Slab")
    assert spd_mod == 80
    assert line_slab == 130
    assert restricted_mod is True

    spd_norm, _, restricted_norm = simulator.compute_tsr_speed(4.2, 1.8, 2.0, "Normal", "Ballasted")
    assert spd_norm == 110
    assert restricted_norm is False

    assert simulator.compute_segment_delay_minutes(100.0, 40, 110) > simulator.compute_segment_delay_minutes(100.0, 80, 110)
    assert simulator.compute_segment_delay_minutes(100.0, 110, 110) == 0.0


def test_simulate_possession_plan_respects_constraints_and_manual_override(monkeypatch):
    segs = [
        _make_segment(seg_id=1, code="CORR-01-UP-0000", start_m=0, grade="High", long_mm=22.4, twist_mm=9.6, cross_mm=7.5, change_mm=2.5),
        _make_segment(seg_id=2, code="CORR-01-UP-0100", start_m=100, grade="Moderate", long_mm=13.0, twist_mm=5.2, cross_mm=6.2, change_mm=1.8),
        _make_segment(seg_id=3, code="CORR-01-UP-0200", start_m=200, grade="Low", long_mm=7.5, twist_mm=2.8, cross_mm=3.1, change_mm=0.9),
        _make_segment(seg_id=4, code="CORR-01-UP-0300", start_m=300, grade="Normal", long_mm=4.1, twist_mm=1.6, cross_mm=1.8, change_mm=0.1),
    ]

    monkeypatch.setattr(simulator, "build_segment_summaries", lambda db, **kw: segs)
    monkeypatch.setattr(simulator, "_load_recent_vision_map", lambda db: {"CORR-01-UP-0000": ("Critical", 2)})
    monkeypatch.setattr(simulator, "_load_open_work_orders_map", lambda db, ids: {})

    fake_db = MagicMock()

    # Tight 3.0 hour window should pick High + Moderate (1.8h + 1.2h = 3.0h) and skip Normal
    res = simulator.simulate_possession_plan(
        fake_db,
        PossessionSimulationRequest(possession_hours=3.0, max_budget_k=50.0, strategy="speed_recovery"),
    )
    selected_ids = {s.segment_id for s in res.segments if s.selected}
    assert selected_ids == {1, 2}
    assert res.delta.hours_used == 3.0
    assert res.delta.tqi_lift > 0
    assert res.delta.delay_minutes_saved_per_run > 0
    assert res.delta.tsrs_lifted_count == 2
    assert res.manual_override is False

    # Manual override selects only segment 3
    manual_res = simulator.simulate_possession_plan(
        fake_db,
        PossessionSimulationRequest(possession_hours=3.0, max_budget_k=50.0, selected_segment_ids=[3]),
    )
    assert manual_res.manual_override is True
    assert {s.segment_id for s in manual_res.segments if s.selected} == {3}


def test_strategies_open_wo_filter_and_dispatch(monkeypatch):
    segs = [
        _make_segment(seg_id=1, code="CORR-01-UP-0000", start_m=0, grade="High", long_mm=18.0, twist_mm=8.5, cross_mm=6.2, change_mm=0.2, traffic=20.0),
        _make_segment(seg_id=2, code="CORR-01-UP-0100", start_m=100, grade="Moderate", long_mm=12.5, twist_mm=5.0, cross_mm=4.5, change_mm=4.2, traffic=60.0),
    ]
    open_wo = MagicMock()
    open_wo.id = 77
    open_wo.status = "Assigned"

    monkeypatch.setattr(simulator, "build_segment_summaries", lambda db, **kw: segs)
    monkeypatch.setattr(simulator, "_load_recent_vision_map", lambda db: {})
    monkeypatch.setattr(simulator, "_load_open_work_orders_map", lambda db, ids: {1: open_wo})

    fake_db = MagicMock()

    # With include_with_open_wo=False, segment 1 (open WO #77) is skipped by auto optimizer
    res_skip = simulator.simulate_possession_plan(
        fake_db,
        PossessionSimulationRequest(possession_hours=5.0, max_budget_k=50.0, include_with_open_wo=False, strategy="prevent_drift"),
    )
    assert [s.segment_id for s in res_skip.segments if s.selected] == [2]
    assert res_skip.delta.drift_prevented_mm_total > 0

    # With include_with_open_wo=True, both segments fit in 5.0h
    res_inc = simulator.simulate_possession_plan(
        fake_db,
        PossessionSimulationRequest(possession_hours=5.0, max_budget_k=50.0, include_with_open_wo=True, strategy="risk_reduction"),
    )
    assert {s.segment_id for s in res_inc.segments if s.selected} == {1, 2}

    # Verify dispatch_possession_plan skips segment 1 (open WO) and creates WO only for segment 2
    created_calls = []
    stub_wo_mod = ModuleType("backend.app.services.work_orders")

    def fake_create_wo(db, **kwargs):
        created_calls.append(kwargs)
        w = MagicMock()
        w.id = 200 + len(created_calls)
        return w

    stub_wo_mod.create_work_order = fake_create_wo  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "backend.app.services.work_orders", stub_wo_mod)
    monkeypatch.setattr(simulator, "log_audit_event", lambda *a, **kw: None)
    fake_db.get.side_effect = lambda model, pk: MagicMock(id=pk, segment_code=f"SEG-{pk}")

    created, skipped = simulator.dispatch_possession_plan(
        fake_db,
        segment_ids=[1, 2, 2],  # duplicate 2 should deduplicate
        strategy="prevent_drift",
        possession_hours=5.0,
        actor_id=9,
        note="Possession batch",
    )
    assert len(created) == 1
    assert skipped == ["SEG-1"]
    assert created_calls[0]["segment_id"] == 2
    assert "Possession batch" in created_calls[0]["description"]


def test_maintenance_simulator_fastapi_routes_and_rbac(monkeypatch):
    # Ensure backend modules load cleanly even if optional DB/hashing/ML drivers aren't installed locally
    def _ensure_stub(dotted_name: str, attrs: dict[str, object] | None = None):
        parts = dotted_name.split(".")
        for idx in range(1, len(parts) + 1):
            pkg = ".".join(parts[:idx])
            if pkg in sys.modules:
                continue
            try:
                __import__(pkg)
            except ModuleNotFoundError:
                mod = ModuleType(pkg)
                mod.__path__ = []  # type: ignore[attr-defined]
                monkeypatch.setitem(sys.modules, pkg, mod)
                if idx > 1:
                    parent = sys.modules[".".join(parts[: idx - 1])]
                    setattr(parent, parts[idx - 1], mod)
        target = sys.modules[dotted_name]
        for k, v in (attrs or {}).items():
            setattr(target, k, v)

    _ensure_stub("psycopg")
    _ensure_stub("statsmodels.tsa.arima.model", {"ARIMA": MagicMock})
    _ensure_stub("statsmodels.tsa.statespace.sarimax", {"SARIMAX": MagicMock})
    _ensure_stub("argon2", {"PasswordHasher": MagicMock})
    _ensure_stub("argon2.exceptions", {"VerifyMismatchError": Exception})

    fake_session_mod = ModuleType("backend.app.db.session")
    fake_session_mod.get_db = lambda: None  # type: ignore[attr-defined]
    fake_session_mod.SessionLocal = MagicMock()  # type: ignore[attr-defined]
    fake_session_mod.engine = MagicMock()  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "backend.app.db.session", fake_session_mod)

    fake_wo_mod = ModuleType("backend.app.services.work_orders")
    fake_wo_mod.create_work_order = MagicMock()  # type: ignore[attr-defined]
    fake_wo_mod.update_work_order = MagicMock()  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "backend.app.services.work_orders", fake_wo_mod)

    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from backend.app.api.deps import get_current_user
    from backend.app.api.v1 import maintenance

    segs = [
        _make_segment(seg_id=10, code="CORR-01-UP-0000", start_m=0, grade="High", long_mm=21.0, twist_mm=8.5, cross_mm=6.5, change_mm=2.0),
    ]
    monkeypatch.setattr(simulator, "build_segment_summaries", lambda db, **kw: segs)
    monkeypatch.setattr(simulator, "_load_recent_vision_map", lambda db: {})
    monkeypatch.setattr(simulator, "_load_open_work_orders_map", lambda db, ids: {})

    fake_db = MagicMock()
    role_holder = {"role": "inspector", "id": 1, "full_name": "Demo Inspector"}

    def fake_user():
        u = MagicMock()
        u.id = role_holder["id"]
        u.role = role_holder["role"]
        u.full_name = role_holder["full_name"]
        return u

    test_app = FastAPI()
    test_app.include_router(maintenance.router, prefix="/api/v1")
    test_app.dependency_overrides[get_current_user] = fake_user
    test_app.dependency_overrides[fake_session_mod.get_db] = lambda: fake_db

    with TestClient(test_app) as client:
        # 1. Inspector can simulate
        sim_res = client.post(
            "/api/v1/maintenance/simulate",
            json={"possession_hours": 4.0, "max_budget_k": 40.0, "strategy": "speed_recovery"},
        )
        assert sim_res.status_code == 200, sim_res.text
        body = sim_res.json()
        assert body["corridor_code"] == "CORR-01"
        assert body["delta"]["selected_count"] == 1
        assert body["delta"]["tsrs_lifted_count"] == 1

        # 2. Inspector is forbidden from batch-dispatching work orders
        forb = client.post(
            "/api/v1/maintenance/dispatch-plan",
            json={"segment_ids": [10], "strategy": "speed_recovery", "possession_hours": 4.0},
        )
        assert forb.status_code == 403

        # 3. Planner is allowed, empty segment_ids returns 422, valid segment_ids returns 201
        role_holder["role"] = "planner"
        bad = client.post(
            "/api/v1/maintenance/dispatch-plan",
            json={"segment_ids": [], "strategy": "speed_recovery", "possession_hours": 4.0},
        )
        assert bad.status_code == 422

        wo_mock = MagicMock()
        wo_mock.id = 501
        wo_mock.segment_id = 10
        wo_mock.assessment_id = 100
        wo_mock.policy_version = "priority-policy-v1.0"
        wo_mock.title = "Heavy Tamping & Geometry Lining — CORR-01-UP-0000"
        wo_mock.description = "Dispatched"
        wo_mock.status = "Open"
        wo_mock.priority_grade_snapshot = "High"
        wo_mock.priority_reason_snapshot = "High severity"
        wo_mock.requested_by_id = 1
        wo_mock.assigned_to_id = None
        wo_mock.due_date = None
        wo_mock.closed_at = None
        wo_mock.completion_notes = None
        wo_mock.geometry_changed = None
        wo_mock.created_at = datetime(2026, 12, 4, tzinfo=timezone.utc)
        wo_mock.updated_at = datetime(2026, 12, 4, tzinfo=timezone.utc)
        wo_mock.events = []
        monkeypatch.setattr(maintenance, "dispatch_possession_plan", lambda db, **kw: ([wo_mock], []))
        fake_db.get.return_value = MagicMock(id=10, corridor_id=1, segment_code="CORR-01-UP-0000", track_code="UP", code="CORR-01")
        fake_db.scalars.return_value.all.return_value = []

        ok = client.post(
            "/api/v1/maintenance/dispatch-plan",
            json={"segment_ids": [10], "strategy": "speed_recovery", "possession_hours": 4.0},
        )
        assert ok.status_code == 201, ok.text
        assert ok.json()["created_count"] == 1
        assert ok.json()["created_work_orders"][0]["id"] == 501



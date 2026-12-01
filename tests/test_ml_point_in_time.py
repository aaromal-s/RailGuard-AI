from __future__ import annotations

from datetime import datetime, timedelta, timezone
import numpy as np
import pandas as pd

from ml.evaluation.metrics import compute_classification_metrics
from ml.features.builder import (
    build_point_in_time_features,
    has_known_maintenance_history,
    pair_horizon_targets,
)
from ml.scoring.explainer import compute_local_shap_explanation
from ml.training.timeseries import backtest_and_forecast_corridor, build_corridor_monthly_panel


def _dt(day_offset: int, hour: int = 10) -> datetime:
    return datetime(2026, 6, 1, hour, 0, tzinfo=timezone.utc) + timedelta(days=day_offset)


def test_point_in_time_feature_cutoff_excludes_future_availability():
    inspections = pd.DataFrame(
        [
            {
                "id": 1,
                "segment_id": 10,
                "observed_at": _dt(0),
                "available_at": _dt(0, 12),
                "measurement_basis": "EN_13848_D1_25M_CHORD",
                "segment_length_m": 100.0,
                "longitudinal_level_abs_max_mm": 6.0,
            },
            {
                # Observed earlier than id=3, but NOT available until day 50 (delayed ingestion!)
                "id": 2,
                "segment_id": 10,
                "observed_at": _dt(15),
                "available_at": _dt(50, 12),
                "measurement_basis": "EN_13848_D1_25M_CHORD",
                "segment_length_m": 100.0,
                "longitudinal_level_abs_max_mm": 18.0,
            },
            {
                "id": 3,
                "segment_id": 10,
                "observed_at": _dt(30),
                "available_at": _dt(30, 12),
                "measurement_basis": "EN_13848_D1_25M_CHORD",
                "segment_length_m": 100.0,
                "longitudinal_level_abs_max_mm": 7.5,
            },
        ]
    )
    cov_df = pd.DataFrame(
        [
            {
                "segment_id": 10,
                "covered_from": _dt(-120),
                "covered_to": _dt(60),
                "known_from": _dt(-120),
            }
        ]
    )
    feat_df = build_point_in_time_features(inspections, pd.DataFrame(), cov_df)
    row3 = feat_df[feat_df["id"] == 3].iloc[0]
    # Must see id=1 (6.0 mm), NOT id=2 (18.0 mm) whose available_at is day 50 > day 30!
    assert row3["prev_longitudinal_mm"] == 6.0
    assert row3["recent_longitudinal_change_mm"] == 1.5
    assert row3["observation_gap_days"] == 30.0


def test_unknown_maintenance_history_gap_and_target_pairing_rules():
    inspections = pd.DataFrame(
        [
            {
                "id": 1,
                "segment_id": 20,
                "observed_at": _dt(0),
                "available_at": _dt(0, 12),
                "measurement_basis": "EN_13848_D1_25M_CHORD",
                "segment_length_m": 100.0,
                "longitudinal_level_abs_max_mm": 8.0,
            },
            {
                # +28d repeat visit (distance 2 from 30)
                "id": 2,
                "segment_id": 20,
                "observed_at": _dt(28),
                "available_at": _dt(28, 12),
                "measurement_basis": "EN_13848_D1_25M_CHORD",
                "segment_length_m": 100.0,
                "longitudinal_level_abs_max_mm": 9.4,
            },
            {
                # +32d repeat visit (equal distance 2 from 30 -> earlier visit id=2 must win!)
                "id": 3,
                "segment_id": 20,
                "observed_at": _dt(32),
                "available_at": _dt(32, 12),
                "measurement_basis": "EN_13848_D1_25M_CHORD",
                "segment_length_m": 100.0,
                "longitudinal_level_abs_max_mm": 10.1,
            },
        ]
    )
    # Coverage with a gap at day 10..15 -> unknown history!
    gapped_cov = pd.DataFrame(
        [
            {"segment_id": 20, "covered_from": _dt(-30), "covered_to": _dt(10), "known_from": _dt(-30)},
            {"segment_id": 20, "covered_from": _dt(15), "covered_to": _dt(40), "known_from": _dt(-30)},
        ]
    )
    paired_gapped = pair_horizon_targets(inspections, pd.DataFrame(), gapped_cov)
    assert pd.isna(paired_gapped.loc[paired_gapped["id"] == 1, "target_longitudinal_mm"].iloc[0])

    # Full coverage -> id=2 (+28d, tie-break earlier) must be selected!
    full_cov = pd.DataFrame(
        [{"segment_id": 20, "covered_from": _dt(-30), "covered_to": _dt(40), "known_from": _dt(-30)}]
    )
    paired_ok = pair_horizon_targets(inspections, pd.DataFrame(), full_cov)
    assert paired_ok.loc[paired_ok["id"] == 1, "target_longitudinal_mm"].iloc[0] == 9.4

    # Geometry-changing repair between day 0 and day 28 disqualifies the pair!
    repair_ev = pd.DataFrame(
        [
            {
                "segment_id": 20,
                "geometry_changed": True,
                "completed_at": _dt(14),
                "available_at": _dt(14, 15),
            }
        ]
    )
    paired_repaired = pair_horizon_targets(inspections, repair_ev, full_cov)
    assert pd.isna(paired_repaired.loc[paired_repaired["id"] == 1, "target_longitudinal_mm"].iloc[0])


def test_unavailable_metric_and_forecast_states():
    # 1. Missing class support disables OvR ROC-AUC cleanly with explicit note
    m = compute_classification_metrics(
        y_true=["Normal", "Low", "Normal"],
        y_pred=["Normal", "Low", "Low"],
        y_proba=np.array([[0.8, 0.2, 0.0, 0.0], [0.1, 0.9, 0.0, 0.0], [0.4, 0.6, 0.0, 0.0]]),
    )
    assert m["ovr_roc_auc"] is None
    assert "missing classes" in m["roc_auc_note"].lower()

    # 2. Insufficient history disables corridor forecast cleanly
    short_df = pd.DataFrame(
        [
            {
                "id": i + 1,
                "segment_id": 1,
                "observed_at": _dt(i * 30),
                "measurement_basis": "EN_13848_D1_25M_CHORD",
                "segment_length_m": 100.0,
                "quality_status": "valid",
                "longitudinal_level_abs_max_mm": 6.0 + i * 0.3,
            }
            for i in range(4)
        ]
    )
    panel = build_corridor_monthly_panel(short_df, total_panel_segments=10)
    ts_res = backtest_and_forecast_corridor(panel, min_coverage=0.60, min_consecutive_periods=12)
    assert ts_res["status"] == "insufficient_history"
    assert ts_res["forecast_series"] == []

    # 3. Unavailable SHAP background returns explicit unavailable state
    shap_res = compute_local_shap_explanation(
        classifier_pipeline=None,
        background_df=pd.DataFrame(),
        row_df=pd.DataFrame(),
        predicted_grade="High",
    )
    assert shap_res["status"] == "unavailable"
    assert shap_res["reason"]

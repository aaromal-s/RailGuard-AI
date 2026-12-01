from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd

from ml.features.builder import (
    ALL_INPUT_FEATURES,
    CLASS_ORDER,
    build_point_in_time_features,
    has_geometry_repair_between,
    has_known_maintenance_history,
)
from ml.scoring.explainer import compute_local_shap_explanation


@lru_cache(maxsize=4)
def load_model_bundle(artifact_dir_str: str) -> dict[str, Any]:
    artifact_dir = Path(artifact_dir_str)
    manifest = json.loads((artifact_dir / "manifest.json").read_text(encoding="utf-8"))
    classifier = joblib.load(artifact_dir / "classifier_pipeline.joblib")
    regressor = joblib.load(artifact_dir / "regressor_pipeline.joblib")
    shap_background = joblib.load(artifact_dir / "shap_background.joblib")
    return {
        "manifest": manifest,
        "classifier": classifier,
        "regressor": regressor,
        "shap_background": shap_background,
    }


def score_single_inspection(
    inspection_id: int,
    inspections_df: pd.DataFrame,
    maintenance_events_df: pd.DataFrame,
    coverage_df: pd.DataFrame,
    artifact_dir: str,
    required_basis: str = "EN_13848_D1_25M_CHORD",
    required_segment_length_m: float = 100.0,
    horizon_days: int = 30,
    as_of_time: datetime | None = None,
) -> dict[str, Any]:
    """
    Score a single inspection using point-in-time features and the loaded model bundle.
    Enforces forecast freshness checks (basis match, known maintenance history, no post-inspection geometry repair).
    """
    bundle = load_model_bundle(artifact_dir)
    manifest = bundle["manifest"]
    classifier = bundle["classifier"]
    regressor = bundle["regressor"]
    shap_bg = bundle["shap_background"]

    eval_time = as_of_time or datetime.now(timezone.utc)
    feat_df = build_point_in_time_features(
        inspections_df,
        maintenance_events_df,
        coverage_df,
        as_of_time=eval_time,
    )
    target_rows = feat_df[feat_df["id"] == inspection_id]
    if target_rows.empty:
        raise ValueError(f"Inspection {inspection_id} not found in scoring feature frame.")

    row_df = target_rows.iloc[[0]].copy()
    row = row_df.iloc[0]
    X_row = row_df[ALL_INPUT_FEATURES]

    pred_grade = str(classifier.predict(X_row)[0])
    proba_arr = classifier.predict_proba(X_row)[0]
    est_classes = list(getattr(classifier, "classes_", manifest.get("class_order", CLASS_ORDER)))
    class_probs = {str(cls): round(float(p), 4) for cls, p in zip(est_classes, proba_arr)}

    obs_long = float(row["longitudinal_level_abs_max_mm"])
    obs_dt = pd.to_datetime(row["observed_at"], utc=True).to_pydatetime()
    seg_id = int(row["segment_id"])
    target_date = obs_dt + timedelta(days=horizon_days)

    # Check forecast eligibility and staleness
    forecast_val: float | None = None
    forecast_change: float | None = None
    forecast_status = "fresh"
    forecast_reason = (
        f"Forecast generated at {horizon_days}-day horizon assuming no intervening geometry-changing repair."
    )

    # Build repair & coverage lookup up to eval_time
    events_by_seg: dict[int, list[tuple[datetime, datetime, bool]]] = {}
    if maintenance_events_df is not None and not maintenance_events_df.empty:
        me = maintenance_events_df.copy()
        me["completed_at"] = pd.to_datetime(me["completed_at"], utc=True)
        me["available_at"] = pd.to_datetime(me["available_at"], utc=True)
        for r in me.itertuples(index=False):
            events_by_seg.setdefault(int(r.segment_id), []).append(
                (r.completed_at.to_pydatetime(), r.available_at.to_pydatetime(), bool(r.geometry_changed))
            )

    coverages_by_seg: dict[int, list[tuple[datetime, datetime, datetime]]] = {}
    if coverage_df is not None and not coverage_df.empty:
        cv = coverage_df.copy()
        cv["covered_from"] = pd.to_datetime(cv["covered_from"], utc=True)
        cv["covered_to"] = pd.to_datetime(cv["covered_to"], utc=True)
        cv["known_from"] = pd.to_datetime(cv["known_from"], utc=True)
        for r in cv.itertuples(index=False):
            coverages_by_seg.setdefault(int(r.segment_id), []).append(
                (r.covered_from.to_pydatetime(), r.covered_to.to_pydatetime(), r.known_from.to_pydatetime())
            )

    if str(row["measurement_basis"]) != required_basis or abs(float(row["segment_length_m"]) - required_segment_length_m) > 1e-6:
        forecast_status = "unavailable_basis_mismatch"
        forecast_reason = (
            f"Basis/length ({row['measurement_basis']}, {row['segment_length_m']}m) differs from "
            f"forecast standard ({required_basis}, {required_segment_length_m}m)."
        )
    elif has_geometry_repair_between(seg_id, obs_dt, eval_time, eval_time, events_by_seg):
        forecast_status = "stale_repair"
        forecast_reason = (
            "A geometry-changing repair was completed after this inspection; pre-repair forecast is stale "
            "until a comparable post-repair inspection is recorded."
        )
    elif not has_known_maintenance_history(seg_id, obs_dt - timedelta(days=30), obs_dt, eval_time, coverages_by_seg):
        forecast_status = "unavailable_insufficient_history"
        forecast_reason = "Maintenance history coverage around this observation is incomplete (gap treated as unknown)."
    else:
        if regressor is not None:
            raw_pred = float(regressor.predict(X_row)[0])
        else:
            raw_pred = obs_long
        forecast_val = round(max(0.0, raw_pred), 3)
        forecast_change = round(forecast_val - obs_long, 3)

    shap_payload = compute_local_shap_explanation(
        classifier_pipeline=classifier,
        background_df=shap_bg,
        row_df=row_df,
        predicted_grade=pred_grade,
        class_order=manifest.get("class_order", CLASS_ORDER),
    )

    return {
        "predicted_grade": pred_grade,
        "class_probabilities": class_probs,
        "observed_longitudinal_mm": round(obs_long, 3),
        "forecast_longitudinal_mm": forecast_val,
        "forecasted_change_mm": forecast_change,
        "horizon_days": horizon_days,
        "forecast_target_date": target_date,
        "forecast_status": forecast_status,
        "forecast_status_reason": forecast_reason,
        "shap_explanation": shap_payload,
    }

from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd
from sklearn.metrics import (
    accuracy_score,
    confusion_matrix,
    f1_score,
    mean_absolute_error,
    precision_recall_fscore_support,
    roc_auc_score,
    root_mean_squared_error,
)

from ml.features.builder import CLASS_ORDER


def compute_classification_metrics(
    y_true: list[str] | np.ndarray,
    y_pred: list[str] | np.ndarray,
    y_proba: np.ndarray | None = None,
    labels: list[str] = CLASS_ORDER,
) -> dict[str, Any]:
    y_true_arr = np.asarray(y_true)
    y_pred_arr = np.asarray(y_pred)

    acc = float(accuracy_score(y_true_arr, y_pred_arr))
    macro_f1 = float(f1_score(y_true_arr, y_pred_arr, labels=labels, average="macro", zero_division=0))

    prec, rec, f1, supp = precision_recall_fscore_support(
        y_true_arr, y_pred_arr, labels=labels, zero_division=0
    )
    per_class = {}
    for idx, label in enumerate(labels):
        per_class[label] = {
            "precision": round(float(prec[idx]), 4),
            "recall": round(float(rec[idx]), 4),
            "f1": round(float(f1[idx]), 4),
            "support": int(supp[idx]),
        }

    cm = confusion_matrix(y_true_arr, y_pred_arr, labels=labels).tolist()
    high_recall = per_class["High"]["recall"]

    # Count High true cases predicted at a lower grade
    high_mask = y_true_arr == "High"
    high_underpredicted = int(np.sum(high_mask & (y_pred_arr != "High")))

    ovr_roc_auc: float | None = None
    roc_note = "Computed (one-vs-rest macro)"
    if y_proba is not None:
        present_classes = set(y_true_arr.tolist())
        if len(present_classes) == len(labels):
            try:
                y_true_idx = np.array([labels.index(c) for c in y_true_arr])
                ovr_roc_auc = round(
                    float(roc_auc_score(y_true_idx, y_proba, multi_class="ovr", average="macro")),
                    4,
                )
            except ValueError as exc:
                roc_note = f"Unavailable: {exc}"
        else:
            roc_note = f"Unavailable: test split missing classes ({sorted(set(labels) - present_classes)})"
    else:
        roc_note = "Unavailable for deterministic/non-probabilistic baseline"

    return {
        "accuracy": round(acc, 4),
        "macro_f1": round(macro_f1, 4),
        "high_recall": round(high_recall, 4),
        "high_underpredicted_count": high_underpredicted,
        "ovr_roc_auc": ovr_roc_auc,
        "roc_auc_note": roc_note,
        "per_class": per_class,
        "confusion_matrix": {"labels": labels, "matrix": cm},
    }


def compute_regression_metrics(
    y_true: np.ndarray,
    y_pred: np.ndarray,
    current_observed: np.ndarray,
) -> dict[str, Any]:
    if len(y_true) == 0:
        return {
            "pair_count": 0,
            "mae_mm": None,
            "rmse_mm": None,
            "worsening_pair_count": 0,
            "worsening_mae_mm": None,
        }
    mae = float(mean_absolute_error(y_true, y_pred))
    rmse = float(root_mean_squared_error(y_true, y_pred))

    worsening_mask = y_true > current_observed
    worsening_count = int(np.sum(worsening_mask))
    worsening_mae = (
        round(float(mean_absolute_error(y_true[worsening_mask], y_pred[worsening_mask])), 4)
        if worsening_count > 0
        else None
    )
    return {
        "pair_count": int(len(y_true)),
        "mae_mm": round(mae, 4),
        "rmse_mm": round(rmse, 4),
        "worsening_pair_count": worsening_count,
        "worsening_mae_mm": worsening_mae,
    }


def compute_queue_replay(
    test_df: pd.DataFrame,
    pred_grades: list[str],
    pred_forecast_mm: np.ndarray,
    capacity_k: int = 6,
) -> dict[str, Any]:
    """
    Replay ranked priority queue at fixed capacity K on test inspections.
    Compares Priority Policy (Grade -> Forecasted Worsening -> Traffic Exposure -> Segment)
    against a Severity-Only queue on capture of later-verified priority cases (High or Moderate).
    """
    if test_df.empty:
        return {"capacity_k": capacity_k, "status": "unavailable", "reason": "No test records"}

    df = test_df.copy().reset_index(drop=True)
    severity_rank = {"High": 4, "Moderate": 3, "Low": 2, "Normal": 1}
    df["pred_grade"] = pred_grades
    df["pred_sev_rank"] = df["pred_grade"].map(severity_rank).fillna(1)
    df["forecasted_change_mm"] = pred_forecast_mm - df["longitudinal_level_abs_max_mm"].astype(float)
    df["traffic_exposure"] = df["traffic_exposure_value"].fillna(-1.0).astype(float)
    df["is_verified_priority"] = df["true_grade"].isin(["High", "Moderate"]).astype(int)
    df["is_verified_high"] = (df["true_grade"] == "High").astype(int)

    # Group by evaluation month / wave so replay uses only evidence available at each wave
    df["wave"] = pd.to_datetime(df["observed_at"], utc=True).dt.tz_convert(None).dt.to_period("M").astype(str)
    policy_captured = 0
    sev_only_captured = 0
    policy_high_captured = 0
    sev_only_high_captured = 0
    total_priority_cases = 0
    total_high_cases = 0
    waves_evaluated = 0

    for _, wave_df in df.groupby("wave"):
        # Deduplicate to latest observation per segment in the wave
        latest_wave = wave_df.sort_values("observed_at").groupby("segment_id", as_index=False).tail(1)
        if len(latest_wave) < 2:
            continue
        waves_evaluated += 1
        total_priority_cases += int(latest_wave["is_verified_priority"].sum())
        total_high_cases += int(latest_wave["is_verified_high"].sum())

        k = min(capacity_k, len(latest_wave))
        policy_top = latest_wave.sort_values(
            ["pred_sev_rank", "forecasted_change_mm", "traffic_exposure", "segment_code"],
            ascending=[False, False, False, True],
        ).head(k)
        # Severity-only baseline breaks ties arbitrarily / by segment_code only
        sev_top = latest_wave.sort_values(
            ["pred_sev_rank", "segment_code"],
            ascending=[False, True],
        ).head(k)

        policy_captured += int(policy_top["is_verified_priority"].sum())
        sev_only_captured += int(sev_top["is_verified_priority"].sum())
        policy_high_captured += int(policy_top["is_verified_high"].sum())
        sev_only_high_captured += int(sev_top["is_verified_high"].sum())

    if waves_evaluated == 0 or total_priority_cases == 0:
        return {
            "capacity_k": capacity_k,
            "status": "unavailable",
            "reason": "Insufficient wave coverage in test split",
        }

    return {
        "capacity_k": capacity_k,
        "waves_evaluated": waves_evaluated,
        "outcome_definition": "Capture of later-verified High or Moderate segments within top-K per monthly review wave",
        "total_verified_priority_cases": total_priority_cases,
        "total_verified_high_cases": total_high_cases,
        "policy_priority_captured": policy_captured,
        "severity_only_priority_captured": sev_only_captured,
        "policy_capture_rate": round(policy_captured / total_priority_cases, 4),
        "severity_only_capture_rate": round(sev_only_captured / total_priority_cases, 4),
        "policy_high_captured": policy_high_captured,
        "severity_only_high_captured": sev_only_high_captured,
    }

from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd
import shap

from ml.features.builder import ALL_INPUT_FEATURES, CLASS_ORDER, FEATURE_DISPLAY_NAMES


def _map_transformed_name_to_original(transformed_name: str) -> str:
    """Map ColumnTransformer output feature names (e.g. num__gauge_deviation_mm, cat__track_type_Ballasted) back to user-facing input features."""
    raw = transformed_name.split("__", 1)[-1]
    for feat in ALL_INPUT_FEATURES:
        if raw == feat or raw.startswith(f"{feat}_"):
            return feat
    return raw


def compute_local_shap_explanation(
    classifier_pipeline: Any,
    background_df: pd.DataFrame,
    row_df: pd.DataFrame,
    predicted_grade: str,
    class_order: list[str] = CLASS_ORDER,
    top_k: int = 6,
) -> dict[str, Any]:
    """
    Syllabus Unit III: Compute local SHAP explanation for the predicted class actually shown,
    mapping transformed/encoded columns back to user-facing measurement names and labeling
    the explanation output type (probability vs decision margin).
    """
    try:
        if background_df is None or background_df.empty:
            return {
                "status": "unavailable",
                "reason": "Reproducible training background sample is unavailable.",
                "output_type": None,
                "target_class": predicted_grade,
                "drivers": [],
            }

        preproc = classifier_pipeline.named_steps.get("preprocessor")
        estimator = classifier_pipeline.named_steps.get("classifier")
        if preproc is None or estimator is None:
            return {
                "status": "unavailable",
                "reason": "Active classifier is a non-pipeline baseline without feature attributions.",
                "output_type": None,
                "target_class": predicted_grade,
                "drivers": [],
            }

        X_bg = preproc.transform(background_df[ALL_INPUT_FEATURES])
        X_row = preproc.transform(row_df[ALL_INPUT_FEATURES])
        if hasattr(X_bg, "toarray"):
            X_bg = X_bg.toarray()
        if hasattr(X_row, "toarray"):
            X_row = X_row.toarray()

        feat_names = list(preproc.get_feature_names_out())
        est_classes = list(getattr(estimator, "classes_", class_order))
        if predicted_grade not in est_classes:
            return {
                "status": "unavailable",
                "reason": f"Predicted grade '{predicted_grade}' not found in estimator classes.",
                "output_type": None,
                "target_class": predicted_grade,
                "drivers": [],
            }
        class_idx = est_classes.index(predicted_grade)

        output_type = "probability"
        # Use KernelExplainer / Permutation / Linear / Tree depending on estimator
        est_type = type(estimator).__name__
        if est_type == "LogisticRegression":
            explainer = shap.LinearExplainer(estimator, X_bg)
            shap_vals = explainer.shap_values(X_row)
            output_type = "log_odds_margin"
        elif est_type == "DecisionTreeClassifier":
            explainer = shap.TreeExplainer(estimator, data=X_bg, model_output="probability")
            shap_vals = explainer.shap_values(X_row)
            output_type = "probability"
        else:
            # BaggingClassifier or general probabilistic classifier: explain probability for target class
            def predict_fn(X_arr: np.ndarray) -> np.ndarray:
                return estimator.predict_proba(X_arr)

            bg_summary = X_bg[: min(30, len(X_bg))]
            explainer = shap.KernelExplainer(predict_fn, bg_summary)
            shap_vals = explainer.shap_values(X_row, nsamples=80, silent=True)
            output_type = "probability"

        # Normalize shap_vals shape across SHAP versions:
        # Either list of (n_samples, n_features) per class, or ndarray (n_samples, n_features, n_classes)
        if isinstance(shap_vals, list):
            vec = np.asarray(shap_vals[class_idx][0], dtype=float)
        else:
            arr = np.asarray(shap_vals, dtype=float)
            if arr.ndim == 3:
                vec = arr[0, :, class_idx]
            elif arr.ndim == 2:
                vec = arr[0, :]
            else:
                vec = arr.ravel()

        # Aggregate encoded/one-hot columns back to original user-facing feature level
        aggregated: dict[str, float] = {}
        for t_name, val in zip(feat_names, vec):
            orig = _map_transformed_name_to_original(t_name)
            aggregated[orig] = aggregated.get(orig, 0.0) + float(val)

        raw_row = row_df.iloc[0].to_dict()
        drivers = []
        for feat, contribution in sorted(aggregated.items(), key=lambda kv: abs(kv[1]), reverse=True)[:top_k]:
            raw_val = raw_row.get(feat)
            if isinstance(raw_val, float) and np.isnan(raw_val):
                display_val = "Missing (imputed)"
            else:
                display_val = raw_val
            drivers.append(
                {
                    "feature": feat,
                    "label": FEATURE_DISPLAY_NAMES.get(feat, feat),
                    "value": display_val,
                    "contribution": round(float(contribution), 4),
                    "direction": "increases_risk" if contribution >= 0 else "decreases_risk",
                }
            )

        return {
            "status": "available",
            "output_type": output_type,
            "target_class": predicted_grade,
            "estimator": est_type,
            "background_sample_size": int(len(background_df)),
            "drivers": drivers,
        }
    except Exception as exc:
        return {
            "status": "unavailable",
            "reason": f"SHAP explanation computation failed: {exc}",
            "output_type": None,
            "target_class": predicted_grade,
            "drivers": [],
        }

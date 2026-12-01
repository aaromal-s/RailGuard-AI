from __future__ import annotations

import json
import platform
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
import sklearn
import statsmodels
import shap
from sklearn.compose import ColumnTransformer
from sklearn.dummy import DummyClassifier
from sklearn.ensemble import BaggingClassifier, RandomForestRegressor
from sklearn.impute import SimpleImputer
from sklearn.inspection import permutation_importance
from sklearn.linear_model import LogisticRegression, Ridge
from sklearn.metrics import f1_score
from sklearn.model_selection import GridSearchCV, RandomizedSearchCV
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler
from sklearn.tree import DecisionTreeClassifier

from ml.evaluation.metrics import (
    compute_classification_metrics,
    compute_queue_replay,
    compute_regression_metrics,
)
from ml.features.builder import (
    ALL_INPUT_FEATURES,
    CATEGORICAL_FEATURES,
    CLASS_ORDER,
    FEATURE_DISPLAY_NAMES,
    NUMERIC_FEATURES,
    build_point_in_time_features,
    compute_rule_grade,
    pair_horizon_targets,
)
from ml.training.eda import run_eda_report
from ml.training.timeseries import backtest_and_forecast_corridor, build_corridor_monthly_panel


def make_preprocessor() -> ColumnTransformer:
    num_pipe = Pipeline(
        steps=[
            ("imputer", SimpleImputer(strategy="median")),
            ("scaler", StandardScaler()),
        ]
    )
    cat_pipe = Pipeline(
        steps=[
            ("imputer", SimpleImputer(strategy="most_frequent")),
            ("encoder", OneHotEncoder(handle_unknown="ignore")),
        ]
    )
    return ColumnTransformer(
        transformers=[
            ("num", num_pipe, NUMERIC_FEATURES),
            ("cat", cat_pipe, CATEGORICAL_FEATURES),
        ]
    )


def _expanding_date_folds(
    df: pd.DataFrame,
    avail_col: str,
    n_splits: int = 3,
) -> list[tuple[np.ndarray, np.ndarray]]:
    """
    Build expanding forward-chaining date-based folds on df (already sorted by observed_at).
    Ensures observations from the same date stay together and training records have avail_col <= fold_cutoff.
    """
    unique_dates = np.sort(df["observed_at"].dt.normalize().unique())
    if len(unique_dates) < n_splits + 2:
        # Fallback index split keeping dates grouped
        n = len(df)
        cut = max(1, int(n * 0.65))
        return [(np.arange(0, cut), np.arange(cut, n))]

    folds: list[tuple[np.ndarray, np.ndarray]] = []
    # Split unique_dates into (n_splits + 1) chunks
    chunk_edges = np.linspace(0, len(unique_dates), n_splits + 2, dtype=int)
    for k in range(1, n_splits + 1):
        train_end_date = unique_dates[chunk_edges[k] - 1]
        val_end_date = unique_dates[chunk_edges[k + 1] - 1]
        train_mask = (df["observed_at"].dt.normalize() <= train_end_date) & (
            df[avail_col].dt.normalize() <= train_end_date
        )
        val_mask = (df["observed_at"].dt.normalize() > train_end_date) & (
            df["observed_at"].dt.normalize() <= val_end_date
        )
        tr_idx = np.where(train_mask)[0]
        va_idx = np.where(val_mask)[0]
        if len(tr_idx) >= 10 and len(va_idx) >= 5:
            folds.append((tr_idx, va_idx))

    if not folds:
        n = len(df)
        cut = max(1, int(n * 0.7))
        folds.append((np.arange(0, cut), np.arange(cut, n)))
    return folds


def _mean_cv_macro_f1(estimator_factory, X: pd.DataFrame, y: np.ndarray, folds: list[tuple[np.ndarray, np.ndarray]]) -> float:
    scores = []
    for tr_idx, va_idx in folds:
        est = estimator_factory()
        est.fit(X.iloc[tr_idx], y[tr_idx])
        preds = est.predict(X.iloc[va_idx])
        scores.append(float(f1_score(y[va_idx], preds, labels=CLASS_ORDER, average="macro", zero_division=0)))
    return float(np.mean(scores)) if scores else 0.0


def train_and_evaluate(
    inspections_df: pd.DataFrame,
    maintenance_events_df: pd.DataFrame,
    coverage_df: pd.DataFrame,
    total_panel_segments: int,
    artifacts_root: Path,
    version_tag: str | None = None,
    provenance_source: str = "synthetic_academic_demo",
    horizon_days: int = 30,
) -> dict[str, Any]:
    """
    Execute full Syllabus Units I-VI training, evaluation, and artifact bundling.
    """
    if version_tag is None:
        version_tag = f"model-{datetime.now(timezone.utc).strftime('%Y%m%d-%H%M%S')}"

    artifact_dir = artifacts_root / version_tag
    artifact_dir.mkdir(parents=True, exist_ok=True)

    # Filter eligible inspections with verified/trusted labels
    df = inspections_df.copy()
    df = df[df["quality_status"] != "rejected"].copy()
    df["observed_at"] = pd.to_datetime(df["observed_at"], utc=True)
    df["available_at"] = pd.to_datetime(df["available_at"], utc=True)
    if "label_available_at" not in df.columns:
        df["label_available_at"] = df["available_at"]
    else:
        df["label_available_at"] = pd.to_datetime(df["label_available_at"], utc=True)

    # Unit I: Point-in-time feature construction & target pairing
    feat_df = build_point_in_time_features(df, maintenance_events_df, coverage_df)
    paired_df = pair_horizon_targets(
        feat_df,
        maintenance_events_df,
        coverage_df,
        horizon_days=horizon_days,
        window_min_days=horizon_days - 7,
        window_max_days=horizon_days + 7,
    )
    paired_df = paired_df.sort_values(["observed_at", "id"]).reset_index(drop=True)

    # Unit I: EDA report
    eda_summary = run_eda_report(paired_df, artifact_dir)

    # Point-in-time train/val vs held-out final test split (latest ~22% of unique dates)
    labeled_df = paired_df[paired_df["true_grade"].isin(CLASS_ORDER)].copy().reset_index(drop=True)
    unique_dates = np.sort(labeled_df["observed_at"].dt.normalize().unique())
    split_pos = max(1, int(len(unique_dates) * 0.78))
    test_cutoff = pd.Timestamp(unique_dates[min(split_pos, len(unique_dates) - 1)])
    if test_cutoff.tzinfo is None:
        test_cutoff = test_cutoff.tz_localize("UTC")

    train_val_df = labeled_df[
        (labeled_df["observed_at"] < test_cutoff) & (labeled_df["label_available_at"] <= test_cutoff)
    ].copy().reset_index(drop=True)
    test_df = labeled_df[labeled_df["observed_at"] >= test_cutoff].copy().reset_index(drop=True)

    if len(train_val_df) < 20 or len(test_df) < 5:
        raise ValueError(f"Insufficient labeled data for temporal split (train_val={len(train_val_df)}, test={len(test_df)})")

    X_tv = train_val_df[ALL_INPUT_FEATURES]
    y_tv = train_val_df["true_grade"].to_numpy()
    X_test = test_df[ALL_INPUT_FEATURES]
    y_test = test_df["true_grade"].to_numpy()

    cls_folds = _expanding_date_folds(train_val_df, avail_col="label_available_at", n_splits=3)

    # Unit II & III: Classification candidates + baselines
    # 1. Majority-class baseline
    maj_clf = DummyClassifier(strategy="most_frequent")
    maj_cv_f1 = _mean_cv_macro_f1(lambda: DummyClassifier(strategy="most_frequent"), X_tv, y_tv, cls_folds)
    maj_clf.fit(X_tv, y_tv)
    maj_test_metrics = compute_classification_metrics(y_test, maj_clf.predict(X_test), maj_clf.predict_proba(X_test))
    maj_test_metrics["val_macro_f1"] = round(maj_cv_f1, 4)

    # 2. Documented Rule baseline
    rule_val_preds = np.array([compute_rule_grade(r) for r in train_val_df.to_dict(orient="records")])
    rule_cv_f1 = float(
        np.mean([
            f1_score(y_tv[va], rule_val_preds[va], labels=CLASS_ORDER, average="macro", zero_division=0)
            for _, va in cls_folds
        ])
    )
    rule_test_preds = np.array([compute_rule_grade(r) for r in test_df.to_dict(orient="records")])
    rule_test_metrics = compute_classification_metrics(y_test, rule_test_preds, y_proba=None)
    rule_test_metrics["val_macro_f1"] = round(rule_cv_f1, 4)

    # 3. Class-weighted Logistic Regression (tuned on expanding date folds)
    lr_pipe = Pipeline(
        steps=[
            ("preprocessor", make_preprocessor()),
            ("classifier", LogisticRegression(class_weight="balanced", max_iter=1500, random_state=42)),
        ]
    )
    lr_search = GridSearchCV(
        lr_pipe,
        param_grid={"classifier__C": [0.25, 1.0, 4.0, 10.0]},
        cv=cls_folds,
        scoring="f1_macro",
        n_jobs=1,
    )
    lr_search.fit(X_tv, y_tv)
    lr_best = lr_search.best_estimator_
    lr_test_metrics = compute_classification_metrics(y_test, lr_best.predict(X_test), lr_best.predict_proba(X_test))
    lr_test_metrics["val_macro_f1"] = round(float(lr_search.best_score_), 4)
    lr_test_metrics["best_params"] = lr_search.best_params_

    # 4. Class-weighted Decision Tree (tuned on expanding date folds)
    dt_pipe = Pipeline(
        steps=[
            ("preprocessor", make_preprocessor()),
            ("classifier", DecisionTreeClassifier(class_weight="balanced", random_state=42)),
        ]
    )
    dt_search = GridSearchCV(
        dt_pipe,
        param_grid={
            "classifier__max_depth": [3, 4, 6, 8],
            "classifier__min_samples_leaf": [2, 4, 8],
        },
        cv=cls_folds,
        scoring="f1_macro",
        n_jobs=1,
    )
    dt_search.fit(X_tv, y_tv)
    dt_best = dt_search.best_estimator_
    dt_test_metrics = compute_classification_metrics(y_test, dt_best.predict(X_test), dt_best.predict_proba(X_test))
    dt_test_metrics["val_macro_f1"] = round(float(dt_search.best_score_), 4)
    dt_test_metrics["best_params"] = dt_search.best_params_

    # 5. BaggingClassifier with class-weighted Decision Trees (tuned via RandomizedSearchCV)
    bag_pipe = Pipeline(
        steps=[
            ("preprocessor", make_preprocessor()),
            (
                "classifier",
                BaggingClassifier(
                    estimator=DecisionTreeClassifier(class_weight="balanced", max_depth=6, random_state=42),
                    random_state=42,
                    n_jobs=1,
                ),
            ),
        ]
    )
    bag_search = RandomizedSearchCV(
        bag_pipe,
        param_distributions={
            "classifier__n_estimators": [15, 25, 40],
            "classifier__max_samples": [0.7, 0.85, 1.0],
            "classifier__estimator__max_depth": [4, 6, 8],
            "classifier__estimator__min_samples_leaf": [2, 4],
        },
        n_iter=6,
        cv=cls_folds,
        scoring="f1_macro",
        random_state=42,
        n_jobs=1,
    )
    bag_search.fit(X_tv, y_tv)
    bag_best = bag_search.best_estimator_
    bag_test_metrics = compute_classification_metrics(y_test, bag_best.predict(X_test), bag_best.predict_proba(X_test))
    bag_test_metrics["val_macro_f1"] = round(float(bag_search.best_score_), 4)
    bag_test_metrics["best_params"] = bag_search.best_params_

    # Select best ML classifier on validation Macro F1 (tie-break High recall on validation or lower complexity)
    ml_candidates = [
        ("LogisticRegression", lr_best, lr_test_metrics),
        ("DecisionTree", dt_best, dt_test_metrics),
        ("BaggingClassifier", bag_best, bag_test_metrics),
    ]
    selected_cls_name, selected_cls_pipe, selected_cls_metrics = max(
        ml_candidates, key=lambda item: (item[2]["val_macro_f1"], item[2]["high_recall"])
    )

    # Agreement with rule baseline on test set
    selected_test_preds = selected_cls_pipe.predict(X_test)
    rule_agreement = round(float(np.mean(selected_test_preds == rule_test_preds)), 4)

    # Unit III: Held-out permutation feature importance at original input feature level
    perm = permutation_importance(
        selected_cls_pipe,
        X_test,
        y_test,
        scoring="f1_macro",
        n_repeats=10,
        random_state=42,
        n_jobs=1,
    )
    perm_importance = sorted(
        [
            {
                "feature": feat,
                "label": FEATURE_DISPLAY_NAMES.get(feat, feat),
                "importance_mean": round(float(perm.importances_mean[i]), 4),
                "importance_std": round(float(perm.importances_std[i]), 4),
            }
            for i, feat in enumerate(ALL_INPUT_FEATURES)
        ],
        key=lambda x: x["importance_mean"],
        reverse=True,
    )

    # Unit VI: Learning curve over increasing historical windows & validation curve on max_depth
    learning_curve_points = []
    for frac in [0.35, 0.55, 0.75, 1.0]:
        sub_n = max(15, int(len(train_val_df) * frac))
        sub_df = train_val_df.iloc[:sub_n]
        clone_pipe = Pipeline(
            steps=[
                ("preprocessor", make_preprocessor()),
                ("classifier", sklearn.base.clone(selected_cls_pipe.named_steps["classifier"])),
            ]
        )
        clone_pipe.fit(sub_df[ALL_INPUT_FEATURES], sub_df["true_grade"].to_numpy())
        tr_f1 = float(
            f1_score(
                sub_df["true_grade"].to_numpy(),
                clone_pipe.predict(sub_df[ALL_INPUT_FEATURES]),
                labels=CLASS_ORDER,
                average="macro",
                zero_division=0,
            )
        )
        te_f1 = float(
            f1_score(
                y_test,
                clone_pipe.predict(X_test),
                labels=CLASS_ORDER,
                average="macro",
                zero_division=0,
            )
        )
        learning_curve_points.append(
            {
                "train_fraction": frac,
                "train_rows": int(sub_n),
                "train_macro_f1": round(tr_f1, 4),
                "test_macro_f1": round(te_f1, 4),
            }
        )

    validation_curve_points = []
    for depth in [2, 3, 4, 6, 8, 10]:
        vc_pipe = Pipeline(
            steps=[
                ("preprocessor", make_preprocessor()),
                ("classifier", DecisionTreeClassifier(class_weight="balanced", max_depth=depth, random_state=42)),
            ]
        )
        val_f1 = _mean_cv_macro_f1(
            lambda d=depth: Pipeline(
                steps=[
                    ("preprocessor", make_preprocessor()),
                    ("classifier", DecisionTreeClassifier(class_weight="balanced", max_depth=d, random_state=42)),
                ]
            ),
            X_tv,
            y_tv,
            cls_folds,
        )
        vc_pipe.fit(X_tv, y_tv)
        tr_f1 = float(f1_score(y_tv, vc_pipe.predict(X_tv), labels=CLASS_ORDER, average="macro", zero_division=0))
        validation_curve_points.append(
            {
                "param_name": "max_depth",
                "param_value": depth,
                "train_macro_f1": round(tr_f1, 4),
                "val_macro_f1": round(val_f1, 4),
            }
        )

    # Unit IV: Regression on eligible 30-day repeat pairs
    reg_df = paired_df[paired_df["target_longitudinal_mm"].notna()].copy().reset_index(drop=True)
    reg_tv = reg_df[
        (reg_df["observed_at"] < test_cutoff) & (reg_df["target_available_at"] <= test_cutoff)
    ].copy().reset_index(drop=True)
    reg_test = reg_df[reg_df["observed_at"] >= test_cutoff].copy().reset_index(drop=True)

    eligible_pair_count = int(len(reg_df))
    reg_results: dict[str, Any] = {
        "eligible_pair_count": eligible_pair_count,
        "train_pair_count": int(len(reg_tv)),
        "test_pair_count": int(len(reg_test)),
        "horizon_days": horizon_days,
        "window_days": [horizon_days - 7, horizon_days + 7],
    }

    selected_reg_name = "LastMeasurementBaseline"
    selected_reg_pipe: Any = None

    if len(reg_tv) >= 15 and len(reg_test) >= 5:
        Xr_tv = reg_tv[ALL_INPUT_FEATURES]
        yr_tv = reg_tv["target_longitudinal_mm"].to_numpy(dtype=float)
        Xr_test = reg_test[ALL_INPUT_FEATURES]
        yr_test = reg_test["target_longitudinal_mm"].to_numpy(dtype=float)
        obs_test = reg_test["longitudinal_level_abs_max_mm"].to_numpy(dtype=float)

        reg_folds = _expanding_date_folds(reg_tv, avail_col="target_available_at", n_splits=3)

        # Baseline: Last measurement
        last_val_preds = np.array([
            float(np.mean(np.abs(yr_tv[va] - reg_tv.iloc[va]["longitudinal_level_abs_max_mm"].to_numpy(dtype=float))))
            for _, va in reg_folds
        ])
        last_test_metrics = compute_regression_metrics(yr_test, obs_test, obs_test)
        last_test_metrics["val_mae_mm"] = round(float(np.mean(last_val_preds)), 4)

        # Ridge Regression
        ridge_pipe = Pipeline(
            steps=[
                ("preprocessor", make_preprocessor()),
                ("regressor", Ridge(random_state=42)),
            ]
        )
        ridge_search = GridSearchCV(
            ridge_pipe,
            param_grid={"regressor__alpha": [0.5, 2.0, 10.0, 25.0]},
            cv=reg_folds,
            scoring="neg_mean_absolute_error",
            n_jobs=1,
        )
        ridge_search.fit(Xr_tv, yr_tv)
        ridge_best = ridge_search.best_estimator_
        ridge_test_preds = ridge_best.predict(Xr_test)
        ridge_test_metrics = compute_regression_metrics(yr_test, ridge_test_preds, obs_test)
        ridge_test_metrics["val_mae_mm"] = round(float(-ridge_search.best_score_), 4)
        ridge_test_metrics["best_params"] = ridge_search.best_params_

        # Random Forest Regressor
        rf_pipe = Pipeline(
            steps=[
                ("preprocessor", make_preprocessor()),
                ("regressor", RandomForestRegressor(random_state=42, n_jobs=1)),
            ]
        )
        rf_search = RandomizedSearchCV(
            rf_pipe,
            param_distributions={
                "regressor__n_estimators": [40, 80, 120],
                "regressor__max_depth": [4, 6, 10, None],
                "regressor__min_samples_leaf": [2, 4, 6],
            },
            n_iter=6,
            cv=reg_folds,
            scoring="neg_mean_absolute_error",
            random_state=42,
            n_jobs=1,
        )
        rf_search.fit(Xr_tv, yr_tv)
        rf_best = rf_search.best_estimator_
        rf_test_preds = rf_best.predict(Xr_test)
        rf_test_metrics = compute_regression_metrics(yr_test, rf_test_preds, obs_test)
        rf_test_metrics["val_mae_mm"] = round(float(-rf_search.best_score_), 4)
        rf_test_metrics["best_params"] = rf_search.best_params_

        # Keep simpler baseline if it performs better on validation MAE
        reg_candidates = [
            ("LastMeasurementBaseline", None, last_test_metrics),
            ("RidgeRegression", ridge_best, ridge_test_metrics),
            ("RandomForestRegressor", rf_best, rf_test_metrics),
        ]
        selected_reg_name, selected_reg_pipe, selected_reg_metrics = min(
            reg_candidates, key=lambda item: item[2]["val_mae_mm"]
        )
        reg_results.update(
            {
                "selected_model": selected_reg_name,
                "selected_metrics": selected_reg_metrics,
                "models": {
                    "LastMeasurementBaseline": last_test_metrics,
                    "RidgeRegression": ridge_test_metrics,
                    "RandomForestRegressor": rf_test_metrics,
                },
            }
        )
        test_forecast_preds = (
            selected_reg_pipe.predict(X_test)
            if selected_reg_pipe is not None
            else test_df["longitudinal_level_abs_max_mm"].to_numpy(dtype=float)
        )
    else:
        reg_results["selected_model"] = "unavailable"
        reg_results["reason"] = "Insufficient eligible 30-day repeat pairs"
        test_forecast_preds = test_df["longitudinal_level_abs_max_mm"].to_numpy(dtype=float)

    # Unit V: Corridor time-series backtest
    panel_df = build_corridor_monthly_panel(df, total_panel_segments=total_panel_segments)
    corridor_ts = backtest_and_forecast_corridor(panel_df)

    # Unit VI: Queue replay on held-out test split
    queue_replay = compute_queue_replay(test_df, list(selected_test_preds), test_forecast_preds, capacity_k=6)

    # Save reproducible SHAP background sample from training data
    bg_size = min(60, len(X_tv))
    shap_background = X_tv.sample(n=bg_size, random_state=42).reset_index(drop=True)

    # Persist artifacts
    joblib.dump(selected_cls_pipe, artifact_dir / "classifier_pipeline.joblib")
    joblib.dump(selected_reg_pipe, artifact_dir / "regressor_pipeline.joblib")
    joblib.dump(shap_background, artifact_dir / "shap_background.joblib")

    manifest = {
        "version_tag": version_tag,
        "schema_version": "1.0.0",
        "classifier_name": selected_cls_name,
        "regressor_name": selected_reg_name,
        "timeseries_name": corridor_ts.get("backtest_metrics", {}).get("selected_model", "insufficient_history"),
        "feature_list": ALL_INPUT_FEATURES,
        "class_order": CLASS_ORDER,
        "horizon_days": horizon_days,
        "training_period_start": train_val_df["observed_at"].min().isoformat(),
        "training_period_end": train_val_df["observed_at"].max().isoformat(),
        "test_period_start": test_df["observed_at"].min().isoformat(),
        "test_period_end": test_df["observed_at"].max().isoformat(),
        "provenance": {
            "data_source": provenance_source,
            "label_source": "Documented rule-seeded and inspector-verified severity labels",
            "rule_agreement_on_test": rule_agreement,
            "snapshot_row_count": int(len(df)),
            "labeled_row_count": int(len(labeled_df)),
            "train_rows": int(len(train_val_df)),
            "test_rows": int(len(test_df)),
        },
        "library_versions": {
            "python": platform.python_version(),
            "scikit_learn": sklearn.__version__,
            "pandas": pd.__version__,
            "numpy": np.__version__,
            "statsmodels": statsmodels.__version__,
            "shap": shap.__version__,
        },
    }

    evaluation_metrics = {
        "version_tag": version_tag,
        "eda_summary": eda_summary,
        "classification": {
            "selected_model": selected_cls_name,
            "rule_agreement_on_test": rule_agreement,
            "test_support_total": int(len(test_df)),
            "models": {
                "MajorityBaseline": maj_test_metrics,
                "RuleBaseline": rule_test_metrics,
                "LogisticRegression": lr_test_metrics,
                "DecisionTree": dt_test_metrics,
                "BaggingClassifier": bag_test_metrics,
            },
            "selected_metrics": selected_cls_metrics,
            "permutation_importance": perm_importance,
            "learning_curve": learning_curve_points,
            "validation_curve": validation_curve_points,
        },
        "regression": reg_results,
        "corridor_timeseries": corridor_ts,
        "queue_replay": queue_replay,
    }

    (artifact_dir / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    (artifact_dir / "evaluation_metrics.json").write_text(json.dumps(evaluation_metrics, indent=2), encoding="utf-8")

    return {
        "artifact_dir": str(artifact_dir),
        "manifest": manifest,
        "evaluation_metrics": evaluation_metrics,
    }

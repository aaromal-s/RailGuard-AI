from __future__ import annotations

from pathlib import Path
from typing import Any

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
import seaborn as sns

from ml.features.builder import CLASS_ORDER, NUMERIC_FEATURES


def run_eda_report(df: pd.DataFrame, output_dir: Path) -> dict[str, Any]:
    """
    Syllabus Unit I: Compute and plot class distribution, missingness, outliers,
    repeat-visit intervals, and feature correlations.
    """
    output_dir.mkdir(parents=True, exist_ok=True)
    sns.set_theme(style="whitegrid", context="notebook")

    # 1. Class distribution
    grade_counts = {
        cls: int((df["true_grade"] == cls).sum()) if "true_grade" in df.columns else 0
        for cls in CLASS_ORDER
    }
    fig, ax = plt.subplots(figsize=(6, 3.8))
    sns.barplot(
        x=list(grade_counts.keys()),
        y=list(grade_counts.values()),
        hue=list(grade_counts.keys()),
        legend=False,
        ax=ax,
        palette="muted",
    )
    ax.set_title("Inspection Severity Grade Distribution")
    ax.set_xlabel("Severity Grade")
    ax.set_ylabel("Inspection Count")
    fig.tight_layout()
    fig.savefig(output_dir / "eda_class_distribution.png", dpi=130)
    plt.close(fig)

    # 2. Missingness
    cols_to_check = [c for c in NUMERIC_FEATURES + ["measurement_basis", "track_type"] if c in df.columns]
    missing_rates = {c: round(float(df[c].isna().mean()), 4) for c in cols_to_check}
    fig, ax = plt.subplots(figsize=(7.5, 4.2))
    s_miss = pd.Series(missing_rates).sort_values(ascending=True)
    s_miss.plot(kind="barh", ax=ax, color="#3b82f6")
    ax.set_title("Feature Missingness Rate")
    ax.set_xlabel("Fraction Missing")
    fig.tight_layout()
    fig.savefig(output_dir / "eda_missingness.png", dpi=130)
    plt.close(fig)

    # 3. Outliers (IQR-based summary on key geometry measurements)
    geom_cols = [
        "longitudinal_level_abs_max_mm",
        "gauge_deviation_mm",
        "alignment_deviation_mm",
        "cross_level_mm",
        "twist_mm",
    ]
    outlier_summary: dict[str, dict[str, Any]] = {}
    for col in geom_cols:
        if col not in df.columns:
            continue
        series = df[col].dropna().astype(float)
        if series.empty:
            continue
        q1, q3 = float(series.quantile(0.25)), float(series.quantile(0.75))
        iqr = q3 - q1
        lower, upper = q1 - 1.5 * iqr, q3 + 1.5 * iqr
        iqr_outliers = int(((series < lower) | (series > upper)).sum())
        outlier_summary[col] = {
            "count": int(len(series)),
            "mean": round(float(series.mean()), 3),
            "std": round(float(series.std(ddof=0)), 3),
            "min": round(float(series.min()), 3),
            "max": round(float(series.max()), 3),
            "iqr_outlier_count": iqr_outliers,
        }

    # 4. Repeat-visit intervals
    gap_series = df["observation_gap_days"].dropna().astype(float) if "observation_gap_days" in df.columns else pd.Series(dtype=float)
    repeat_intervals_summary = {
        "count": int(len(gap_series)),
        "median_days": round(float(gap_series.median()), 2) if not gap_series.empty else None,
        "min_days": round(float(gap_series.min()), 2) if not gap_series.empty else None,
        "max_days": round(float(gap_series.max()), 2) if not gap_series.empty else None,
    }
    if not gap_series.empty:
        fig, ax = plt.subplots(figsize=(6, 3.8))
        sns.histplot(gap_series, bins=20, ax=ax, color="#2563eb")
        ax.set_title("Repeat-Visit Inspection Intervals (Days)")
        ax.set_xlabel("Days Since Previous Comparable Visit")
        ax.set_ylabel("Count")
        fig.tight_layout()
        fig.savefig(output_dir / "eda_repeat_intervals.png", dpi=130)
        plt.close(fig)

    # 5. Feature correlations
    corr_cols = [c for c in NUMERIC_FEATURES if c in df.columns and df[c].notna().sum() > 2]
    corr_matrix = df[corr_cols].corr(numeric_only=True).round(3).fillna(0.0)
    fig, ax = plt.subplots(figsize=(8.5, 6.8))
    sns.heatmap(corr_matrix, cmap="RdBu_r", center=0, annot=False, ax=ax)
    ax.set_title("Numeric Feature Correlation Matrix")
    fig.tight_layout()
    fig.savefig(output_dir / "eda_feature_correlations.png", dpi=130)
    plt.close(fig)

    return {
        "total_rows": int(len(df)),
        "class_distribution": grade_counts,
        "missingness_rates": missing_rates,
        "geometry_summary_and_outliers": outlier_summary,
        "repeat_visit_intervals": repeat_intervals_summary,
        "top_longitudinal_correlations": corr_matrix["longitudinal_level_abs_max_mm"].to_dict()
        if "longitudinal_level_abs_max_mm" in corr_matrix
        else {},
    }

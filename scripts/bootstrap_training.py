from __future__ import annotations

import json
import pandas as pd

from backend.app.core.config import get_settings
from ml.training.train import train_and_evaluate


def run_sample_training(version_tag: str = "demo-v1.0.0") -> dict:
    settings = get_settings()
    sample_dir = settings.sample_data_path
    segments = json.loads((sample_dir / "segments.json").read_text(encoding="utf-8"))
    seg_df = pd.DataFrame(segments)
    seg_df["segment_id"] = range(1, len(seg_df) + 1)

    insp_df = pd.read_csv(sample_dir / "inspections_seed.csv")
    insp_df = insp_df.merge(
        seg_df[["segment_code", "segment_id", "track_type", "traffic_exposure_value"]],
        on="segment_code",
        how="left",
    )
    insp_df["id"] = range(1, len(insp_df) + 1)
    insp_df["observed_at"] = insp_df["inspected_at"]
    insp_df["quality_status"] = "valid"
    insp_df["true_grade"] = insp_df["source_label"]
    insp_df["label_available_at"] = insp_df["available_at"]

    me_df = pd.read_csv(sample_dir / "maintenance_events_seed.csv")
    if not me_df.empty:
        me_df = me_df.merge(seg_df[["segment_code", "segment_id"]], on="segment_code", how="left")

    cov_df = pd.read_csv(sample_dir / "maintenance_coverage_seed.csv")
    if not cov_df.empty:
        cov_df = cov_df.merge(seg_df[["segment_code", "segment_id"]], on="segment_code", how="left")

    return train_and_evaluate(
        inspections_df=insp_df,
        maintenance_events_df=me_df,
        coverage_df=cov_df,
        total_panel_segments=len(seg_df),
        artifacts_root=settings.artifacts_path,
        version_tag=version_tag,
        provenance_source="synthetic_academic_demo",
        horizon_days=30,
    )


if __name__ == "__main__":
    out = run_sample_training()
    print("Trained bundle:", out["artifact_dir"])
    print("Selected classifier:", out["manifest"]["classifier_name"])
    print("Selected regressor:", out["manifest"]["regressor_name"])
    print("Selected timeseries:", out["manifest"]["timeseries_name"])
    print("Classification test macro F1:", out["evaluation_metrics"]["classification"]["selected_metrics"]["macro_f1"])
    print("Classification test High recall:", out["evaluation_metrics"]["classification"]["selected_metrics"]["high_recall"])
    print("Regression test MAE (mm):", out["evaluation_metrics"]["regression"].get("selected_metrics", {}).get("mae_mm"))

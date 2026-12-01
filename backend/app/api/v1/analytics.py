from __future__ import annotations

from pathlib import Path
from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.app.api.deps import get_current_user
from backend.app.db.models import ModelVersion, User
from backend.app.db.session import get_db

router = APIRouter(tags=["analytics"])


@router.get("/models/active/metrics")
def get_active_model_metrics(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    mv = db.scalar(select(ModelVersion).where(ModelVersion.status == "active"))
    if mv is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No active model version found")

    return {
        "version_tag": mv.version_tag,
        "status": mv.status,
        "classifier_name": mv.classifier_name,
        "regressor_name": mv.regressor_name,
        "timeseries_name": mv.timeseries_name,
        "schema_version": mv.schema_version,
        "feature_list": mv.feature_list_json,
        "class_order": mv.class_order_json,
        "training_period_start": mv.training_period_start,
        "training_period_end": mv.training_period_end,
        "test_period_start": mv.test_period_start,
        "test_period_end": mv.test_period_end,
        "provenance": mv.provenance_json,
        "metrics": mv.metrics_json,
        "activated_at": mv.activated_at,
    }


@router.get("/models/active/eda/{plot_name}")
def get_active_eda_plot(
    plot_name: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    allowed = {
        "eda_class_distribution.png",
        "eda_missingness.png",
        "eda_repeat_intervals.png",
        "eda_feature_correlations.png",
    }
    if plot_name not in allowed:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Plot not found")
    mv = db.scalar(select(ModelVersion).where(ModelVersion.status == "active"))
    if mv is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No active model version")
    plot_path = Path(mv.artifact_dir) / plot_name
    if not plot_path.exists():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="EDA plot file missing")
    return Response(content=plot_path.read_bytes(), media_type="image/png")

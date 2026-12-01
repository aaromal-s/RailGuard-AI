from __future__ import annotations

from typing import Any
from backend.app.core.config import load_priority_policy


SEVERITY_ORDER = {"High": 4, "Moderate": 3, "Low": 2, "Normal": 1}


def compute_priority_ranking(
    *,
    effective_grade: str,
    forecast_status: str | None,
    forecasted_change_mm: float | None,
    traffic_exposure_value: float | None,
    traffic_exposure_unit: str | None,
    segment_code: str,
    verification_status: str,
) -> tuple[tuple[int, int, float, float, str], float, str]:
    """
    Transparent priority sorting key & human-readable reason.
    Sort order (when descending=False via negative numerical components):
      1. Effective severity grade: High (4) > Moderate (3) > Low (2) > Normal (1)
      2. Fresh forecast availability (1 if fresh & numeric, else 0 - unavailable last)
      3. Forecasted worsening (mm) descending
      4. Comparable traffic exposure descending (unavailable last)
      5. Stable segment_code ascending
    """
    policy = load_priority_policy()
    sev_map = policy.get("severity_order", SEVERITY_ORDER)
    sev_weight = int(sev_map.get(effective_grade, 1))

    has_fresh_forecast = (
        forecast_status == "fresh" and forecasted_change_mm is not None
    )
    forecast_avail_flag = 1 if has_fresh_forecast else 0
    worsening_val = float(forecasted_change_mm) if has_fresh_forecast else -1e9

    has_exposure = traffic_exposure_value is not None
    exposure_val = float(traffic_exposure_value) if has_exposure else -1e9

    sort_key = (
        -sev_weight,
        -forecast_avail_flag,
        -worsening_val if has_fresh_forecast else 0.0,
        -exposure_val if has_exposure else 1e9,
        segment_code,
    )

    # Scalar score for persisted storage / coarse display
    scalar_score = round(
        sev_weight * 10000.0
        + (max(-50.0, min(50.0, float(forecasted_change_mm))) * 100.0 if has_fresh_forecast else -999.0)
        + (float(traffic_exposure_value) if has_exposure else 0.0),
        3,
    )

    ver_label = "verified" if verification_status == "verified" else "predicted (awaiting review)"
    if has_fresh_forecast:
        sign = "+" if float(forecasted_change_mm) >= 0 else ""
        fc_phrase = f"fresh 30d forecast change {sign}{float(forecasted_change_mm):.2f} mm"
    else:
        fc_phrase = f"30d forecast {forecast_status or 'unavailable'}"

    exp_phrase = (
        f"traffic exposure {float(traffic_exposure_value):.1f} {traffic_exposure_unit or 'MGT/yr'}"
        if has_exposure
        else "traffic exposure unavailable"
    )
    reason = f"Grade {effective_grade} ({ver_label}); {fc_phrase}; {exp_phrase}; segment {segment_code}."
    return sort_key, scalar_score, reason

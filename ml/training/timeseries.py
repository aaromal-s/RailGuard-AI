from __future__ import annotations

import warnings
from typing import Any

import numpy as np
import pandas as pd
from sklearn.metrics import mean_absolute_error, root_mean_squared_error
from statsmodels.tsa.arima.model import ARIMA
from statsmodels.tsa.statespace.sarimax import SARIMAX


def build_corridor_monthly_panel(
    inspections_df: pd.DataFrame,
    total_panel_segments: int,
    required_basis: str = "EN_13848_D1_25M_CHORD",
    segment_length_m: float = 100.0,
) -> pd.DataFrame:
    """
    Syllabus Unit V: Summarize at most one comparable reading per segment per month
    so frequently inspected segments do not skew the corridor median.
    """
    if inspections_df.empty or total_panel_segments <= 0:
        return pd.DataFrame(columns=["period", "period_start", "median_mm", "observed_segments", "coverage_ratio"])

    df = inspections_df.copy()
    df["observed_at"] = pd.to_datetime(df["observed_at"], utc=True)
    df = df[
        (df["measurement_basis"] == required_basis)
        & (np.isclose(df["segment_length_m"].astype(float), segment_length_m))
        & (df["quality_status"] != "rejected")
    ].copy()

    if df.empty:
        return pd.DataFrame(columns=["period", "period_start", "median_mm", "observed_segments", "coverage_ratio"])

    df["period"] = df["observed_at"].dt.tz_convert(None).dt.to_period("M")
    # At most one reading per segment per period (latest observed in that month)
    dedup = (
        df.sort_values("observed_at")
        .groupby(["period", "segment_id"], as_index=False)
        .tail(1)
    )

    agg = (
        dedup.groupby("period", as_index=False)
        .agg(
            median_mm=("longitudinal_level_abs_max_mm", "median"),
            p90_mm=("longitudinal_level_abs_max_mm", lambda s: float(np.percentile(s, 90))),
            observed_segments=("segment_id", "nunique"),
        )
        .sort_values("period")
        .reset_index(drop=True)
    )
    agg["coverage_ratio"] = (agg["observed_segments"] / float(total_panel_segments)).round(4)
    agg["period_str"] = agg["period"].astype(str)
    agg["period_start"] = agg["period"].dt.to_timestamp(how="start").dt.strftime("%Y-%m-%dT00:00:00Z")
    return agg


def _trailing_ma_forecast(train_values: np.ndarray, window: int = 3) -> float:
    w = min(window, len(train_values))
    return float(np.mean(train_values[-w:]))


def _fit_arima_forecast(train_values: np.ndarray, steps: int = 1) -> tuple[np.ndarray, np.ndarray, np.ndarray, tuple[int, int, int]]:
    candidate_orders = [(1, 1, 0), (1, 1, 1), (0, 1, 1), (1, 0, 0)]
    best_aic = float("inf")
    best_res = None
    best_order = (1, 1, 0)

    for order in candidate_orders:
        try:
            with warnings.catch_warnings():
                warnings.simplefilter("ignore")
                model = ARIMA(train_values, order=order)
                res = model.fit()
            if np.isfinite(res.aic) and res.aic < best_aic:
                best_aic = float(res.aic)
                best_res = res
                best_order = order
        except Exception:
            continue

    if best_res is None:
        # Fallback simple random walk
        mean_val = np.repeat(float(train_values[-1]), steps)
        std_val = float(np.std(np.diff(train_values))) if len(train_values) > 2 else 0.5
        margin = 1.96 * std_val * np.sqrt(np.arange(1, steps + 1))
        return mean_val, mean_val - margin, mean_val + margin, (0, 1, 0)

    fc = best_res.get_forecast(steps=steps)
    mean_arr = np.asarray(fc.predicted_mean, dtype=float)
    ci = np.asarray(fc.conf_int(alpha=0.05), dtype=float)
    return mean_arr, ci[:, 0], ci[:, 1], best_order


def backtest_and_forecast_corridor(
    panel_df: pd.DataFrame,
    min_coverage: float = 0.60,
    min_consecutive_periods: int = 12,
    forecast_steps: int = 3,
) -> dict[str, Any]:
    """
    Syllabus Unit V: Rolling-origin backtest comparing trailing moving-average baseline
    vs ARIMA in statsmodels. Evaluates SARIMA only when >= 24 consecutive covered months exist.
    """
    if panel_df.empty:
        return {
            "status": "insufficient_history",
            "status_reason": "No comparable corridor observations available.",
            "observed_periods": 0,
            "coverage_ratio": 0.0,
            "observed_series": [],
            "forecast_series": [],
            "backtest_metrics": {},
        }

    # Check trailing consecutive covered periods
    eligible = panel_df[panel_df["coverage_ratio"] >= min_coverage].copy()
    overall_cov = round(float(panel_df["coverage_ratio"].mean()), 4)
    observed_series = [
        {
            "period": row.period_str,
            "period_start": row.period_start,
            "median_mm": round(float(row.median_mm), 3),
            "p90_mm": round(float(row.p90_mm), 3),
            "observed_segments": int(row.observed_segments),
            "coverage_ratio": float(row.coverage_ratio),
        }
        for row in panel_df.itertuples(index=False)
    ]

    if len(eligible) < min_consecutive_periods:
        return {
            "status": "insufficient_history",
            "status_reason": (
                f"Only {len(eligible)} periods meet >= {int(min_coverage * 100)}% panel coverage "
                f"(minimum {min_consecutive_periods} consecutive periods required for reliable ARIMA forecast)."
            ),
            "observed_periods": int(len(panel_df)),
            "coverage_ratio": overall_cov,
            "observed_series": observed_series,
            "forecast_series": [],
            "backtest_metrics": {
                "eligible_periods": int(len(eligible)),
                "required_periods": min_consecutive_periods,
            },
        }

    # Check contiguous monthly sequence on eligible periods
    periods = pd.PeriodIndex(eligible["period_str"], freq="M")
    diffs = np.diff(periods.asi8)
    if len(diffs) > 0 and not np.all(diffs == 1):
        # Take longest trailing contiguous run
        last_break = int(np.where(diffs != 1)[0][-1]) + 1
        eligible = eligible.iloc[last_break:].reset_index(drop=True)

    if len(eligible) < min_consecutive_periods:
        return {
            "status": "insufficient_history",
            "status_reason": (
                f"Longest trailing contiguous covered run is {len(eligible)} months "
                f"(minimum {min_consecutive_periods} required)."
            ),
            "observed_periods": int(len(panel_df)),
            "coverage_ratio": overall_cov,
            "observed_series": observed_series,
            "forecast_series": [],
            "backtest_metrics": {"eligible_periods": int(len(eligible)), "required_periods": min_consecutive_periods},
        }

    values = eligible["median_mm"].to_numpy(dtype=float)
    min_train = max(8, len(values) - 6)
    ma_preds: list[float] = []
    arima_preds: list[float] = []
    actuals: list[float] = []
    origins: list[str] = []

    for split_idx in range(min_train, len(values)):
        train_slice = values[:split_idx]
        actual = float(values[split_idx])
        ma_pred = _trailing_ma_forecast(train_slice, window=3)
        ar_pred, _, _, _ = _fit_arima_forecast(train_slice, steps=1)
        ma_preds.append(ma_pred)
        arima_preds.append(float(ar_pred[0]))
        actuals.append(actual)
        origins.append(str(eligible.iloc[split_idx]["period_str"]))

    ma_mae = round(float(mean_absolute_error(actuals, ma_preds)), 4)
    ma_rmse = round(float(root_mean_squared_error(actuals, ma_preds)), 4)
    ar_mae = round(float(mean_absolute_error(actuals, arima_preds)), 4)
    ar_rmse = round(float(root_mean_squared_error(actuals, arima_preds)), 4)

    selected_model = "ARIMA" if ar_mae <= ma_mae else "TrailingMovingAverage(3)"
    sarima_note = (
        "SARIMA skipped: fewer than 24 consecutive seasonal months available."
        if len(values) < 24
        else "SARIMA evaluated on >=24 seasonal months."
    )
    sarima_metrics = None
    if len(values) >= 24:
        sarima_preds = []
        for split_idx in range(min_train, len(values)):
            try:
                with warnings.catch_warnings():
                    warnings.simplefilter("ignore")
                    res = SARIMAX(values[:split_idx], order=(1, 1, 0), seasonal_order=(1, 0, 0, 12)).fit(disp=False)
                sarima_preds.append(float(res.forecast(steps=1)[0]))
            except Exception:
                sarima_preds.append(_trailing_ma_forecast(values[:split_idx], window=3))
        sarima_metrics = {
            "mae_mm": round(float(mean_absolute_error(actuals, sarima_preds)), 4),
            "rmse_mm": round(float(root_mean_squared_error(actuals, sarima_preds)), 4),
        }

    # Final forward forecast
    last_period = pd.Period(str(eligible.iloc[-1]["period_str"]), freq="M")
    fc_mean, fc_lo, fc_hi, best_order = _fit_arima_forecast(values, steps=forecast_steps)
    residual_std = float(np.std(np.array(actuals) - np.array(ma_preds))) if actuals else 0.4

    forecast_series = []
    for step_idx in range(forecast_steps):
        p = last_period + (step_idx + 1)
        if selected_model == "ARIMA":
            pt = float(fc_mean[step_idx])
            lo = float(fc_lo[step_idx])
            hi = float(fc_hi[step_idx])
        else:
            pt = _trailing_ma_forecast(np.concatenate([values, fc_mean[:step_idx]]) if step_idx > 0 else values, window=3)
            margin = 1.96 * residual_std * np.sqrt(step_idx + 1)
            lo = pt - margin
            hi = pt + margin
        forecast_series.append(
            {
                "period": str(p),
                "period_start": p.to_timestamp(how="start").strftime("%Y-%m-%dT00:00:00Z"),
                "forecast_mm": round(pt, 3),
                "ci_lower_mm": round(max(0.0, lo), 3),
                "ci_upper_mm": round(hi, 3),
                "model": selected_model,
            }
        )

    return {
        "status": "available",
        "status_reason": f"Corridor forecast generated with {selected_model} over {len(eligible)} contiguous covered months.",
        "observed_periods": int(len(panel_df)),
        "coverage_ratio": overall_cov,
        "observed_series": observed_series,
        "forecast_series": forecast_series,
        "backtest_metrics": {
            "selected_model": selected_model,
            "arima_order": list(best_order),
            "backtest_origins": origins,
            "trailing_ma_3": {"mae_mm": ma_mae, "rmse_mm": ma_rmse},
            "arima": {"mae_mm": ar_mae, "rmse_mm": ar_rmse},
            "sarima": sarima_metrics,
            "sarima_note": sarima_note,
        },
    }

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

import numpy as np
import pandas as pd

CLASS_ORDER = ["Normal", "Low", "Moderate", "High"]

NUMERIC_FEATURES = [
    "gauge_deviation_mm",
    "longitudinal_level_abs_max_mm",
    "alignment_deviation_mm",
    "cross_level_mm",
    "twist_mm",
    "twist_base_m",
    "segment_length_m",
    "traffic_exposure_value",
    "prev_longitudinal_mm",
    "recent_longitudinal_change_mm",
    "observation_gap_days",
    "days_since_last_maintenance",
]

CATEGORICAL_FEATURES = [
    "measurement_basis",
    "track_type",
]

ALL_INPUT_FEATURES = NUMERIC_FEATURES + CATEGORICAL_FEATURES

FEATURE_DISPLAY_NAMES = {
    "gauge_deviation_mm": "Gauge deviation (mm)",
    "longitudinal_level_abs_max_mm": "Longitudinal level abs max (mm)",
    "alignment_deviation_mm": "Alignment deviation (mm)",
    "cross_level_mm": "Cross level (mm)",
    "twist_mm": "Track twist (mm)",
    "twist_base_m": "Twist measurement base (m)",
    "segment_length_m": "Segment length (m)",
    "traffic_exposure_value": "Traffic exposure (MGT/yr)",
    "prev_longitudinal_mm": "Previous comparable longitudinal level (mm)",
    "recent_longitudinal_change_mm": "Recent longitudinal change (mm)",
    "observation_gap_days": "Days since previous inspection",
    "days_since_last_maintenance": "Days since last geometry repair",
    "measurement_basis": "Measurement basis",
    "track_type": "Track type",
}


def compute_rule_grade(row: dict[str, Any] | pd.Series) -> str:
    """
    Documented deterministic EN-inspired rule baseline for synthetic demo generation
    and baseline classification comparison.
    """
    long_val = abs(float(row.get("longitudinal_level_abs_max_mm") or 0.0))
    align_val = abs(float(row.get("alignment_deviation_mm") or 0.0))
    gauge_val = abs(float(row.get("gauge_deviation_mm") or 0.0))
    cross_val = abs(float(row.get("cross_level_mm") or 0.0))
    twist_val = abs(float(row.get("twist_mm") or 0.0))

    if (
        long_val > 15.0
        or align_val > 12.0
        or gauge_val > 11.0
        or cross_val > 11.0
        or twist_val > 9.5
    ):
        return "High"
    if (
        long_val > 10.0
        or align_val > 8.0
        or gauge_val > 7.0
        or cross_val > 7.0
        or twist_val > 6.0
    ):
        return "Moderate"
    if (
        long_val > 6.0
        or align_val > 5.0
        or gauge_val > 4.0
        or cross_val > 4.0
        or twist_val > 3.5
    ):
        return "Low"
    return "Normal"


def has_known_maintenance_history(
    segment_id: int,
    start_dt: datetime,
    end_dt: datetime,
    known_at: datetime,
    coverages_by_seg: dict[int, list[tuple[datetime, datetime, datetime]]],
) -> bool:
    """
    Return True iff maintenance coverage intervals known by `known_at` completely cover [start_dt, end_dt].
    Gaps are treated as unknown maintenance history.
    """
    intervals = [
        (c_from, c_to)
        for (c_from, c_to, c_known) in coverages_by_seg.get(segment_id, [])
        if c_known <= known_at and c_to >= start_dt and c_from <= end_dt
    ]
    if not intervals:
        return False
    intervals.sort(key=lambda x: x[0])
    covered_until = start_dt
    for c_from, c_to in intervals:
        if c_from > covered_until + timedelta(seconds=1):
            return False
        if c_to > covered_until:
            covered_until = c_to
        if covered_until >= end_dt - timedelta(seconds=1):
            return True
    return covered_until >= end_dt - timedelta(seconds=1)


def has_geometry_repair_between(
    segment_id: int,
    start_dt: datetime,
    end_dt: datetime,
    known_at: datetime,
    events_by_seg: dict[int, list[tuple[datetime, datetime, bool]]],
) -> bool:
    """Return True if a geometry-changing maintenance event occurred in (start_dt, end_dt] and was known by known_at."""
    for completed_at, available_at, geom_changed in events_by_seg.get(segment_id, []):
        if geom_changed and available_at <= known_at and start_dt < completed_at <= end_dt:
            return True
    return False


def build_point_in_time_features(
    inspections_df: pd.DataFrame,
    maintenance_events_df: pd.DataFrame,
    coverage_df: pd.DataFrame,
    as_of_time: datetime | None = None,
) -> pd.DataFrame:
    """
    Construct point-in-time feature rows for inspections.
    For each inspection i, only prior comparable inspections with available_at <= cutoff
    and observed_at < observed_at_i are used, where cutoff = min(as_of_time, available_at_i) if as_of_time else available_at_i.
    """
    if inspections_df.empty:
        return pd.DataFrame(columns=ALL_INPUT_FEATURES)

    df = inspections_df.copy()
    for col in ["observed_at", "available_at"]:
        df[col] = pd.to_datetime(df[col], utc=True)

    events_by_seg: dict[int, list[tuple[datetime, datetime, bool]]] = {}
    if maintenance_events_df is not None and not maintenance_events_df.empty:
        me = maintenance_events_df.copy()
        me["completed_at"] = pd.to_datetime(me["completed_at"], utc=True)
        me["available_at"] = pd.to_datetime(me["available_at"], utc=True)
        for row in me.itertuples(index=False):
            events_by_seg.setdefault(int(row.segment_id), []).append(
                (row.completed_at.to_pydatetime(), row.available_at.to_pydatetime(), bool(row.geometry_changed))
            )

    coverages_by_seg: dict[int, list[tuple[datetime, datetime, datetime]]] = {}
    if coverage_df is not None and not coverage_df.empty:
        cv = coverage_df.copy()
        cv["covered_from"] = pd.to_datetime(cv["covered_from"], utc=True)
        cv["covered_to"] = pd.to_datetime(cv["covered_to"], utc=True)
        cv["known_from"] = pd.to_datetime(cv["known_from"], utc=True)
        for row in cv.itertuples(index=False):
            coverages_by_seg.setdefault(int(row.segment_id), []).append(
                (row.covered_from.to_pydatetime(), row.covered_to.to_pydatetime(), row.known_from.to_pydatetime())
            )

    df = df.sort_values(["segment_id", "observed_at", "id"]).reset_index(drop=True)

    prev_long_list: list[float] = []
    change_list: list[float] = []
    gap_days_list: list[float] = []
    days_since_maint_list: list[float] = []

    # Group lookup for prior inspections per segment
    seg_records: dict[int, list[dict[str, Any]]] = {}
    for row in df.to_dict(orient="records"):
        seg_id = int(row["segment_id"])
        obs_dt = row["observed_at"].to_pydatetime()
        avail_dt = row["available_at"].to_pydatetime()
        cutoff_dt = avail_dt if as_of_time is None else min(avail_dt, as_of_time)

        priors = [
            p
            for p in seg_records.get(seg_id, [])
            if p["observed_at"] < obs_dt
            and p["available_at"] <= cutoff_dt
            and p["measurement_basis"] == row["measurement_basis"]
            and abs(float(p["segment_length_m"]) - float(row["segment_length_m"])) < 1e-6
        ]

        if priors:
            latest_prior = max(priors, key=lambda x: x["observed_at"])
            prev_val = float(latest_prior["longitudinal_level_abs_max_mm"])
            curr_val = float(row["longitudinal_level_abs_max_mm"])
            gap = (obs_dt - latest_prior["observed_at"]).total_seconds() / 86400.0
            prev_long_list.append(prev_val)
            change_list.append(curr_val - prev_val)
            gap_days_list.append(gap)
        else:
            prev_long_list.append(np.nan)
            change_list.append(np.nan)
            gap_days_list.append(np.nan)

        # Maintenance lookback: require coverage from max(obs - 180d, earliest) or last 90 days
        lookback_start = obs_dt - timedelta(days=90)
        known_hist = has_known_maintenance_history(
            seg_id, lookback_start, obs_dt, cutoff_dt, coverages_by_seg
        )
        if known_hist:
            eligible_repairs = [
                completed_at
                for (completed_at, ev_avail, geom_changed) in events_by_seg.get(seg_id, [])
                if geom_changed and ev_avail <= cutoff_dt and completed_at <= obs_dt
            ]
            if eligible_repairs:
                last_repair = max(eligible_repairs)
                days_since_maint_list.append((obs_dt - last_repair).total_seconds() / 86400.0)
            else:
                days_since_maint_list.append(180.0)
        else:
            days_since_maint_list.append(np.nan)

        seg_records.setdefault(seg_id, []).append(
            {
                "observed_at": obs_dt,
                "available_at": avail_dt,
                "measurement_basis": row["measurement_basis"],
                "segment_length_m": row["segment_length_m"],
                "longitudinal_level_abs_max_mm": row["longitudinal_level_abs_max_mm"],
            }
        )

    df["prev_longitudinal_mm"] = prev_long_list
    df["recent_longitudinal_change_mm"] = change_list
    df["observation_gap_days"] = gap_days_list
    df["days_since_last_maintenance"] = days_since_maint_list
    return df


def pair_horizon_targets(
    inspections_df: pd.DataFrame,
    maintenance_events_df: pd.DataFrame,
    coverage_df: pd.DataFrame,
    horizon_days: int = 30,
    window_min_days: int = 23,
    window_max_days: int = 37,
) -> pd.DataFrame:
    """
    Pair each inspection with the eligible repeat measurement closest to `horizon_days`
    within [window_min_days, window_max_days] (ties broken by earlier repeat visit).
    Requires matching segment_id, measurement_basis, segment_length_m, known maintenance
    history over [obs_t1, obs_t2], and NO geometry-changing repair between t1 and t2.
    """
    if inspections_df.empty:
        return pd.DataFrame()

    df = inspections_df.copy()
    df["observed_at"] = pd.to_datetime(df["observed_at"], utc=True)
    df["available_at"] = pd.to_datetime(df["available_at"], utc=True)

    events_by_seg: dict[int, list[tuple[datetime, datetime, bool]]] = {}
    if maintenance_events_df is not None and not maintenance_events_df.empty:
        me = maintenance_events_df.copy()
        me["completed_at"] = pd.to_datetime(me["completed_at"], utc=True)
        me["available_at"] = pd.to_datetime(me["available_at"], utc=True)
        for row in me.itertuples(index=False):
            events_by_seg.setdefault(int(row.segment_id), []).append(
                (row.completed_at.to_pydatetime(), row.available_at.to_pydatetime(), bool(row.geometry_changed))
            )

    coverages_by_seg: dict[int, list[tuple[datetime, datetime, datetime]]] = {}
    if coverage_df is not None and not coverage_df.empty:
        cv = coverage_df.copy()
        cv["covered_from"] = pd.to_datetime(cv["covered_from"], utc=True)
        cv["covered_to"] = pd.to_datetime(cv["covered_to"], utc=True)
        cv["known_from"] = pd.to_datetime(cv["known_from"], utc=True)
        for row in cv.itertuples(index=False):
            coverages_by_seg.setdefault(int(row.segment_id), []).append(
                (row.covered_from.to_pydatetime(), row.covered_to.to_pydatetime(), row.known_from.to_pydatetime())
            )

    target_vals: list[float] = []
    target_obs_dates: list[Any] = []
    target_avail_dates: list[Any] = []
    pair_gaps: list[float] = []

    by_seg = {int(k): g.sort_values("observed_at") for k, g in df.groupby("segment_id")}

    for row in df.itertuples(index=False):
        seg_id = int(row.segment_id)
        t1 = row.observed_at.to_pydatetime()
        seg_df = by_seg[seg_id]
        candidates = []
        for cand in seg_df.itertuples(index=False):
            if cand.id == row.id:
                continue
            t2 = cand.observed_at.to_pydatetime()
            delta_days = (t2 - t1).total_seconds() / 86400.0
            if (
                window_min_days <= delta_days <= window_max_days
                and cand.measurement_basis == row.measurement_basis
                and abs(float(cand.segment_length_m) - float(row.segment_length_m)) < 1e-6
            ):
                # Check known maintenance history and no geometry-changing repair between t1 and t2
                # Use max available_at of pair as known_at during target construction; fold cutoffs filter further.
                known_at = max(cand.available_at.to_pydatetime(), datetime.now(timezone.utc))
                # Specifically check coverage known by cand.available_at
                if has_known_maintenance_history(
                    seg_id, t1, t2, cand.available_at.to_pydatetime(), coverages_by_seg
                ) and not has_geometry_repair_between(
                    seg_id, t1, t2, cand.available_at.to_pydatetime(), events_by_seg
                ):
                    candidates.append((abs(delta_days - horizon_days), t2, cand, delta_days))

        if candidates:
            # Closest to horizon_days; tie-break by earlier repeat visit t2
            candidates.sort(key=lambda x: (round(x[0], 6), x[1]))
            _, _, best_cand, delta_days = candidates[0]
            target_vals.append(float(best_cand.longitudinal_level_abs_max_mm))
            target_obs_dates.append(best_cand.observed_at)
            target_avail_dates.append(best_cand.available_at)
            pair_gaps.append(delta_days)
        else:
            target_vals.append(np.nan)
            target_obs_dates.append(pd.NaT)
            target_avail_dates.append(pd.NaT)
            pair_gaps.append(np.nan)

    df["target_longitudinal_mm"] = target_vals
    df["target_observed_at"] = target_obs_dates
    df["target_available_at"] = target_avail_dates
    df["target_gap_days"] = pair_gaps
    return df

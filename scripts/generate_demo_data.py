from __future__ import annotations

import csv
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

from ml.features.builder import compute_rule_grade


def parse_reference_date(ref_str: str) -> datetime:
    dt = datetime.fromisoformat(ref_str.replace("Z", "+00:00"))
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def generate_demo_dataset(output_dir: Path, reference_date_str: str = "2026-12-01T00:00:00Z") -> dict[str, Any]:
    """
    Generate a reproducible synthetic academic railway track-geometry dataset anchored to `reference_date_str`.
    Includes:
      - 1 corridor (CORR-01), 2 tracks (UP, DOWN), 12 x 100m segments each (24 segments total)
      - 18+ monthly observation cycles (~430+ inspections) with repeat visits (25-35d) for 30-day regression & ARIMA
      - All 4 severity grades (Normal, Low, Moderate, High), missing optional fields, simulated maintenance repairs
      - Maintenance coverage intervals with explicit gaps on 2 segments
      - 4 scenario CSVs: canonical_template.csv, clean_inspections.csv, invalid_rows.csv,
        duplicate_import.csv, same_grade_different_forecast.csv
    """
    output_dir.mkdir(parents=True, exist_ok=True)
    rng = np.random.default_rng(20261201)
    ref_dt = parse_reference_date(reference_date_str)
    start_dt = ref_dt - timedelta(days=540)  # 18 months prior

    corridor = {
        "code": "CORR-01",
        "name": "Northbound Academic Freight & Passenger Corridor",
        "description": "2.4 km double-track instrumented test corridor (100 m reference segments, EN 13848 D1 25 m chord basis).",
        "default_segment_length_m": 100.0,
        "default_horizon_days": 30,
    }

    segments: list[dict[str, Any]] = []
    base_lat, base_lon = 51.5050, -0.1150
    for track_idx, track_code in enumerate(["UP", "DOWN"]):
        for seg_idx in range(12):
            start_ch = float(seg_idx * 100)
            end_ch = float((seg_idx + 1) * 100)
            seg_code = f"CORR-01-{track_code}-{int(start_ch):04d}"
            track_type = "Slab" if (seg_idx in (4, 5)) else "Ballasted"
            # Diverse traffic exposure for tie-breaking & degradation variation
            exposure = round(float(14.0 + (seg_idx % 6) * 4.2 + track_idx * 2.5), 1)
            lat1 = base_lat + seg_idx * 0.00085 + track_idx * 0.00012
            lon1 = base_lon + seg_idx * 0.00110 - track_idx * 0.00008
            lat2 = base_lat + (seg_idx + 1) * 0.00085 + track_idx * 0.00012
            lon2 = base_lon + (seg_idx + 1) * 0.00110 - track_idx * 0.00008
            segments.append(
                {
                    "corridor_code": "CORR-01",
                    "track_code": track_code,
                    "segment_code": seg_code,
                    "start_chainage_m": start_ch,
                    "end_chainage_m": end_ch,
                    "length_m": 100.0,
                    "track_type": track_type,
                    "traffic_exposure_value": exposure,
                    "traffic_exposure_unit": "MGT/year",
                    "traffic_exposure_period": "annualized_2026",
                    "geometry_geojson": {
                        "type": "LineString",
                        "coordinates": [[round(lon1, 6), round(lat1, 6)], [round(lon2, 6), round(lat2, 6)]],
                    },
                }
            )

    # Simulate physical degradation trajectories per segment across 19 monthly cycles
    inspections: list[dict[str, Any]] = []
    maintenance_events: list[dict[str, Any]] = []
    coverage_rows: list[dict[str, Any]] = []

    rec_counter = 1
    for s_idx, seg in enumerate(segments):
        seg_code = seg["segment_code"]
        exposure = seg["traffic_exposure_value"]
        is_slab = seg["track_type"] == "Slab"

        # Coverage: segments 22 and 23 have a recent unknown coverage gap
        if s_idx in (22, 23):
            coverage_rows.append(
                {
                    "segment_code": seg_code,
                    "covered_from": (start_dt - timedelta(days=120)).isoformat(),
                    "covered_to": (ref_dt - timedelta(days=75)).isoformat(),
                    "known_from": (start_dt - timedelta(days=115)).isoformat(),
                    "source_note": "CMMS historical log (gap after day -75)",
                }
            )
        else:
            coverage_rows.append(
                {
                    "segment_code": seg_code,
                    "covered_from": (start_dt - timedelta(days=120)).isoformat(),
                    "covered_to": (ref_dt + timedelta(days=30)).isoformat(),
                    "known_from": (start_dt - timedelta(days=115)).isoformat(),
                    "source_note": "Verified CMMS maintenance ledger",
                }
            )

        # Initial condition
        long_dev = float(rng.uniform(3.2, 6.2))
        # Assign distinct degradation rates so some segments stay Normal/Low and others climb to Moderate/High
        if s_idx in (2, 7, 14, 19):
            base_rate = 0.036 + (exposure / 700.0)  # faster degradation -> reaches High
        elif s_idx in (1, 6, 10, 15, 20):
            base_rate = 0.022 + (exposure / 800.0)  # reaches Moderate
        else:
            base_rate = 0.011 + (exposure / 1100.0)
        if is_slab:
            base_rate *= 0.65

        prev_obs = start_dt
        for cycle in range(19):
            # Monthly cadence ~28-32 days so 30-day repeat window (23-37d) has rich coverage
            obs_dt = start_dt + timedelta(days=cycle * 29 + int(rng.integers(-1, 2)))
            if obs_dt >= ref_dt - timedelta(hours=12):
                obs_dt = ref_dt - timedelta(days=1)

            if cycle > 0:
                elapsed = max(1.0, (obs_dt - prev_obs).total_seconds() / 86400.0)
                # Nonlinear acceleration when already degraded
                accel = 1.35 if long_dev > 10.5 else 1.0
                long_dev = max(2.2, long_dev + base_rate * elapsed * accel + float(rng.normal(0.0, 0.30)))

            prev_obs = obs_dt

            # Simulate geometry-changing repair if segment exceeded ~22.5 mm in earlier cycles (before final 2 cycles)
            if long_dev > 22.5 and cycle < 16:
                repair_dt = obs_dt + timedelta(days=5)
                maintenance_events.append(
                    {
                        "segment_code": seg_code,
                        "activity_type": "Mechanized Tamping & Ballast Profiling",
                        "geometry_changed": True,
                        "completed_at": repair_dt.isoformat(),
                        "available_at": (repair_dt + timedelta(hours=6)).isoformat(),
                        "notes": "Scheduled corrective tamping after High longitudinal-level excursion.",
                    }
                )
                long_dev = float(rng.uniform(3.8, 5.2))

            # Add an inspection that has a post-inspection repair on segment 16 (to demonstrate stale_repair!)
            if s_idx == 16 and cycle == 18:
                obs_dt = ref_dt - timedelta(days=12)
                repair_dt = ref_dt - timedelta(days=4)
                maintenance_events.append(
                    {
                        "segment_code": seg_code,
                        "activity_type": "Spot Tamping & Alignment Correction",
                        "geometry_changed": True,
                        "completed_at": repair_dt.isoformat(),
                        "available_at": (repair_dt + timedelta(hours=4)).isoformat(),
                        "notes": "Post-inspection repair; awaiting follow-up geometry run.",
                    }
                )

            # Smoothly ensure final cycle has representative High & Moderate cases without unphysical drops
            if cycle == 18:
                if s_idx == 7:
                    long_dev = max(long_dev, 17.4)
                elif s_idx == 19:
                    long_dev = max(long_dev, 16.2)
                elif s_idx == 2:
                    long_dev = max(long_dev, 13.6)
                elif s_idx == 14:
                    long_dev = max(long_dev, 11.8)
                elif s_idx == 23:
                    long_dev = max(long_dev, 16.8)

            # Derive correlated geometry channels
            align_dev = float(long_dev * 0.72 + rng.normal(0.0, 0.9))
            if rng.random() < 0.5:
                align_dev = -abs(align_dev)
            gauge_dev = float((long_dev * 0.48 + rng.normal(0.0, 0.8)) * (1 if rng.random() > 0.35 else -1))
            cross_dev = float((long_dev * 0.52 + rng.normal(0.0, 0.7)) * (1 if rng.random() > 0.5 else -1))
            twist_dev = float((long_dev * 0.45 + rng.normal(0.0, 0.6)) * (1 if rng.random() > 0.5 else -1))

            # Realistic ~8% missingness on optional secondary channels (never on required longitudinal_level_abs_max_mm)
            gauge_val = None if (cycle < 18 and rng.random() < 0.08) else round(gauge_dev, 2)
            align_val = None if (cycle < 18 and rng.random() < 0.06) else round(align_dev, 2)
            cross_val = None if (cycle < 18 and rng.random() < 0.09) else round(cross_dev, 2)
            twist_val = None if (cycle < 18 and rng.random() < 0.08) else round(twist_dev, 2)

            row_dict = {
                "longitudinal_level_abs_max_mm": round(long_dev, 2),
                "alignment_deviation_mm": align_val,
                "gauge_deviation_mm": gauge_val,
                "cross_level_mm": cross_val,
                "twist_mm": twist_val,
            }
            rule_grade = compute_rule_grade(row_dict)
            # ~4% realistic inspector field adjustment on borderline cases (kept out of features)
            true_grade = rule_grade
            if cycle < 18 and rng.random() < 0.04:
                if rule_grade == "Moderate" and long_dev > 13.5:
                    true_grade = "High"
                elif rule_grade == "Low" and long_dev > 9.0:
                    true_grade = "Moderate"

            # Leave latest cycle on High segments (s_idx 7, 19, 23) and Moderate (2) unreviewed for demo triage!
            is_verified = not (cycle == 18 and s_idx in (2, 7, 14, 19, 23))

            avail_dt = obs_dt + timedelta(hours=3)
            inspections.append(
                {
                    "source_system": "TRV-DEMO-CAR",
                    "source_record_id": f"DEMO-{rec_counter:05d}",
                    "segment_code": seg_code,
                    "inspected_at": obs_dt.isoformat(),
                    "available_at": avail_dt.isoformat(),
                    "measurement_basis": "EN_13848_D1_25M_CHORD",
                    "segment_length_m": 100.0,
                    "gauge_deviation_mm": gauge_val,
                    "longitudinal_level_abs_max_mm": round(long_dev, 2),
                    "alignment_deviation_mm": align_val,
                    "cross_level_mm": cross_val,
                    "twist_mm": twist_val,
                    "twist_base_m": 3.0 if twist_val is not None else None,
                    "quality_flag": "OK",
                    "source_label": true_grade,
                    "is_verified": is_verified,
                }
            )
            rec_counter += 1

        # Add a non-comparable manual trolley reading on s_idx == 11 in cycle 17 for basis coverage variety
        if s_idx == 11:
            trolley_dt = ref_dt - timedelta(days=15)
            inspections.append(
                {
                    "source_system": "TROLLEY-MANUAL",
                    "source_record_id": f"DEMO-{rec_counter:05d}",
                    "segment_code": seg_code,
                    "inspected_at": trolley_dt.isoformat(),
                    "available_at": (trolley_dt + timedelta(hours=2)).isoformat(),
                    "measurement_basis": "MANUAL_TROLLEY_10M",
                    "segment_length_m": 100.0,
                    "gauge_deviation_mm": 2.4,
                    "longitudinal_level_abs_max_mm": 5.8,
                    "alignment_deviation_mm": 3.1,
                    "cross_level_mm": 2.0,
                    "twist_mm": 1.9,
                    "twist_base_m": 3.0,
                    "quality_flag": "OK",
                    "source_label": "Normal",
                    "is_verified": True,
                }
            )
            rec_counter += 1

    # Save structured seed files
    (output_dir / "corridor.json").write_text(json.dumps(corridor, indent=2), encoding="utf-8")
    (output_dir / "segments.json").write_text(json.dumps(segments, indent=2), encoding="utf-8")
    pd.DataFrame(inspections).to_csv(output_dir / "inspections_seed.csv", index=False)
    pd.DataFrame(maintenance_events).to_csv(output_dir / "maintenance_events_seed.csv", index=False)
    pd.DataFrame(coverage_rows).to_csv(output_dir / "maintenance_coverage_seed.csv", index=False)

    # Canonical CSV template
    csv_cols = [
        "source_system",
        "source_record_id",
        "segment_code",
        "inspected_at",
        "measurement_basis",
        "gauge_deviation_mm",
        "longitudinal_level_abs_max_mm",
        "alignment_deviation_mm",
        "cross_level_mm",
        "twist_mm",
        "twist_base_m",
        "segment_length_m",
        "quality_flag",
        "source_label",
    ]

    def write_scenario_csv(filename: str, rows: list[dict[str, Any]]) -> None:
        with (output_dir / filename).open("w", newline="", encoding="utf-8") as f:
            writer = csv.DictWriter(f, fieldnames=csv_cols)
            writer.writeheader()
            for r in rows:
                writer.writerow({k: r.get(k, "") for k in csv_cols})

    t_now_iso = ref_dt.strftime("%Y-%m-%dT09:00:00Z")
    write_scenario_csv(
        "canonical_template.csv",
        [
            {
                "source_system": "TRV-CAR-02",
                "source_record_id": "EXAMPLE-001",
                "segment_code": "CORR-01-UP-0000",
                "inspected_at": t_now_iso,
                "measurement_basis": "EN_13848_D1_25M_CHORD",
                "gauge_deviation_mm": 2.5,
                "longitudinal_level_abs_max_mm": 6.4,
                "alignment_deviation_mm": 3.8,
                "cross_level_mm": 2.1,
                "twist_mm": 2.4,
                "twist_base_m": 3.0,
                "segment_length_m": 100.0,
                "quality_flag": "OK",
                "source_label": "",
            }
        ],
    )

    # 1. Clean CSV upload scenario
    write_scenario_csv(
        "clean_inspections.csv",
        [
            {
                "source_system": "TRV-CAR-02",
                "source_record_id": "LIVE-CLEAN-001",
                "segment_code": "CORR-01-UP-0300",
                "inspected_at": t_now_iso,
                "measurement_basis": "EN_13848_D1_25M_CHORD",
                "gauge_deviation_mm": 4.8,
                "longitudinal_level_abs_max_mm": 11.4,
                "alignment_deviation_mm": 7.2,
                "cross_level_mm": 4.9,
                "twist_mm": 4.6,
                "twist_base_m": 3.0,
                "segment_length_m": 100.0,
                "quality_flag": "OK",
                "source_label": "",
            },
            {
                "source_system": "TRV-CAR-02",
                "source_record_id": "LIVE-CLEAN-002",
                "segment_code": "CORR-01-DOWN-0200",
                "inspected_at": t_now_iso,
                "measurement_basis": "EN_13848_D1_25M_CHORD",
                "gauge_deviation_mm": 9.6,
                "longitudinal_level_abs_max_mm": 17.8,
                "alignment_deviation_mm": 12.6,
                "cross_level_mm": 8.4,
                "twist_mm": 7.9,
                "twist_base_m": 3.0,
                "segment_length_m": 100.0,
                "quality_flag": "OK",
                "source_label": "",
            },
        ],
    )

    # 2. Invalid-row CSV scenario (unknown segment, out-of-bounds reading, invalid timestamp, plus 1 flagged extreme & 1 clean row)
    write_scenario_csv(
        "invalid_rows.csv",
        [
            {
                "source_system": "TRV-CAR-02",
                "source_record_id": "BAD-SEG-001",
                "segment_code": "CORR-99-UNKNOWN",
                "inspected_at": t_now_iso,
                "measurement_basis": "EN_13848_D1_25M_CHORD",
                "gauge_deviation_mm": 3.1,
                "longitudinal_level_abs_max_mm": 7.5,
                "alignment_deviation_mm": 4.0,
                "cross_level_mm": 2.5,
                "twist_mm": 2.1,
                "twist_base_m": 3.0,
                "segment_length_m": 100.0,
                "quality_flag": "OK",
            },
            {
                "source_system": "TRV-CAR-02",
                "source_record_id": "BAD-VAL-002",
                "segment_code": "CORR-01-UP-0100",
                "inspected_at": t_now_iso,
                "measurement_basis": "EN_13848_D1_25M_CHORD",
                "gauge_deviation_mm": 115.0,
                "longitudinal_level_abs_max_mm": -4.2,
                "alignment_deviation_mm": 4.0,
                "cross_level_mm": 2.5,
                "twist_mm": 2.1,
                "twist_base_m": 3.0,
                "segment_length_m": 100.0,
                "quality_flag": "OK",
            },
            {
                "source_system": "TRV-CAR-02",
                "source_record_id": "BAD-DATE-003",
                "segment_code": "CORR-01-UP-0100",
                "inspected_at": "not-a-timestamp",
                "measurement_basis": "EN_13848_D1_25M_CHORD",
                "gauge_deviation_mm": 3.0,
                "longitudinal_level_abs_max_mm": 8.0,
                "alignment_deviation_mm": 4.0,
                "cross_level_mm": 2.5,
                "twist_mm": 2.1,
                "twist_base_m": 3.0,
                "segment_length_m": 100.0,
                "quality_flag": "OK",
            },
            {
                "source_system": "TRV-CAR-02",
                "source_record_id": "EXTREME-VALID-004",
                "segment_code": "CORR-01-UP-0400",
                "inspected_at": t_now_iso,
                "measurement_basis": "EN_13848_D1_25M_CHORD",
                "gauge_deviation_mm": 19.5,
                "longitudinal_level_abs_max_mm": 29.5,
                "alignment_deviation_mm": 16.0,
                "cross_level_mm": 12.0,
                "twist_mm": 10.5,
                "twist_base_m": 3.0,
                "segment_length_m": 100.0,
                "quality_flag": "OK",
            },
        ],
    )

    # 3. Duplicate import scenario (re-imports LIVE-CLEAN-001 identically)
    write_scenario_csv(
        "duplicate_import.csv",
        [
            {
                "source_system": "TRV-CAR-02",
                "source_record_id": "LIVE-CLEAN-001",
                "segment_code": "CORR-01-UP-0300",
                "inspected_at": t_now_iso,
                "measurement_basis": "EN_13848_D1_25M_CHORD",
                "gauge_deviation_mm": 4.8,
                "longitudinal_level_abs_max_mm": 11.4,
                "alignment_deviation_mm": 7.2,
                "cross_level_mm": 4.9,
                "twist_mm": 4.6,
                "twist_base_m": 3.0,
                "segment_length_m": 100.0,
                "quality_flag": "OK",
            },
        ],
    )

    # 4. Two same-grade (Moderate) cases with different forecast worsening trajectories
    write_scenario_csv(
        "same_grade_different_forecast.csv",
        [
            {
                "source_system": "TRV-CAR-02",
                "source_record_id": "SAME-GRADE-STABLE-01",
                "segment_code": "CORR-01-UP-0400",
                "inspected_at": t_now_iso,
                "measurement_basis": "EN_13848_D1_25M_CHORD",
                "gauge_deviation_mm": 5.2,
                "longitudinal_level_abs_max_mm": 12.1,
                "alignment_deviation_mm": 7.5,
                "cross_level_mm": 5.1,
                "twist_mm": 4.4,
                "twist_base_m": 3.0,
                "segment_length_m": 100.0,
                "quality_flag": "OK",
            },
            {
                "source_system": "TRV-CAR-02",
                "source_record_id": "SAME-GRADE-WORSENING-02",
                "segment_code": "CORR-01-UP-0700",
                "inspected_at": t_now_iso,
                "measurement_basis": "EN_13848_D1_25M_CHORD",
                "gauge_deviation_mm": 6.4,
                "longitudinal_level_abs_max_mm": 12.4,
                "alignment_deviation_mm": 8.6,
                "cross_level_mm": 6.2,
                "twist_mm": 5.8,
                "twist_base_m": 3.0,
                "segment_length_m": 100.0,
                "quality_flag": "OK",
            },
        ],
    )

    return {
        "corridor": corridor["code"],
        "segments_count": len(segments),
        "inspections_count": len(inspections),
        "maintenance_events_count": len(maintenance_events),
        "output_dir": str(output_dir),
    }


if __name__ == "__main__":
    from backend.app.core.config import get_settings

    settings = get_settings()
    summary = generate_demo_dataset(settings.sample_data_path, settings.seed_reference_date)
    print(json.dumps(summary, indent=2))

from __future__ import annotations

import csv
import hashlib
import io
import json
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.app.core.config import load_data_contract, load_priority_policy
from backend.app.db.models import Inspection, InspectionImport, ModelVersion, ScoringJob, TrackSegment
from backend.app.services.audit import log_audit_event
from backend.app.services.queue import enqueue_scoring_job


def _parse_utc_timestamp(raw: str) -> datetime:
    val = raw.strip()
    if not val:
        raise ValueError("Timestamp is empty")
    dt = datetime.fromisoformat(val.replace("Z", "+00:00"))
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _compute_payload_hash(normalized: dict[str, Any]) -> str:
    canonical = json.dumps(normalized, sort_keys=True, default=str)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def stage_inspection_csv(
    db: Session,
    *,
    filename: str,
    raw_bytes: bytes,
    uploaded_by_id: int,
    dataset_scope: str = "live",
) -> InspectionImport:
    contract = load_data_contract()
    supported_bases = set(contract.get("supported_measurement_bases", []))
    ranges = contract.get("plausible_ranges_mm", {})
    required_cols = set(contract.get("required_columns", []))

    try:
        text = raw_bytes.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise ValueError(f"File must be UTF-8 encoded CSV: {exc}") from exc

    reader = csv.DictReader(io.StringIO(text))
    if not reader.fieldnames:
        raise ValueError("CSV file has no header row.")

    headers = {h.strip() for h in reader.fieldnames if h}
    missing_headers = sorted(required_cols - headers)
    if missing_headers:
        raise ValueError(f"Missing required CSV columns: {', '.join(missing_headers)}")

    segments_by_code = {
        s.segment_code: s
        for s in db.scalars(select(TrackSegment)).all()
    }
    existing_by_key = {
        (i.source_system, i.source_record_id): i.payload_hash
        for i in db.scalars(
            select(Inspection).where(Inspection.dataset_scope == dataset_scope)
        ).all()
    }

    seen_in_file: dict[tuple[str, str], str] = {}
    issues: list[dict[str, Any]] = []
    accepted_rows: list[dict[str, Any]] = []
    preview_rows: list[dict[str, Any]] = []

    total_rows = 0
    duplicate_count = 0
    warning_count = 0
    error_count = 0

    for idx, raw_row in enumerate(reader, start=2):  # CSV line number (header is line 1)
        total_rows += 1
        row = {k.strip(): (v.strip() if isinstance(v, str) else "") for k, v in raw_row.items() if k}
        src_sys = row.get("source_system", "")
        src_id = row.get("source_record_id", "")
        seg_code = row.get("segment_code", "")
        basis = row.get("measurement_basis", "")
        q_flag = row.get("quality_flag", "OK") or "OK"

        row_errors: list[tuple[str, str]] = []
        row_warnings: list[tuple[str, str]] = []

        if not src_sys:
            row_errors.append(("source_system", "source_system is required"))
        if not src_id:
            row_errors.append(("source_record_id", "source_record_id is required"))

        seg = segments_by_code.get(seg_code)
        if not seg_code:
            row_errors.append(("segment_code", "segment_code is required"))
        elif seg is None:
            row_errors.append(("segment_code", f"Unknown segment_code '{seg_code}'"))

        observed_at: datetime | None = None
        try:
            observed_at = _parse_utc_timestamp(row.get("inspected_at", ""))
        except Exception:
            row_errors.append(("inspected_at", f"Invalid ISO-8601 timestamp '{row.get('inspected_at', '')}'"))

        if not basis:
            row_errors.append(("measurement_basis", "measurement_basis is required"))
        elif basis not in supported_bases:
            row_errors.append(("measurement_basis", f"Unsupported measurement_basis '{basis}'"))

        if q_flag.upper() in {"SENSOR_FAULT", "INVALID", "REJECTED", "CORRUPT"}:
            row_errors.append(("quality_flag", f"Instrument quality flag '{q_flag}' indicates unusable reading"))

        # Parse measurements
        parsed_nums: dict[str, float | None] = {}
        numeric_fields = [
            "longitudinal_level_abs_max_mm",
            "gauge_deviation_mm",
            "alignment_deviation_mm",
            "cross_level_mm",
            "twist_mm",
        ]
        for nf in numeric_fields:
            raw_val = row.get(nf, "")
            if raw_val == "":
                if nf == "longitudinal_level_abs_max_mm":
                    row_errors.append((nf, "longitudinal_level_abs_max_mm is required for assessment"))
                parsed_nums[nf] = None
                continue
            try:
                val = float(raw_val)
            except ValueError:
                row_errors.append((nf, f"Non-numeric value '{raw_val}'"))
                parsed_nums[nf] = None
                continue

            bounds = ranges.get(nf, {})
            hmin = bounds.get("hard_min")
            hmax = bounds.get("hard_max")
            if hmin is not None and val < hmin:
                row_errors.append((nf, f"Value {val} mm below physical minimum {hmin} mm"))
            elif hmax is not None and val > hmax:
                row_errors.append((nf, f"Value {val} mm exceeds physical maximum {hmax} mm"))
            else:
                rev_th = bounds.get("review_threshold")
                rev_abs = bounds.get("review_abs_threshold")
                if (rev_th is not None and val >= rev_th) or (rev_abs is not None and abs(val) >= rev_abs):
                    row_warnings.append((nf, f"Plausible extreme value ({val} mm) preserved and flagged for review"))
            parsed_nums[nf] = val

        # Twist base & segment length
        twist_base_m: float | None = None
        if row.get("twist_base_m", ""):
            try:
                twist_base_m = float(row["twist_base_m"])
                if twist_base_m <= 0:
                    row_errors.append(("twist_base_m", "twist_base_m must be positive"))
            except ValueError:
                row_errors.append(("twist_base_m", f"Invalid twist_base_m '{row['twist_base_m']}'"))
        elif parsed_nums.get("twist_mm") is not None:
            twist_base_m = 3.0
            row_warnings.append(("twist_base_m", "Omitted twist_base_m defaulted to 3.0 m standard chord"))

        seg_len_m = seg.length_m if seg else 100.0
        if row.get("segment_length_m", ""):
            try:
                seg_len_m = float(row["segment_length_m"])
                if seg_len_m <= 0:
                    row_errors.append(("segment_length_m", "segment_length_m must be positive"))
            except ValueError:
                row_errors.append(("segment_length_m", f"Invalid segment_length_m '{row['segment_length_m']}'"))

        src_label = row.get("source_label") or None
        if src_label is not None and src_label not in {"Normal", "Low", "Moderate", "High"}:
            row_errors.append(("source_label", f"Invalid source_label '{src_label}'"))

        if row_errors:
            error_count += 1
            for field, reason in row_errors:
                issues.append(
                    {
                        "row_number": idx,
                        "field": field,
                        "severity": "error",
                        "reason": reason,
                        "source_record_id": src_id or None,
                    }
                )
            preview_rows.append(
                {
                    "row_number": idx,
                    "source_record_id": src_id,
                    "segment_code": seg_code,
                    "status": "error",
                    "longitudinal_level_abs_max_mm": row.get("longitudinal_level_abs_max_mm"),
                }
            )
            continue

        normalized = {
            "source_system": src_sys,
            "source_record_id": src_id,
            "segment_id": seg.id if seg else None,
            "segment_code": seg_code,
            "observed_at": observed_at.isoformat() if observed_at else None,
            "measurement_basis": basis,
            "segment_length_m": seg_len_m,
            "gauge_deviation_mm": parsed_nums["gauge_deviation_mm"],
            "longitudinal_level_abs_max_mm": parsed_nums["longitudinal_level_abs_max_mm"],
            "alignment_deviation_mm": parsed_nums["alignment_deviation_mm"],
            "cross_level_mm": parsed_nums["cross_level_mm"],
            "twist_mm": parsed_nums["twist_mm"],
            "twist_base_m": twist_base_m,
            "quality_flag": q_flag,
            "source_label": src_label,
        }
        payload_hash = _compute_payload_hash(normalized)
        identity_key = (src_sys, src_id)

        existing_hash = existing_by_key.get(identity_key) or seen_in_file.get(identity_key)
        if existing_hash is not None:
            if existing_hash == payload_hash:
                duplicate_count += 1
                issues.append(
                    {
                        "row_number": idx,
                        "field": "source_record_id",
                        "severity": "duplicate",
                        "reason": f"Identical inspection '{src_sys}/{src_id}' already exists (idempotent skip).",
                        "source_record_id": src_id,
                    }
                )
                preview_rows.append(
                    {
                        "row_number": idx,
                        "source_record_id": src_id,
                        "segment_code": seg_code,
                        "status": "duplicate",
                        "longitudinal_level_abs_max_mm": parsed_nums["longitudinal_level_abs_max_mm"],
                    }
                )
                continue
            else:
                error_count += 1
                issues.append(
                    {
                        "row_number": idx,
                        "field": "source_record_id",
                        "severity": "error",
                        "reason": (
                            f"Conflicting payload for existing identity '{src_sys}/{src_id}'. "
                            "Use an explicit correction workflow instead of overwriting."
                        ),
                        "source_record_id": src_id,
                    }
                )
                preview_rows.append(
                    {
                        "row_number": idx,
                        "source_record_id": src_id,
                        "segment_code": seg_code,
                        "status": "error",
                        "longitudinal_level_abs_max_mm": parsed_nums["longitudinal_level_abs_max_mm"],
                    }
                )
                continue

        seen_in_file[identity_key] = payload_hash
        quality_status = "flagged_review" if row_warnings else "valid"
        if row_warnings:
            warning_count += 1
            for field, reason in row_warnings:
                issues.append(
                    {
                        "row_number": idx,
                        "field": field,
                        "severity": "warning",
                        "reason": reason,
                        "source_record_id": src_id,
                    }
                )

        normalized["quality_status"] = quality_status
        normalized["quality_flags"] = [f"{f}: {r}" for f, r in row_warnings]
        normalized["payload_hash"] = payload_hash
        normalized["raw_payload"] = raw_row
        accepted_rows.append(normalized)
        preview_rows.append(
            {
                "row_number": idx,
                "source_record_id": src_id,
                "segment_code": seg_code,
                "status": "warning" if row_warnings else "accepted",
                "longitudinal_level_abs_max_mm": parsed_nums["longitudinal_level_abs_max_mm"],
            }
        )

    imp = InspectionImport(
        uploaded_by_id=uploaded_by_id,
        filename=filename,
        dataset_scope=dataset_scope,
        status="staged",
        total_rows=total_rows,
        accepted_rows=len(accepted_rows),
        duplicate_rows=duplicate_count,
        warning_rows=warning_count,
        error_rows=error_count,
        staged_payload_json=accepted_rows,
        validation_report_json={"issues": issues, "preview_rows": preview_rows},
    )
    db.add(imp)
    db.flush()
    log_audit_event(
        db,
        actor_id=uploaded_by_id,
        action="inspection_import_staged",
        entity_type="inspection_import",
        entity_id=imp.id,
        details={
            "filename": filename,
            "total_rows": total_rows,
            "accepted_rows": len(accepted_rows),
            "duplicate_rows": duplicate_count,
            "error_rows": error_count,
        },
    )
    db.commit()
    db.refresh(imp)
    return imp


def commit_staged_import(
    db: Session,
    *,
    import_id: int,
    actor_id: int,
) -> dict[str, Any]:
    imp = db.get(InspectionImport, import_id)
    if imp is None:
        raise ValueError("Inspection import not found")

    if imp.status == "committed":
        # Idempotent second commit returns existing outcome
        return {
            "import_id": imp.id,
            "status": imp.status,
            "already_committed": True,
            "inserted_inspections": imp.validation_report_json.get("commit_outcome", {}).get("inserted_inspections", 0),
            "enqueued_jobs": imp.validation_report_json.get("commit_outcome", {}).get("enqueued_jobs", 0),
            "skipped_duplicates": imp.duplicate_rows,
        }

    active_model = db.scalar(select(ModelVersion).where(ModelVersion.status == "active"))
    now = datetime.now(timezone.utc)
    inserted = 0
    enqueued = 0
    skipped_dups = imp.duplicate_rows

    for item in imp.staged_payload_json:
        existing = db.scalar(
            select(Inspection).where(
                Inspection.dataset_scope == imp.dataset_scope,
                Inspection.source_system == item["source_system"],
                Inspection.source_record_id == item["source_record_id"],
            )
        )
        if existing is not None:
            skipped_dups += 1
            if active_model is not None:
                _, created = enqueue_scoring_job(db, existing.id, active_model.id)
                if created:
                    enqueued += 1
            continue

        obs_dt = _parse_utc_timestamp(item["observed_at"])
        insp = Inspection(
            import_id=imp.id,
            segment_id=item["segment_id"],
            source_system=item["source_system"],
            source_record_id=item["source_record_id"],
            dataset_scope=imp.dataset_scope,
            observed_at=obs_dt,
            available_at=now,  # Server clock availability timestamp for live uploads
            measurement_basis=item["measurement_basis"],
            segment_length_m=item["segment_length_m"],
            quality_status=item["quality_status"],
            quality_flags_json=item.get("quality_flags", []),
            gauge_deviation_mm=item["gauge_deviation_mm"],
            longitudinal_level_abs_max_mm=item["longitudinal_level_abs_max_mm"],
            alignment_deviation_mm=item["alignment_deviation_mm"],
            cross_level_mm=item["cross_level_mm"],
            twist_mm=item["twist_mm"],
            twist_base_m=item["twist_base_m"],
            source_label=item.get("source_label"),
            raw_payload_json=item.get("raw_payload", {}),
            payload_hash=item["payload_hash"],
        )
        db.add(insp)
        db.flush()
        inserted += 1

        if active_model is not None:
            _, created = enqueue_scoring_job(db, insp.id, active_model.id)
            if created:
                enqueued += 1

    outcome = {
        "import_id": imp.id,
        "status": "committed",
        "already_committed": False,
        "inserted_inspections": inserted,
        "enqueued_jobs": enqueued,
        "skipped_duplicates": skipped_dups,
    }
    report = dict(imp.validation_report_json or {})
    report["commit_outcome"] = outcome
    imp.validation_report_json = report
    imp.status = "committed"
    imp.committed_at = now

    log_audit_event(
        db,
        actor_id=actor_id,
        action="inspection_import_committed",
        entity_type="inspection_import",
        entity_id=imp.id,
        details=outcome,
    )
    db.commit()
    return outcome

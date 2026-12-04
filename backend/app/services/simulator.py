from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.app.db.models import AuditEvent, TrackSegment, WorkOrder
from backend.app.schemas.corridors import SegmentSummaryOut
from backend.app.schemas.maintenance import (
    ChainageProfilePointOut,
    PossessionSimulationRequest,
    PossessionSimulationResponse,
    SimulatedSegmentOut,
    SimulationCorridorMetricsOut,
    SimulationStrategy,
    SimulationSummaryDeltaOut,
)
from backend.app.services.audit import log_audit_event
from backend.app.services.queries import build_segment_summaries

STRATEGY_LABELS: dict[SimulationStrategy, str] = {
    "risk_reduction": "CTRI Risk Optimization",
    "speed_recovery": "TSR Line-Speed Recovery",
    "prevent_drift": "30-Day Drift Prevention",
}


def compute_tqi(long_mm: float | None) -> float:
    """Compute RailGuard Track Quality Index (1.2 - 9.9, higher is healthier)."""
    val = max(0.0, float(long_mm if long_mm is not None else 6.8))
    return round(max(1.2, min(9.9, 10.0 - val * 0.24)), 1)


def compute_tsr_speed(
    long_mm: float,
    twist_mm: float,
    cross_mm: float,
    grade: str | None,
    track_type: str,
) -> tuple[int, int, bool]:
    """Return (allowed_speed_kmh, nominal_line_speed_kmh, is_restricted) under EN 13848-5."""
    line_speed = 130 if track_type == "Slab" else 110
    abs_long = abs(long_mm)
    abs_twist = abs(twist_mm)
    abs_cross = abs(cross_mm)

    if abs_long > 20.0 or abs_twist >= 8.0 or grade == "High":
        cap = 40 if (abs_long > 22.0 or abs_twist >= 9.5) else 60
        return cap, line_speed, True

    if abs_long > 10.0 or abs_cross >= 6.0 or grade == "Moderate":
        return 80, line_speed, True

    return line_speed, line_speed, False


def compute_segment_delay_minutes(length_m: float, speed_kmh: int, line_speed_kmh: int) -> float:
    """Estimate transit delay (minutes/train) from a temporary speed restriction."""
    if speed_kmh >= line_speed_kmh or speed_kmh <= 0:
        return 0.0
    length_km = max(0.05, length_m / 1000.0)
    nominal_min = (length_km / line_speed_kmh) * 60.0
    restricted_min = (length_km / speed_kmh) * 60.0
    braking_penalty = 0.15 * (1.0 - speed_kmh / line_speed_kmh)
    return round(max(0.0, (restricted_min - nominal_min) + braking_penalty), 3)


def compute_ctri_score(
    long_mm: float,
    grade: str | None,
    high_prob: float,
    vision_condition: str | None,
    detections_count: int,
) -> int:
    """Fuse track geometry severity and computer-vision defect condition into 0-100 CTRI."""
    geom_base = min(1.0, abs(long_mm) / 24.0) * 45.0 + high_prob * 20.0
    geometry_pts = round(min(65.0, geom_base))

    vision_pts = 8
    if vision_condition == "Critical":
        vision_pts = min(35, 26 + min(9, detections_count * 2))
    elif vision_condition == "Warning":
        vision_pts = min(24, 15 + min(9, detections_count))
    elif vision_condition == "Normal":
        vision_pts = 4
    elif grade == "High":
        vision_pts = 21
    elif grade == "Moderate":
        vision_pts = 14

    return min(100, geometry_pts + vision_pts)


def _classify_post_repair_grade(after_long_mm: float, after_twist_mm: float) -> str:
    if after_long_mm > 15.0 or after_twist_mm >= 9.5:
        return "High"
    if after_long_mm > 10.0 or after_twist_mm >= 6.0:
        return "Moderate"
    if after_long_mm > 6.0 or after_twist_mm >= 3.5:
        return "Low"
    return "Normal"


def _estimate_intervention(seg: SegmentSummaryOut, grade: str) -> dict[str, Any]:
    """Recommend intervention scope, duration, cost, and expected post-repair geometry."""
    long_mm = abs(seg.latest.observed_longitudinal_mm if seg.latest.observed_longitudinal_mm is not None else 6.8)
    twist_mm = abs(seg.latest.observed_twist_mm if seg.latest.observed_twist_mm is not None else long_mm * 0.39)
    cross_mm = abs(seg.latest.observed_cross_level_mm if seg.latest.observed_cross_level_mm is not None else long_mm * 0.44)
    is_slab = seg.track_type == "Slab"

    if grade == "High":
        title = "Precision Fastening & Rail Grinding" if is_slab else "Heavy Tamping & Geometry Lining"
        hours, cost_k = (2.2, 19.0) if is_slab else (1.8, 14.5)
        after_long = round(max(3.8, long_mm * 0.35), 2)
        after_twist = round(max(2.1, twist_mm * 0.35), 2)
        after_cross = round(max(2.3, cross_mm * 0.38), 2)
    elif grade == "Moderate":
        title = "Slab Anchor Re-Torque & Grinding" if is_slab else "Spot Tamping & Cross-Level Correction"
        hours, cost_k = (1.5, 11.0) if is_slab else (1.2, 8.5)
        after_long = round(max(3.5, long_mm * 0.42), 2)
        after_twist = round(max(1.9, twist_mm * 0.42), 2)
        after_cross = round(max(2.0, cross_mm * 0.45), 2)
    elif grade == "Low":
        title = "Preventive Stone Grinding & Clip Torque"
        hours, cost_k = (0.9, 5.5) if is_slab else (0.8, 4.5)
        after_long = round(max(3.2, long_mm * 0.58), 2)
        after_twist = round(max(1.6, twist_mm * 0.60), 2)
        after_cross = round(max(1.8, cross_mm * 0.60), 2)
    else:
        title = "Routine Ultrasonic Patrol Only"
        hours, cost_k = 0.4, 1.8
        # Patrol does not alter track geometry; it only confirms nominal condition.
        after_long = round(long_mm, 2)
        after_twist = round(twist_mm, 2)
        after_cross = round(cross_mm, 2)

    return {
        "intervention_type": title,
        "estimated_hours": hours,
        "estimated_cost_k": cost_k,
        "before_long": round(long_mm, 2),
        "before_twist": round(twist_mm, 2),
        "before_cross": round(cross_mm, 2),
        "after_long": after_long,
        "after_twist": after_twist,
        "after_cross": after_cross,
        "after_grade": _classify_post_repair_grade(after_long, after_twist),
    }


def _load_recent_vision_map(db: Session) -> dict[str, tuple[str, int]]:
    events = db.scalars(
        select(AuditEvent)
        .where(AuditEvent.action == "vision_defect_detection_run")
        .order_by(AuditEvent.created_at.desc(), AuditEvent.id.desc())
        .limit(100)
    ).all()
    vision_map: dict[str, tuple[str, int]] = {}
    for ev in events:
        if ev.entity_id in vision_map:
            continue
        details = ev.details_json or {}
        vision_map[ev.entity_id] = (
            str(details.get("overall_condition", "Warning")),
            int(details.get("detections_count", 0)),
        )
    return vision_map


def _load_open_work_orders_map(db: Session, seg_ids: list[int]) -> dict[int, WorkOrder]:
    if not seg_ids:
        return {}
    open_wos: dict[int, WorkOrder] = {}
    for wo in db.scalars(
        select(WorkOrder)
        .where(WorkOrder.segment_id.in_(seg_ids), WorkOrder.status != "Closed")
        .order_by(WorkOrder.created_at.desc())
    ).all():
        open_wos.setdefault(wo.segment_id, wo)
    return open_wos


def _compute_utility_score(
    *,
    strategy: SimulationStrategy,
    grade: str,
    ctri_reduction: int,
    delay_saved_min: float,
    speed_lifted_kmh: int,
    forecasted_change_mm: float | None,
    traffic_exposure: float | None,
    hours: float,
) -> float:
    exposure_weight = 1.0 + min(1.5, max(0.0, float(traffic_exposure or 20.0)) / 40.0)
    grade_bonus = {"High": 32.0, "Moderate": 14.0, "Low": 4.0}.get(grade, 0.0)
    drift_mm = max(0.0, float(forecasted_change_mm or 0.0))

    if strategy == "speed_recovery":
        raw = delay_saved_min * 140.0 + speed_lifted_kmh * 1.4 + ctri_reduction * 0.45 + grade_bonus * 0.5
    elif strategy == "prevent_drift":
        raw = drift_mm * 28.0 * exposure_weight + ctri_reduction * 0.7 + grade_bonus * 0.8
    else:
        raw = ctri_reduction * 1.35 * exposure_weight + grade_bonus + drift_mm * 4.0

    return round(raw / max(0.25, hours), 2)


def _aggregate_corridor_metrics(
    items: list[dict[str, Any]],
    *,
    use_projected: bool,
) -> SimulationCorridorMetricsOut:
    count = len(items)
    if count == 0:
        return SimulationCorridorMetricsOut(
            segment_count=0,
            avg_tqi=0.0,
            avg_ctri=0.0,
            avg_longitudinal_mm=0.0,
            projected_30d_mean_mm=0.0,
            high_risk_count=0,
            restricted_segments_count=0,
            min_speed_kmh=110,
            total_delay_minutes_per_run=0.0,
        )

    tqi_sum = 0.0
    ctri_sum = 0.0
    long_sum = 0.0
    proj_30d_sum = 0.0
    high_cnt = 0
    restricted_cnt = 0
    min_speed = 999
    delay_sum = 0.0

    for it in items:
        applied = use_projected and it["selected"]
        tqi = it["after_tqi"] if applied else it["before_tqi"]
        ctri = it["after_ctri"] if applied else it["before_ctri"]
        long_mm = it["after_longitudinal_mm"] if applied else it["before_longitudinal_mm"]
        grade = it["after_grade"] if applied else it["effective_grade"]
        speed = it["after_speed_kmh"] if applied else it["before_speed_kmh"]
        delay = it["after_delay_min"] if applied else it["before_delay_min"]
        drift = max(0.0, (it["forecasted_change_mm"] or 0.0) * (0.2 if applied else 1.0))

        tqi_sum += tqi
        ctri_sum += ctri
        long_sum += long_mm
        proj_30d_sum += long_mm + drift
        if grade == "High":
            high_cnt += 1
        if speed < it["line_speed_kmh"]:
            restricted_cnt += 1
        if speed < min_speed:
            min_speed = speed
        delay_sum += delay

    return SimulationCorridorMetricsOut(
        segment_count=count,
        avg_tqi=round(tqi_sum / count, 2),
        avg_ctri=round(ctri_sum / count, 1),
        avg_longitudinal_mm=round(long_sum / count, 2),
        projected_30d_mean_mm=round(proj_30d_sum / count, 2),
        high_risk_count=high_cnt,
        restricted_segments_count=restricted_cnt,
        min_speed_kmh=min_speed if min_speed < 999 else 110,
        total_delay_minutes_per_run=round(delay_sum, 2),
    )


def simulate_possession_plan(
    db: Session,
    request: PossessionSimulationRequest,
) -> PossessionSimulationResponse:
    """Simulate maintenance gang allocation under possession-hour and budget limits."""
    summaries = build_segment_summaries(
        db,
        corridor_code=request.corridor or None,
        track_code=request.track or None,
    )
    corridor_code = request.corridor or (summaries[0].corridor_code if summaries else "CORR-01")

    possession_limit = max(0.5, min(24.0, float(request.possession_hours)))
    budget_limit = max(5.0, min(500.0, float(request.max_budget_k)))

    vision_map = _load_recent_vision_map(db)
    open_wos = _load_open_work_orders_map(db, [s.id for s in summaries])

    candidates: list[dict[str, Any]] = []
    for seg in summaries:
        grade = seg.latest.effective_grade or "Normal"
        est = _estimate_intervention(seg, grade)
        vision_entry = vision_map.get(seg.segment_code)
        vision_cond = vision_entry[0] if vision_entry else None
        detections_cnt = vision_entry[1] if vision_entry else 0

        high_prob = float(
            seg.latest.class_probabilities.get(
                "High",
                0.92 if grade == "High" else (0.42 if grade == "Moderate" else 0.08),
            )
        )
        before_ctri = compute_ctri_score(
            est["before_long"], grade, high_prob, vision_cond, detections_cnt
        )
        after_ctri = compute_ctri_score(
            est["after_long"],
            est["after_grade"],
            0.05 if est["after_grade"] == "Normal" else 0.18,
            "Normal",
            0,
        )

        before_speed, line_speed, before_restricted = compute_tsr_speed(
            est["before_long"], est["before_twist"], est["before_cross"], grade, seg.track_type
        )
        after_speed, _, after_restricted = compute_tsr_speed(
            est["after_long"], est["after_twist"], est["after_cross"], est["after_grade"], seg.track_type
        )

        before_delay = compute_segment_delay_minutes(seg.length_m, before_speed, line_speed)
        after_delay = compute_segment_delay_minutes(seg.length_m, after_speed, line_speed)
        delay_saved = round(max(0.0, before_delay - after_delay), 3)

        before_tqi = compute_tqi(est["before_long"])
        after_tqi = compute_tqi(est["after_long"])
        ctri_reduction = max(0, before_ctri - after_ctri)

        score = _compute_utility_score(
            strategy=request.strategy,
            grade=grade,
            ctri_reduction=ctri_reduction,
            delay_saved_min=delay_saved,
            speed_lifted_kmh=max(0, after_speed - before_speed),
            forecasted_change_mm=seg.latest.forecasted_change_mm,
            traffic_exposure=seg.traffic_exposure_value,
            hours=est["estimated_hours"],
        )

        wo = open_wos.get(seg.id)
        needs_action = grade != "Normal" or before_restricted or (seg.latest.forecasted_change_mm or 0.0) >= 0.5
        candidates.append(
            {
                "segment_id": seg.id,
                "segment_code": seg.segment_code,
                "corridor_code": seg.corridor_code,
                "track_code": seg.track_code,
                "start_chainage_m": seg.start_chainage_m,
                "end_chainage_m": seg.end_chainage_m,
                "length_m": seg.length_m,
                "track_type": seg.track_type,
                "traffic_exposure_value": seg.traffic_exposure_value,
                "effective_grade": grade,
                "after_grade": est["after_grade"],
                "forecast_status": seg.latest.forecast_status,
                "forecasted_change_mm": seg.latest.forecasted_change_mm,
                "vision_condition": vision_cond,
                "intervention_type": est["intervention_type"],
                "estimated_hours": est["estimated_hours"],
                "estimated_cost_k": est["estimated_cost_k"],
                "before_longitudinal_mm": est["before_long"],
                "after_longitudinal_mm": est["after_long"],
                "before_tqi": before_tqi,
                "after_tqi": after_tqi,
                "tqi_gain": round(max(0.0, after_tqi - before_tqi), 1),
                "before_speed_kmh": before_speed,
                "after_speed_kmh": after_speed,
                "line_speed_kmh": line_speed,
                "tsr_lifted": before_restricted and not after_restricted,
                "before_ctri": before_ctri,
                "after_ctri": after_ctri,
                "ctri_reduction": ctri_reduction,
                "before_delay_min": before_delay,
                "after_delay_min": after_delay,
                "delay_saved_min": delay_saved,
                "priority_score": score,
                "needs_action": needs_action,
                "selected": False,
                "selection_mode": "manual" if request.selected_segment_ids is not None else "auto",
                "open_work_order_id": wo.id if wo else None,
                "open_work_order_status": wo.status if wo else None,
            }
        )

    manual_override = request.selected_segment_ids is not None
    if manual_override:
        selected_set = set(request.selected_segment_ids or [])
        for it in candidates:
            if it["segment_id"] in selected_set:
                it["selected"] = True
    else:
        ranked = sorted(candidates, key=lambda c: (-c["priority_score"], c["segment_code"]))
        used_h = 0.0
        used_k = 0.0
        for it in ranked:
            if not it["needs_action"]:
                continue
            if not request.include_with_open_wo and it["open_work_order_id"] is not None:
                continue
            if used_h + it["estimated_hours"] <= possession_limit + 1e-9 and used_k + it["estimated_cost_k"] <= budget_limit + 1e-9:
                it["selected"] = True
                used_h += it["estimated_hours"]
                used_k += it["estimated_cost_k"]

    baseline = _aggregate_corridor_metrics(candidates, use_projected=False)
    projected = _aggregate_corridor_metrics(candidates, use_projected=True)

    selected_items = [c for c in candidates if c["selected"]]
    hours_used = round(sum(c["estimated_hours"] for c in selected_items), 2)
    budget_used_k = round(sum(c["estimated_cost_k"] for c in selected_items), 2)
    ctri_red_pct = (
        round(((baseline.avg_ctri - projected.avg_ctri) / baseline.avg_ctri) * 100.0, 1)
        if baseline.avg_ctri > 0
        else 0.0
    )
    drift_prevented = round(
        sum(max(0.0, (c["forecasted_change_mm"] or 0.0) * 0.8) for c in selected_items),
        2,
    )

    delta = SimulationSummaryDeltaOut(
        selected_count=len(selected_items),
        hours_used=hours_used,
        possession_hours_limit=possession_limit,
        hours_utilization_pct=round(min(999.0, (hours_used / possession_limit) * 100.0), 1),
        budget_used_k=budget_used_k,
        max_budget_k=budget_limit,
        budget_utilization_pct=round(min(999.0, (budget_used_k / budget_limit) * 100.0), 1),
        tqi_lift=round(projected.avg_tqi - baseline.avg_tqi, 2),
        ctri_reduction_pct=ctri_red_pct,
        delay_minutes_saved_per_run=round(
            max(0.0, baseline.total_delay_minutes_per_run - projected.total_delay_minutes_per_run),
            2,
        ),
        tsrs_lifted_count=sum(1 for c in selected_items if c["tsr_lifted"]),
        high_risk_resolved_count=max(0, baseline.high_risk_count - projected.high_risk_count),
        drift_prevented_mm_total=drift_prevented,
    )

    ordered_for_table = sorted(
        candidates,
        key=lambda c: (not c["selected"], -c["priority_score"], c["segment_code"]),
    )
    chainage_sorted = sorted(candidates, key=lambda c: (c["track_code"], c["start_chainage_m"]))

    return PossessionSimulationResponse(
        corridor_code=corridor_code,
        track_filter=request.track or None,
        strategy=request.strategy,
        manual_override=manual_override,
        baseline=baseline,
        projected=projected,
        delta=delta,
        segments=[SimulatedSegmentOut(**{k: v for k, v in c.items() if k in SimulatedSegmentOut.model_fields}) for c in ordered_for_table],
        chainage_profile=[
            ChainageProfilePointOut(
                segment_id=c["segment_id"],
                segment_code=c["segment_code"],
                track_code=c["track_code"],
                chainage_label=f"{int(c['start_chainage_m'])}m ({c['track_code']})",
                start_chainage_m=c["start_chainage_m"],
                before_speed_kmh=c["before_speed_kmh"],
                after_speed_kmh=c["after_speed_kmh"] if c["selected"] else c["before_speed_kmh"],
                before_longitudinal_mm=c["before_longitudinal_mm"],
                after_longitudinal_mm=c["after_longitudinal_mm"] if c["selected"] else c["before_longitudinal_mm"],
                selected=c["selected"],
            )
            for c in chainage_sorted
        ],
    )


def dispatch_possession_plan(
    db: Session,
    *,
    segment_ids: list[int],
    strategy: SimulationStrategy,
    possession_hours: float,
    actor_id: int,
    due_date: datetime | None = None,
    assigned_to_id: int | None = None,
    note: str | None = None,
) -> tuple[list[WorkOrder], list[str]]:
    """Batch-create Work Orders for simulated possession segments, skipping existing open WOs."""
    from backend.app.services.work_orders import create_work_order

    unique_ids = list(dict.fromkeys(segment_ids))
    summaries = {s.id: s for s in build_segment_summaries(db)}
    open_wos = _load_open_work_orders_map(db, unique_ids)

    strategy_name = STRATEGY_LABELS.get(strategy, strategy)
    created: list[WorkOrder] = []
    skipped_codes: list[str] = []

    for seg_id in unique_ids:
        seg = db.get(TrackSegment, seg_id)
        if seg is None:
            continue
        if seg_id in open_wos:
            skipped_codes.append(seg.segment_code)
            continue

        summary = summaries.get(seg_id)
        grade = (summary.latest.effective_grade if summary else None) or "Normal"
        est = _estimate_intervention(summary, grade) if summary else {"intervention_type": "Corrective Tamping", "estimated_hours": 1.5, "estimated_cost_k": 10.0}
        desc_parts = [
            f"Scheduled via Possession & Tamping Simulator ({strategy_name}, {possession_hours:.1f}h window).",
            f"Recommended intervention: {est['intervention_type']} (~{est['estimated_hours']}h, est. ${est['estimated_cost_k']:.1f}k).",
        ]
        if note and note.strip():
            desc_parts.append(f"Planner note: {note.strip()}")

        wo = create_work_order(
            db,
            segment_id=seg_id,
            title=f"{est['intervention_type']} — {seg.segment_code}",
            description=" ".join(desc_parts),
            due_date=due_date,
            assigned_to_id=assigned_to_id,
            requested_by_id=actor_id,
        )
        created.append(wo)

    log_audit_event(
        db,
        actor_id=actor_id,
        action="possession_plan_dispatched",
        entity_type="possession_plan",
        entity_id=strategy,
        details={
            "strategy": strategy,
            "possession_hours": possession_hours,
            "created_work_order_ids": [w.id for w in created],
            "skipped_segment_codes": skipped_codes,
        },
    )
    db.commit()
    return created, skipped_codes

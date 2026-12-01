from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from backend.app.api.deps import get_current_session_and_user, get_current_user
from backend.app.core.config import get_settings
from backend.app.core.security import (
    generate_csrf_token,
    generate_session_token,
    hash_token,
    session_expiry,
    utc_now,
    verify_password,
)
from backend.app.db.models import User, UserSession, WorkOrder
from backend.app.db.session import get_db
from backend.app.schemas.auth import DemoLoginRequest, LoginRequest, SessionOut, UserOut
from backend.app.services.audit import log_audit_event
from backend.app.services.queries import build_ranked_maintenance_queue, build_segment_summaries

router = APIRouter(tags=["auth-dashboard"])

DEMO_EMAILS_BY_ROLE = {
    "inspector": "inspector@railtrack.demo",
    "planner": "planner@railtrack.demo",
    "admin": "admin@railtrack.demo",
}


def _issue_session_response(db: Session, user: User, response: Response) -> SessionOut:
    settings = get_settings()
    raw_token = generate_session_token()
    csrf_token = generate_csrf_token()
    sess = UserSession(
        token_hash=hash_token(raw_token, settings.secret_key),
        user_id=user.id,
        csrf_token=csrf_token,
        expires_at=session_expiry(settings.session_ttl_hours),
    )
    db.add(sess)
    log_audit_event(
        db,
        actor_id=user.id,
        action="user_login",
        entity_type="user",
        entity_id=user.id,
        details={"role": user.role},
    )
    db.commit()

    response.set_cookie(
        key=settings.session_cookie_name,
        value=raw_token,
        httponly=True,
        samesite="lax",
        secure=settings.cookie_secure,
        path="/",
        max_age=settings.session_ttl_hours * 3600,
    )
    response.set_cookie(
        key=settings.csrf_cookie_name,
        value=csrf_token,
        httponly=False,
        samesite="lax",
        secure=settings.cookie_secure,
        path="/",
        max_age=settings.session_ttl_hours * 3600,
    )
    return SessionOut(user=UserOut.model_validate(user), csrf_token=csrf_token, demo_mode=settings.demo_mode)


@router.post("/auth/login", response_model=SessionOut)
def login(payload: LoginRequest, response: Response, db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.email == payload.email.lower().strip()))
    if user is None or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password")
    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="User account is inactive")
    return _issue_session_response(db, user, response)


@router.post("/auth/demo-login", response_model=SessionOut)
def demo_login(payload: DemoLoginRequest, response: Response, db: Session = Depends(get_db)):
    settings = get_settings()
    if not settings.demo_mode:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Demo login is disabled outside demo mode")
    email = DEMO_EMAILS_BY_ROLE.get(payload.role)
    if not email:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid demo role")
    user = db.scalar(select(User).where(User.email == email, User.is_active.is_(True)))
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Seeded demo account not found")
    return _issue_session_response(db, user, response)


@router.post("/auth/logout")
def logout(
    response: Response,
    sess_user: tuple[UserSession, User] = Depends(get_current_session_and_user),
    db: Session = Depends(get_db),
):
    sess, user = sess_user
    settings = get_settings()
    sess.revoked_at = utc_now()
    log_audit_event(
        db,
        actor_id=user.id,
        action="user_logout",
        entity_type="user",
        entity_id=user.id,
    )
    db.commit()
    response.delete_cookie(settings.session_cookie_name, path="/")
    response.delete_cookie(settings.csrf_cookie_name, path="/")
    return {"status": "logged_out"}


@router.get("/auth/me", response_model=SessionOut)
def me(sess_user: tuple[UserSession, User] = Depends(get_current_session_and_user)):
    sess, user = sess_user
    settings = get_settings()
    return SessionOut(user=UserOut.model_validate(user), csrf_token=sess.csrf_token, demo_mode=settings.demo_mode)


@router.get("/dashboard")
def get_dashboard(
    corridor: str | None = Query(default=None),
    track: str | None = Query(default=None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    settings = get_settings()
    summaries = build_segment_summaries(db, corridor_code=corridor, track_code=track)
    ranked_queue = build_ranked_maintenance_queue(db, corridor_code=corridor, track_code=track)

    total_segments = len(summaries)
    assessed_segments = sum(1 for s in summaries if s.latest.assessment_id is not None)
    high_awaiting_review = sum(
        1
        for s in summaries
        if s.latest.effective_grade == "High" and s.latest.verification_status == "awaiting_review"
    )
    high_total = sum(1 for s in summaries if s.latest.effective_grade == "High")
    worsening_segments = sum(
        1
        for s in summaries
        if s.latest.forecast_status == "fresh"
        and s.latest.forecasted_change_mm is not None
        and s.latest.forecasted_change_mm > 0.5
    )
    fresh_forecasts = sum(1 for s in summaries if s.latest.forecast_status == "fresh")
    coverage_pct = round((fresh_forecasts / total_segments) * 100.0, 1) if total_segments else 0.0

    seg_ids = [s.id for s in summaries]
    open_work_orders = (
        db.scalar(
            select(func.count(WorkOrder.id)).where(
                WorkOrder.segment_id.in_(seg_ids),
                WorkOrder.status != "Closed",
            )
        )
        if seg_ids
        else 0
    )

    grade_breakdown = {"Normal": 0, "Low": 0, "Moderate": 0, "High": 0}
    for s in summaries:
        g = s.latest.effective_grade
        if g in grade_breakdown:
            grade_breakdown[g] += 1

    return {
        "demo_mode": settings.demo_mode,
        "provenance_banner": (
            "Academic Demo Dataset: Synthetic corridor CORR-01 with documented rule-seeded & "
            "inspector-verified labels; model predictions and forecasts assume no intervening geometry repair."
        ),
        "kpis": {
            "total_segments": total_segments,
            "assessed_segments": assessed_segments,
            "high_awaiting_review": high_awaiting_review,
            "high_total": high_total,
            "forecast_coverage_pct": coverage_pct,
            "fresh_forecast_count": fresh_forecasts,
            "worsening_segments_count": worsening_segments,
            "open_work_orders": int(open_work_orders or 0),
        },
        "grade_breakdown": grade_breakdown,
        "chainage_strip": [
            {
                "segment_id": s.id,
                "segment_code": s.segment_code,
                "track_code": s.track_code,
                "start_chainage_m": s.start_chainage_m,
                "end_chainage_m": s.end_chainage_m,
                "effective_grade": s.latest.effective_grade or "Normal",
                "verification_status": s.latest.verification_status,
                "observed_longitudinal_mm": s.latest.observed_longitudinal_mm,
                "forecast_status": s.latest.forecast_status,
                "forecasted_change_mm": s.latest.forecasted_change_mm,
            }
            for s in summaries
        ],
        "priority_segments": ranked_queue[:10],
    }

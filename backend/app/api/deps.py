from __future__ import annotations

import secrets
from typing import Callable
from fastapi import Cookie, Depends, Header, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.app.core.config import get_settings
from backend.app.core.security import hash_token, utc_now
from backend.app.db.models import User, UserSession
from backend.app.db.session import get_db


def get_current_session_and_user(
    request: Request,
    db: Session = Depends(get_db),
    rail_session: str | None = Cookie(default=None),
) -> tuple[UserSession, User]:
    settings = get_settings()
    token = rail_session or request.cookies.get(settings.session_cookie_name)
    if not token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required")

    token_hash = hash_token(token, settings.secret_key)
    sess = db.scalar(
        select(UserSession).where(
            UserSession.token_hash == token_hash,
            UserSession.revoked_at.is_(None),
        )
    )
    if sess is None or sess.expires_at <= utc_now():
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session expired or invalid")

    user = db.get(User, sess.user_id)
    if user is None or not user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User account inactive")

    # CSRF check on state-changing HTTP methods
    if request.method in {"POST", "PUT", "PATCH", "DELETE"}:
        csrf_hdr = request.headers.get("X-CSRF-Token", "")
        if not csrf_hdr or not secrets.compare_digest(csrf_hdr, sess.csrf_token):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Invalid or missing X-CSRF-Token header",
            )

    return sess, user


def get_current_user(
    sess_user: tuple[UserSession, User] = Depends(get_current_session_and_user),
) -> User:
    return sess_user[1]


def require_roles(*allowed_roles: str) -> Callable[[User], User]:
    def _dep(user: User = Depends(get_current_user)) -> User:
        if user.role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Role '{user.role}' is not authorized for this action. Required: {', '.join(allowed_roles)}.",
            )
        return user

    return _dep

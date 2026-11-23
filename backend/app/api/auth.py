import time
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import Field
from sqlalchemy import delete, select

from .. import config
from ..audit import record
from ..db import transaction
from ..models import AuthSession, User
from ..security import (
    Principal,
    burn_time,
    current_user,
    hash_password,
    login_throttle,
    lookup_user,
    open_session,
    password_problem,
    principal,
    revoke_user_sessions,
    same_origin,
    verify_password,
)
from .common import Input, ip

router = APIRouter(prefix="/api/auth", tags=["Authentication"])


class LoginInput(Input):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=128)
    remember: bool = False


class ProfileInput(Input):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    language: Literal["en", "sq"] | None = None
    phone: str | None = Field(default=None, max_length=40)


class PasswordInput(Input):
    current: str = Field(min_length=1, max_length=128)
    new: str = Field(min_length=1, max_length=128)


def me_payload(user: Principal, db=None):
    data = {"user": user.public(), "csrf": user.csrf}
    if db is not None:
        u = db.get(User, user.id)
        data["user"]["phone"] = u.phone
        data["user"]["lastLogin"] = u.last_login
    return data


@router.post("/login")
async def login(body: LoginInput, request: Request, response: Response):
    address = ip(request)
    if not same_origin(request):
        raise HTTPException(403, "Cross-origin sign-in is not allowed.")
    if login_throttle.blocked(address):
        raise HTTPException(
            429, "Too many sign-in attempts. Try again in a few minutes."
        )
    now = time.time()
    with transaction() as db:
        user = lookup_user(db, body.email)
        if user and user.locked_until and user.locked_until > now:
            minutes = max(1, round((user.locked_until - now) / 60))
            raise HTTPException(
                423, f"This account is temporarily locked. Try again in {minutes} min."
            )
        ok = bool(user) and verify_password(body.password, user.password_hash)
        if not user:
            burn_time(body.password)
        if not ok or not user.active:
            login_throttle.hit(address)
            if user and not ok:
                user.failed_logins += 1
                if user.failed_logins >= config.MAX_FAILED_LOGINS:
                    user.locked_until = now + config.LOCKOUT_MINUTES * 60
                    user.failed_logins = 0
                    record(db, user, "auth.locked", user.email, ip=address)
            record(
                db,
                None,
                "auth.login_failed",
                body.email.strip().lower()[:120],
                {"reason": "disabled" if ok else "credentials"},
                ip=address,
            )
            # Commit the counters, then reject.
            failure = True
        else:
            failure = False
            user.failed_logins, user.locked_until, user.last_login = 0, None, now
            token, session, lifetime = open_session(db, user, request, body.remember)
            record(db, user, "auth.login", user.email, ip=address)
            payload = me_payload(principal(user, session))
    if failure:
        raise HTTPException(401, "Incorrect email or password.")
    response.set_cookie(
        config.COOKIE_NAME,
        token,
        max_age=int(lifetime) if body.remember else None,
        httponly=True,
        secure=config.COOKIE_SECURE,
        samesite="strict",
        path="/",
    )
    return payload


@router.post("/logout")
async def logout(
    request: Request, response: Response, user: Principal = Depends(current_user)
):
    with transaction() as db:
        db.execute(delete(AuthSession).where(AuthSession.id == user.session))
        record(db, user, "auth.logout", user.email, ip=ip(request))
    response.delete_cookie(config.COOKIE_NAME, path="/")
    return {"ok": True}


@router.get("/me")
async def me(user: Principal = Depends(current_user)):
    with transaction() as db:
        return me_payload(user, db)


@router.patch("/me")
async def update_me(
    body: ProfileInput, request: Request, user: Principal = Depends(current_user)
):
    with transaction() as db:
        u = db.get(User, user.id)
        changes = body.model_dump(exclude_none=True)
        for k, v in changes.items():
            setattr(u, k, v)
        record(db, user, "account.update", user.email, changes, ip=ip(request))
        session = db.get(AuthSession, user.session)
        return me_payload(principal(u, session), db)


@router.post("/password")
async def change_password(
    body: PasswordInput, request: Request, user: Principal = Depends(current_user)
):
    problem = password_problem(body.new)
    if problem:
        raise HTTPException(422, problem)
    with transaction() as db:
        u = db.get(User, user.id)
        if not verify_password(body.current, u.password_hash):
            raise HTTPException(400, "The current password is incorrect.")
        if body.current == body.new:
            raise HTTPException(
                422, "Choose a password different from the current one."
            )
        u.password_hash = hash_password(body.new)
        u.must_change_password = False
        revoke_user_sessions(db, u.id, keep=user.session)
        record(db, user, "account.password_change", user.email, ip=ip(request))
        session = db.get(AuthSession, user.session)
        return me_payload(principal(u, session), db)


@router.get("/sessions")
async def sessions(request: Request, user: Principal = Depends(current_user)):
    with transaction() as db:
        return [
            {
                "id": s.id[:12],
                "current": s.id == user.session,
                "createdAt": s.created_at,
                "lastSeen": s.last_seen,
                "expiresAt": s.expires_at,
                "ip": s.ip,
                "userAgent": s.user_agent,
            }
            for s in db.scalars(
                select(AuthSession)
                .where(
                    AuthSession.user_id == user.id, AuthSession.expires_at > time.time()
                )
                .order_by(AuthSession.last_seen.desc())
            )
        ]


@router.post("/sessions/revoke-others")
async def revoke_others(request: Request, user: Principal = Depends(current_user)):
    with transaction() as db:
        revoke_user_sessions(db, user.id, keep=user.session)
        record(db, user, "account.sessions_revoked", user.email, ip=ip(request))
    return {"ok": True}

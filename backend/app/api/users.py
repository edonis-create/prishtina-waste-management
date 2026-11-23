import time
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import Field
from sqlalchemy import func, or_, select

from ..audit import record
from ..db import transaction
from ..models import AuditLog, AuthSession, User, Vehicle
from ..security import (
    Principal,
    hash_password,
    password_problem,
    require,
    revoke_user_sessions,
)
from .common import Input, ip, page_args, time_range

router = APIRouter(prefix="/api", tags=["Administration"])
admin = require("admin")
Role = Literal["admin", "dispatcher", "driver", "viewer"]
EMAIL = r"^[^@\s]+@[^@\s]+\.[^@\s]+$"


class UserCreate(Input):
    email: str = Field(pattern=EMAIL, max_length=254)
    name: str = Field(min_length=2, max_length=120)
    role: Role
    phone: str | None = Field(default=None, max_length=40)
    language: Literal["en", "sq"] = "en"
    password: str = Field(min_length=1, max_length=128)


class UserUpdate(Input):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    role: Role | None = None
    phone: str | None = Field(default=None, max_length=40)
    language: Literal["en", "sq"] | None = None
    active: bool | None = None


class PasswordReset(Input):
    password: str = Field(min_length=1, max_length=128)


def user_row(db, u):
    vehicle = db.scalar(select(Vehicle.id).where(Vehicle.driver_id == u.id))
    sessions = db.scalar(
        select(func.count(AuthSession.id)).where(
            AuthSession.user_id == u.id, AuthSession.expires_at > time.time()
        )
    )
    return {
        "id": u.id,
        "email": u.email,
        "name": u.name,
        "role": u.role,
        "phone": u.phone,
        "language": u.language,
        "active": u.active,
        "mustChangePassword": u.must_change_password,
        "locked": bool(u.locked_until and u.locked_until > time.time()),
        "createdAt": u.created_at,
        "lastLogin": u.last_login,
        "vehicle": vehicle,
        "sessions": sessions,
    }


def other_admins(db, user_id):
    return db.scalar(
        select(func.count(User.id)).where(
            User.role == "admin", User.active.is_(True), User.id != user_id
        )
    )


@router.get("/users")
async def list_users(_: Principal = Depends(admin)):
    with transaction() as db:
        return [user_row(db, u) for u in db.scalars(select(User).order_by(User.name))]


@router.post("/users", status_code=201)
async def create_user(
    body: UserCreate, request: Request, user: Principal = Depends(admin)
):
    problem = password_problem(body.password)
    if problem:
        raise HTTPException(422, problem)
    email = body.email.lower()
    with transaction() as db:
        if db.scalar(select(User.id).where(User.email == email)):
            raise HTTPException(409, "A user with this email already exists.")
        u = User(
            email=email,
            name=body.name,
            role=body.role,
            phone=body.phone,
            language=body.language,
            password_hash=hash_password(body.password),
            must_change_password=True,
            created_at=time.time(),
        )
        db.add(u)
        db.flush()
        record(db, user, "user.create", email, {"role": body.role}, ip=ip(request))
        return user_row(db, u)


@router.patch("/users/{id}")
async def update_user(
    id: int, body: UserUpdate, request: Request, user: Principal = Depends(admin)
):
    with transaction() as db:
        u = db.get(User, id)
        if not u:
            raise HTTPException(404, "Unknown user.")
        changes = body.model_dump(exclude_none=True)
        demoting = (
            changes.get("role", u.role) != "admin" or changes.get("active") is False
        )
        if u.role == "admin" and demoting and not other_admins(db, u.id):
            raise HTTPException(409, "At least one active administrator is required.")
        if u.id == user.id and changes.get("active") is False:
            raise HTTPException(409, "You cannot disable your own account.")
        if changes.get("role", "driver") != "driver" or changes.get("active") is False:
            for v in db.scalars(select(Vehicle).where(Vehicle.driver_id == u.id)):
                v.driver_id = None
        for k, v in changes.items():
            setattr(u, k, v)
        if changes.get("active") is False:
            revoke_user_sessions(db, u.id)
        if changes.get("active") is True:
            u.locked_until, u.failed_logins = None, 0
        record(db, user, "user.update", u.email, changes, ip=ip(request))
        return user_row(db, u)


@router.post("/users/{id}/reset-password")
async def reset_password(
    id: int, body: PasswordReset, request: Request, user: Principal = Depends(admin)
):
    problem = password_problem(body.password)
    if problem:
        raise HTTPException(422, problem)
    with transaction() as db:
        u = db.get(User, id)
        if not u:
            raise HTTPException(404, "Unknown user.")
        u.password_hash = hash_password(body.password)
        u.must_change_password = u.id != user.id
        u.locked_until, u.failed_logins = None, 0
        revoke_user_sessions(db, u.id, keep=user.session if u.id == user.id else None)
        record(db, user, "user.password_reset", u.email, ip=ip(request))
        return user_row(db, u)


@router.post("/users/{id}/unlock")
async def unlock(id: int, request: Request, user: Principal = Depends(admin)):
    with transaction() as db:
        u = db.get(User, id)
        if not u:
            raise HTTPException(404, "Unknown user.")
        u.locked_until, u.failed_logins = None, 0
        record(db, user, "user.unlock", u.email, ip=ip(request))
        return user_row(db, u)


@router.post("/users/{id}/revoke-sessions")
async def revoke(id: int, request: Request, user: Principal = Depends(admin)):
    with transaction() as db:
        u = db.get(User, id)
        if not u:
            raise HTTPException(404, "Unknown user.")
        revoke_user_sessions(db, u.id, keep=user.session if u.id == user.id else None)
        record(db, user, "user.sessions_revoked", u.email, ip=ip(request))
        return user_row(db, u)


def audit_query(action=None, actor=None, q=None, start=None, end=None):
    stmt = select(AuditLog)
    if start is not None:
        stmt = stmt.where(AuditLog.ts >= start, AuditLog.ts < end)
    if action:
        stmt = stmt.where(AuditLog.action.startswith(action))
    if actor:
        stmt = stmt.where(AuditLog.actor == actor)
    if q:
        like = f"%{q.lower()}%"
        stmt = stmt.where(
            or_(
                func.lower(AuditLog.actor).like(like),
                func.lower(AuditLog.target).like(like),
                func.lower(AuditLog.action).like(like),
            )
        )
    return stmt


def audit_row(a):
    return {
        "id": a.id,
        "ts": a.ts,
        "actor": a.actor,
        "action": a.action,
        "target": a.target,
        "details": a.details,
        "ip": a.ip,
    }


@router.get("/audit")
async def audit(
    action: str | None = Query(None, max_length=64),
    actor: str | None = Query(None, max_length=254),
    q: str | None = Query(None, max_length=80),
    period=Depends(time_range),
    paging=Depends(page_args),
    _: Principal = Depends(admin),
):
    page, size = paging
    stmt = audit_query(action, actor, q, *period)
    with transaction() as db:
        total = db.scalar(select(func.count()).select_from(stmt.subquery()))
        items = db.scalars(
            stmt.order_by(AuditLog.ts.desc(), AuditLog.id.desc())
            .offset((page - 1) * size)
            .limit(size)
        )
        actions = sorted(set(db.scalars(select(AuditLog.action).distinct())))
        return {
            "items": [audit_row(a) for a in items],
            "total": total,
            "page": page,
            "size": size,
            "actions": actions,
        }

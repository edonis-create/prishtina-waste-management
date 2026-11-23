"""Password hashing, server-side sessions, CSRF protection and role checks."""

import hashlib
import hmac
import os
import re
import secrets
import time
from collections import defaultdict, deque
from dataclasses import dataclass

from fastapi import Depends, HTTPException, Request
from sqlalchemy import delete, select

from . import config
from .db import transaction
from .models import AuthSession, User

SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}
_N, _R, _P = 2**14, 8, 1


def hash_password(password: str) -> str:
    salt = os.urandom(16)
    key = hashlib.scrypt(password.encode(), salt=salt, n=_N, r=_R, p=_P, dklen=32)
    return f"scrypt${_N}${_R}${_P}${salt.hex()}${key.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        _, n, r, p, salt, key = stored.split("$")
        expected = bytes.fromhex(key)
        actual = hashlib.scrypt(
            password.encode(),
            salt=bytes.fromhex(salt),
            n=int(n),
            r=int(r),
            p=int(p),
            dklen=len(expected),
        )
        return hmac.compare_digest(actual, expected)
    except (ValueError, TypeError):
        return False


# Equalizes response time for unknown accounts.
_DUMMY_HASH = hash_password(secrets.token_hex(8))


def burn_time(password: str):
    verify_password(password, _DUMMY_HASH)


def password_problem(password: str) -> str | None:
    if len(password) < 10:
        return "Password must be at least 10 characters."
    if len(password) > 128:
        return "Password must be at most 128 characters."
    if not re.search(r"[A-Za-z]", password) or not re.search(r"\d", password):
        return "Password must contain letters and numbers."
    return None


def token_id(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def client_ip(request) -> str:
    return (request.client.host if request.client else "") or ""


@dataclass(frozen=True)
class Principal:
    id: int
    email: str
    name: str
    role: str
    language: str
    must_change_password: bool
    session: str
    csrf: str

    def public(self):
        return {
            "id": self.id,
            "email": self.email,
            "name": self.name,
            "role": self.role,
            "language": self.language,
            "mustChangePassword": self.must_change_password,
        }


def principal(user: User, session: AuthSession) -> Principal:
    return Principal(
        id=user.id,
        email=user.email,
        name=user.name,
        role=user.role,
        language=user.language,
        must_change_password=user.must_change_password,
        session=session.id,
        csrf=session.csrf,
    )


def open_session(db, user: User, request, remember: bool):
    now = time.time()
    token = secrets.token_urlsafe(32)
    lifetime = config.REMEMBER_DAYS * 86400 if remember else config.SESSION_HOURS * 3600
    session = AuthSession(
        id=token_id(token),
        user_id=user.id,
        csrf=secrets.token_urlsafe(24),
        created_at=now,
        expires_at=now + lifetime,
        last_seen=now,
        ip=client_ip(request)[:64],
        user_agent=(request.headers.get("user-agent") or "")[:255],
    )
    db.add(session)
    # Expired sessions are swept opportunistically.
    db.execute(delete(AuthSession).where(AuthSession.expires_at < now))
    return token, session, lifetime


def resolve(db, token: str | None):
    if not token:
        return None
    session = db.get(AuthSession, token_id(token))
    now = time.time()
    if not session or session.expires_at < now:
        return None
    user = db.get(User, session.user_id)
    if not user or not user.active:
        return None
    if now - session.last_seen > 60:
        session.last_seen = now
    return principal(user, session)


def revoke_user_sessions(db, user_id: int, keep: str | None = None):
    q = delete(AuthSession).where(AuthSession.user_id == user_id)
    if keep:
        q = q.where(AuthSession.id != keep)
    db.execute(q)


def same_origin(request) -> bool:
    origin = request.headers.get("origin")
    if not origin:
        return True
    host = request.headers.get("host", "")
    return origin.split("://", 1)[-1] == host


async def current_user(request: Request) -> Principal:
    with transaction() as db:
        user = resolve(db, request.cookies.get(config.COOKIE_NAME))
    if not user:
        raise HTTPException(401, "Sign in to continue.")
    if request.method not in SAFE_METHODS:
        supplied = request.headers.get("x-csrf-token", "")
        if not hmac.compare_digest(supplied, user.csrf) or not same_origin(request):
            raise HTTPException(
                403, "Security token missing or invalid. Reload the page."
            )
    request.state.user = user
    return user


def require(*roles):
    async def check(user: Principal = Depends(current_user)) -> Principal:
        if user.role not in roles:
            raise HTTPException(403, "You do not have permission for this action.")
        return user

    return check


STAFF = ("admin", "dispatcher", "viewer")
OPERATORS = ("admin", "dispatcher")
EVERYONE = ("admin", "dispatcher", "viewer", "driver")


class Throttle:
    """In-process sliding window of failed sign-ins per client address."""

    def __init__(self, limit=20, window=600):
        self.limit, self.window = limit, window
        self.hits = defaultdict(deque)

    def blocked(self, key) -> bool:
        q = self.hits[key]
        now = time.time()
        while q and now - q[0] > self.window:
            q.popleft()
        return len(q) >= self.limit

    def hit(self, key):
        self.hits[key].append(time.time())

    def clear(self):
        self.hits.clear()


login_throttle = Throttle()


def lookup_user(db, email: str):
    return db.scalar(select(User).where(User.email == email.strip().lower()))

import asyncio
import time

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app import config, db
from app.models import Base, Message
from app.security import login_throttle
from app.seed import ensure_users, reset

PASSWORD = config.SEED_PASSWORD


@pytest.fixture
def factory(monkeypatch):
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )

    @event.listens_for(engine, "connect")
    def fk(conn, _):
        conn.execute("PRAGMA foreign_keys=ON")

    Base.metadata.create_all(engine)
    sessions = sessionmaker(engine, expire_on_commit=False)
    monkeypatch.setattr(db, "Session", sessions)
    monkeypatch.setattr(db, "engine", engine)
    monkeypatch.setattr(config, "HISTORY_DAYS", 2)
    login_throttle.clear()
    yield sessions
    engine.dispose()


@pytest.fixture
def city(factory):
    with factory.begin() as session:
        ensure_users(session)
        state = reset(session, days=2)
        yield session, state


@pytest.fixture
def app_client(factory, monkeypatch):
    from app import main

    from app.telemetry import ingest

    async def loopback():
        """Deliver due outbox messages in-process instead of through MQTT."""
        while True:
            with db.transaction() as session:
                for m in session.scalars(
                    select(Message).where(
                        Message.status == "pending", Message.due <= time.time()
                    )
                ).all():
                    ingest(session, m.payload)
            await asyncio.sleep(0.02)

    monkeypatch.setattr(main.broker, "start", lambda: None)
    monkeypatch.setattr(main.broker, "stop", lambda: None)
    monkeypatch.setattr(main.broker, "dispatch", loopback)
    with TestClient(main.app, base_url="http://testserver") as c:
        yield c


class Client:
    """A signed-in API client that sends the CSRF header automatically."""

    def __init__(self, http, csrf):
        self.http, self.csrf = http, csrf

    def get(self, url, **kw):
        return self.http.get(url, **kw)

    def _send(self, method, url, **kw):
        headers = {"X-CSRF-Token": self.csrf, **kw.pop("headers", {})}
        return self.http.request(method, url, headers=headers, **kw)

    def post(self, url, **kw):
        return self._send("POST", url, **kw)

    def patch(self, url, **kw):
        return self._send("PATCH", url, **kw)

    def put(self, url, **kw):
        return self._send("PUT", url, **kw)

    def delete(self, url, **kw):
        return self._send("DELETE", url, **kw)


@pytest.fixture
def login(app_client):
    def sign_in(email="admin@prishtina.local", password=PASSWORD):
        app_client.cookies.clear()
        r = app_client.post(
            "/api/auth/login", json={"email": email, "password": password}
        )
        assert r.status_code == 200, r.text
        return Client(app_client, r.json()["csrf"])

    return sign_in


def wait_for(check, timeout=3.0):
    end = time.time() + timeout
    while time.time() < end:
        if check():
            return True
        time.sleep(0.03)
    raise AssertionError("condition not met in time")

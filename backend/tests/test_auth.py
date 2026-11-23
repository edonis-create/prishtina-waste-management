from app import config
from app.security import hash_password, password_problem, verify_password
from conftest import PASSWORD


def test_password_hashing_and_policy():
    h = hash_password("Correct-horse-42")
    assert h.startswith("scrypt$") and verify_password("Correct-horse-42", h)
    assert not verify_password("wrong-password-1", h)
    assert not verify_password("x", "garbage")
    assert password_problem("short1")
    assert password_problem("onlyletterslong")
    assert password_problem("Prishtina2026!") is None


def test_unauthenticated_requests_are_rejected(app_client):
    assert app_client.get("/api/health").status_code == 200
    for url in ("/api/live", "/api/containers", "/api/alerts", "/api/reports/overview"):
        assert app_client.get(url).status_code == 401
    assert app_client.post("/api/dispatch/plan", json={}).status_code == 401


def test_login_session_csrf_and_logout(app_client, login):
    bad = app_client.post(
        "/api/auth/login", json={"email": "admin@prishtina.local", "password": "nope"}
    )
    assert bad.status_code == 401
    unknown = app_client.post(
        "/api/auth/login", json={"email": "ghost@prishtina.local", "password": "x"}
    )
    assert unknown.status_code == 401 and unknown.json() == bad.json()

    c = login()
    me = c.get("/api/auth/me").json()
    assert me["user"]["role"] == "admin" and me["csrf"] == c.csrf
    cookie = app_client.cookies.get(config.COOKIE_NAME)
    assert cookie and len(cookie) > 30

    # A state-changing request without the CSRF header is refused.
    no_csrf = app_client.patch("/api/auth/me", json={"language": "sq"})
    assert no_csrf.status_code == 403
    cross = c.patch(
        "/api/auth/me", json={"language": "sq"}, headers={"Origin": "http://evil.test"}
    )
    assert cross.status_code == 403
    ok = c.patch("/api/auth/me", json={"language": "sq"})
    assert ok.status_code == 200 and ok.json()["user"]["language"] == "sq"

    assert c.post("/api/auth/logout").status_code == 200
    app_client.cookies.clear()
    app_client.cookies.set(config.COOKIE_NAME, cookie)
    assert app_client.get("/api/auth/me").status_code == 401


def test_lockout_after_repeated_failures(app_client, login):
    for _ in range(config.MAX_FAILED_LOGINS):
        r = app_client.post(
            "/api/auth/login",
            json={"email": "viewer@prishtina.local", "password": "bad-guess-1"},
        )
        assert r.status_code == 401
    locked = app_client.post(
        "/api/auth/login",
        json={"email": "viewer@prishtina.local", "password": PASSWORD},
    )
    assert locked.status_code == 423
    admin = login()
    viewer = next(u for u in admin.get("/api/users").json() if u["role"] == "viewer")
    assert viewer["locked"]
    assert admin.post(f"/api/users/{viewer['id']}/unlock").status_code == 200
    login("viewer@prishtina.local")


def test_password_change_revokes_other_sessions(app_client, login):
    first = login("dispatcher@prishtina.local")
    first_cookie = app_client.cookies.get(config.COOKIE_NAME)
    second = login("dispatcher@prishtina.local")
    weak = second.post("/api/auth/password", json={"current": PASSWORD, "new": "short"})
    assert weak.status_code == 422
    wrong = second.post(
        "/api/auth/password", json={"current": "nope", "new": "BrandNew-Pass-99"}
    )
    assert wrong.status_code == 400
    assert (
        second.post(
            "/api/auth/password", json={"current": PASSWORD, "new": "BrandNew-Pass-99"}
        ).status_code
        == 200
    )
    assert second.get("/api/auth/me").status_code == 200
    app_client.cookies.clear()
    app_client.cookies.set(config.COOKIE_NAME, first_cookie)
    assert first.get("/api/auth/me").status_code == 401
    login("dispatcher@prishtina.local", "BrandNew-Pass-99")


def test_role_permissions(login):
    viewer = login("viewer@prishtina.local")
    assert viewer.get("/api/live").status_code == 200
    assert viewer.get("/api/reports/overview").status_code == 200
    assert viewer.post("/api/dispatch/plan", json={"threshold": 80}).status_code == 403
    assert viewer.get("/api/users").status_code == 403
    assert viewer.get("/api/admin/simulation").status_code == 403
    assert viewer.get("/api/exports/audit.csv").status_code == 403

    driver = login("driver1@prishtina.local")
    assert driver.get("/api/driver/assignment").status_code == 200
    assert driver.get("/api/reports/overview").status_code == 403
    assert driver.get("/api/alerts").status_code == 403
    assert (
        driver.post(
            "/api/vehicles/TRK-01/command", json={"action": "start"}
        ).status_code
        == 403
    )

    dispatcher = login("dispatcher@prishtina.local")
    assert dispatcher.get("/api/driver/assignment").status_code == 403
    assert (
        dispatcher.post("/api/dispatch/plan", json={"threshold": 60}).status_code == 200
    )
    assert dispatcher.post("/api/containers", json={}).status_code == 403
    assert dispatcher.get("/api/audit").status_code == 403


def test_user_administration_and_audit(login):
    admin = login()
    created = admin.post(
        "/api/users",
        json={
            "email": "New.Driver@Prishtina.local",
            "name": "New Driver",
            "role": "driver",
            "password": "Temporary-Pass-1",
        },
    )
    assert created.status_code == 201
    user = created.json()
    assert user["email"] == "new.driver@prishtina.local" and user["mustChangePassword"]
    dup = admin.post(
        "/api/users",
        json={
            "email": "new.driver@prishtina.local",
            "name": "X Y",
            "role": "viewer",
            "password": "Temporary-Pass-1",
        },
    )
    assert dup.status_code == 409

    me = next(u for u in admin.get("/api/users").json() if u["role"] == "admin")
    assert (
        admin.patch(f"/api/users/{me['id']}", json={"active": False}).status_code == 409
    )
    assert (
        admin.patch(f"/api/users/{me['id']}", json={"role": "viewer"}).status_code
        == 409
    )

    assert (
        admin.patch(f"/api/users/{user['id']}", json={"active": False}).status_code
        == 200
    )
    login_fail = admin.http.post(
        "/api/auth/login",
        json={"email": "new.driver@prishtina.local", "password": "Temporary-Pass-1"},
    )
    assert login_fail.status_code == 401

    admin = login()
    log = admin.get("/api/audit").json()
    actions = {i["action"] for i in log["items"]}
    assert {"user.create", "user.update", "auth.login", "auth.login_failed"} <= actions
    filtered = admin.get("/api/audit", params={"action": "user."}).json()
    assert filtered["total"] >= 2 and all(
        i["action"].startswith("user.") for i in filtered["items"]
    )

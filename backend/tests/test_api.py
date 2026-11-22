import pytest
from fastapi.testclient import TestClient
from app import main


@pytest.fixture
def client(factory, monkeypatch):
    monkeypatch.setattr(main.broker, "start", lambda: None)
    monkeypatch.setattr(main.broker, "stop", lambda: None)
    with TestClient(main.app) as c:
        yield c


def test_rest_websocket_validations_and_controls(client):
    s = client.get("/api/state").json()
    assert len(s["bins"]) == 60 and len(s["areas"]) == 8
    assert (
        client.get("/docs").status_code == 200
        and client.get("/api-assets/swagger-ui.css").status_code == 200
    )
    assert client.post("/api/network/profile", json={"name": "7G"}).status_code == 422
    assert client.get("/api/containers/PR-001/history").json()
    assert client.get("/api/containers/nope/history").status_code == 404
    assert client.post("/api/simulation", json={"action": "pause"}).is_success
    with client.websocket_connect("/ws") as ws:
        assert not ws.receive_json()["session"]["running"]
    a = next(a for a in s["alerts"] if a["status"] == "Open")
    assert client.post(f"/api/alerts/{a['id']}/acknowledge").is_success
    assert any(
        i["status"] == "Acknowledged" for i in client.get("/api/state").json()["alerts"]
    )
    assert (
        client.post("/api/routes/optimize", json={"threshold": 100}).status_code == 409
    )
    assert (
        client.post("/api/network/compare", json={"seed": 2026, "count": 100}).json()[
            "count"
        ]
        == 100
    )


def test_demo_owns_controls_and_restarts(client):
    assert client.post("/api/demo", json={"action": "start"}).is_success
    assert client.post("/api/simulation", json={"action": "reset"}).status_code == 409
    assert client.post("/api/demo", json={"action": "pause"}).is_success
    a = client.get("/api/state").json()["session"]
    assert not a["running"] and a["demo"]["paused"]
    assert client.post("/api/demo", json={"action": "start"}).is_success
    b = client.get("/api/state").json()["session"]
    assert b["epoch"] != a["epoch"] and b["demo"]["stage"] == 0
    assert client.post("/api/demo", json={"action": "end"}).is_success

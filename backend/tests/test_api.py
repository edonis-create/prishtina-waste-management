import csv
import io
import time

import pytest
from starlette.websockets import WebSocketDisconnect

from conftest import wait_for


def override(admin, ids, value):
    for b in ids:
        r = admin.post(
            f"/api/admin/sensors/{b}", json={"action": "override", "value": value}
        )
        assert r.status_code == 200, r.text
    for b in ids:
        wait_for(lambda: admin.get(f"/api/containers/{b}").json()["fill"] == value)


def test_live_snapshot_and_websocket_require_session(app_client, login):
    with pytest.raises(WebSocketDisconnect) as denied:
        with app_client.websocket_connect("/ws") as ws:
            ws.receive_json()
    assert denied.value.code == 4401
    c = login("viewer@prishtina.local")
    live = c.get("/api/live").json()
    assert len(live["bins"]) == 60 and len(live["areas"]) == 8
    assert live["sim"]["profile"] == "5G SA" and live["vehicles"][0]["driver"]["name"]
    with app_client.websocket_connect("/ws") as ws:
        frame = ws.receive_json()
        assert frame["sim"]["running"] and "network" in frame
    assert app_client.get("/docs").status_code == 200
    assert app_client.get("/api-assets/swagger-ui.css").status_code == 200


def test_container_and_vehicle_management(login):
    admin = login()
    new = admin.post(
        "/api/containers",
        json={
            "address": "Rr. Agim Ramadani 15",
            "area": "Qendra",
            "lat": 42.6611,
            "lon": 21.1622,
            "capacity": 1100,
            "waste_type": "recycling",
        },
    )
    assert new.status_code == 201 and new.json()["id"] == "PR-061"
    bad = admin.post(
        "/api/containers",
        json={
            "address": "Far away",
            "area": "Qendra",
            "lat": 41.0,
            "lon": 21.16,
            "capacity": 1100,
        },
    )
    assert bad.status_code == 422
    assert (
        admin.post(
            "/api/containers",
            json={
                "address": "X",
                "area": "Nowhere",
                "lat": 42.66,
                "lon": 21.16,
                "capacity": 1100,
            },
        ).status_code
        == 422
    )
    edit = admin.patch(
        "/api/containers/PR-061", json={"status": "maintenance", "capacity": 770}
    )
    assert edit.status_code == 200 and edit.json()["capacity"] == 770
    battery = admin.post("/api/containers/PR-023/replace-battery")
    assert battery.json()["battery"] == 100
    retired = admin.patch("/api/containers/PR-061", json={"status": "retired"})
    assert retired.status_code == 200
    listed = {b["id"] for b in admin.get("/api/containers").json()}
    assert "PR-061" not in listed and len(listed) == 60
    assert "PR-061" in {
        b["id"] for b in admin.get("/api/containers", params={"status": "all"}).json()
    }
    found = admin.get("/api/containers", params={"q": "pika 01"}).json()
    assert found and all("Pika 01" in b["address"] for b in found)
    detail = admin.get("/api/containers/PR-001").json()
    assert detail["id"] == "PR-001" and "week" in detail
    history = admin.get("/api/containers/PR-001/history", params={"hours": 48}).json()
    assert len(history) > 20 and history[0]["ts"] < history[-1]["ts"]

    users = admin.get("/api/users").json()
    spare = admin.post(
        "/api/users",
        json={
            "email": "driver4@prishtina.local",
            "name": "Spare Driver",
            "role": "driver",
            "password": "Temporary-Pass-1",
        },
    ).json()
    truck = admin.post(
        "/api/vehicles",
        json={
            "plate": "01-999-zz",
            "model": "Iveco Eurocargo",
            "capacity": 6000,
            "driver_id": spare["id"],
        },
    )
    assert truck.status_code == 201
    t = truck.json()
    assert (
        t["id"] == "TRK-04"
        and t["plate"] == "01-999-ZZ"
        and t["driver"]["id"] == spare["id"]
    )
    taken = next(u for u in users if u["vehicle"] == "TRK-01")
    clash = admin.patch("/api/vehicles/TRK-04", json={"driver_id": taken["id"]})
    assert clash.status_code == 409
    assert (
        admin.patch("/api/vehicles/TRK-04", json={"driver_id": None}).json()["driver"]
        is None
    )
    assert (
        admin.patch("/api/vehicles/TRK-04", json={"plate": "01-245-AB"}).status_code
        == 409
    )
    vehicles = admin.get("/api/vehicles").json()
    assert len(vehicles) == 4


def test_dispatch_flow_alerts_and_route_history(login):
    admin = login()
    sim = admin.patch("/api/admin/simulation", json={"running": False})
    assert sim.status_code == 200 and sim.json()["running"] is False
    override(admin, ("PR-005", "PR-006", "PR-007"), 95)
    d = login("dispatcher@prishtina.local")
    plan = d.post("/api/dispatch/plan", json={"threshold": 50, "approximate": True})
    assert plan.status_code == 200, plan.text
    routes = plan.json()["routes"]
    assigned = d.post("/api/dispatch/assign", json={"vehicles": [routes[0]["vehicle"]]})
    assert assigned.status_code == 200
    again = d.post("/api/dispatch/assign", json={"vehicles": [routes[0]["vehicle"]]})
    assert again.status_code == 409
    vid = routes[0]["vehicle"]
    assert (
        d.post(f"/api/vehicles/{vid}/command", json={"action": "start"}).status_code
        == 200
    )
    assert (
        d.post(f"/api/vehicles/{vid}/command", json={"action": "start"}).status_code
        == 409
    )
    active = d.get("/api/routes", params={"status": "active"}).json()
    assert active["total"] == 1 and active["items"][0]["vehicle"] == vid
    detail = d.get(f"/api/routes/{active['items'][0]['id']}").json()
    assert (
        len(detail["stopList"]) == len(routes[0]["stops"])
        and detail["createdBy"] == "Drita Berisha"
    )
    history = d.get("/api/routes", params={"status": "completed"}).json()
    assert history["total"] >= 1
    assert (
        d.post(f"/api/vehicles/{vid}/command", json={"action": "cancel"}).status_code
        == 200
    )

    page = d.get("/api/alerts", params={"status": "open", "size": 5}).json()
    assert page["total"] >= 1 and len(page["items"]) <= 5
    first = page["items"][0]
    assert (
        d.post(
            f"/api/alerts/{first['id']}/acknowledge", json={"note": "Crew informed"}
        ).status_code
        == 200
    )
    assert d.post(f"/api/alerts/{first['id']}/acknowledge").status_code == 409
    a = d.get("/api/alerts", params={"q": first["device"]}).json()["items"]
    acked = next(x for x in a if x["id"] == first["id"])
    assert acked["status"] == "acknowledged" and acked["ackBy"] == "Drita Berisha"
    assert (
        d.post(f"/api/alerts/{first['id']}/resolve", json={"note": "Done"}).status_code
        == 200
    )
    ids = [
        x["id"] for x in d.get("/api/alerts", params={"status": "open"}).json()["items"]
    ]
    bulk = d.post("/api/alerts/acknowledge", json={"ids": ids})
    assert bulk.json()["acknowledged"] == len(ids)


def test_driver_view_skip_and_field_report(login):
    admin = login()
    admin.patch("/api/admin/simulation", json={"running": False})
    override(admin, ("PR-009", "PR-010", "PR-011", "PR-012"), 97)
    plan = admin.post(
        "/api/dispatch/plan",
        json={"threshold": 90, "approximate": True, "vehicles": ["TRK-01"]},
    )
    assert plan.status_code == 200, plan.text
    assert (
        admin.post("/api/dispatch/assign", json={"vehicles": ["TRK-01"]}).status_code
        == 200
    )
    driver = login("driver1@prishtina.local")
    mine = driver.get("/api/driver/assignment").json()
    assert mine["vehicle"]["id"] == "TRK-01" and mine["route"]["stops"]
    started = driver.post("/api/driver/route", json={"action": "start"}).json()
    assert (
        started["vehicle"]["status"] == "collecting"
        and started["route"]["eta"] > time.time()
    )
    stop = started["route"]["stops"][-1]
    skipped = driver.post(
        f"/api/driver/stops/{stop['id']}/skip", json={"reason": "Access blocked"}
    )
    assert skipped.status_code == 200
    assert skipped.json()["route"]["stops"][-1]["status"] == "skipped"
    other = login("driver2@prishtina.local")
    assert (
        other.post(
            f"/api/driver/stops/{stop['id']}/skip", json={"reason": "x y"}
        ).status_code
        == 404
    )
    issue = other.post(
        "/api/driver/issues",
        json={
            "device": "PR-020",
            "category": "Damaged container",
            "note": "Lid broken",
        },
    )
    assert issue.status_code == 201
    d = login("dispatcher@prishtina.local")
    field = d.get("/api/alerts", params={"source": "field"}).json()["items"]
    assert (
        field[0]["category"] == "Damaged container"
        and field[0]["createdBy"] == "Valon Kelmendi"
    )


def test_admin_console_network_and_reset(login):
    admin = login()
    status = admin.get("/api/admin/simulation").json()
    assert status["profile"] == "5G SA" and status["counts"]["readings"] > 0
    edited = admin.put(
        "/api/admin/network/profiles/4G LTE",
        json={
            "settings": {"latency": 60, "jitter": 10, "loss": 2, "throughput": 4},
            "activate": True,
        },
    ).json()
    assert (
        edited["profile"] == "4G LTE" and edited["profiles"]["4G LTE"]["latency"] == 60
    )
    restored = admin.put(
        "/api/admin/network/profiles/4G LTE", json={"restore_default": True}
    ).json()
    assert restored["profiles"]["4G LTE"]["latency"] == 42
    assert admin.put("/api/admin/network/profiles/7G", json={}).status_code == 404
    bench = admin.post(
        "/api/admin/network/benchmark",
        json={"count": 120, "profiles": ["5G SA", "4G LTE"]},
    )
    assert set(bench.json()["results"]) == {"5G SA", "4G LTE"}
    assert (
        admin.post(
            "/api/admin/sensors/PR-001", json={"action": "emergency"}
        ).status_code
        == 200
    )
    assert (
        admin.post(
            "/api/admin/sensors/PR-015", json={"action": "emergency"}
        ).status_code
        == 409
    )
    assert (
        admin.post("/api/admin/dataset/reset", json={"confirm": "yes"}).status_code
        == 422
    )
    r = admin.post(
        "/api/admin/dataset/reset", json={"confirm": "RESET", "history_days": 1}
    )
    assert r.status_code == 200
    assert admin.get("/api/auth/me").status_code == 200
    assert admin.get("/api/admin/simulation").json()["profile"] == "5G SA"


def test_reports_and_csv_exports(login):
    c = login("viewer@prishtina.local")
    now = time.time()
    r = c.get(
        "/api/reports/overview", params={"from": now - 2 * 86400, "to": now}
    ).json()
    k = r["kpis"]
    assert r["period"]["bucket"] == 3600 and len(r["series"]) >= 47
    assert k["messages"] > 0 and k["collections"] > 0 and 0 < k["success"] <= 100
    assert k["latency"] > 0 and r["areas"] and r["vehicles"]
    assert sum(s["collections"] for s in r["series"]) == k["collections"]
    long = c.get(
        "/api/reports/overview", params={"from": now - 30 * 86400, "to": now}
    ).json()
    assert long["period"]["bucket"] == 86400
    assert (
        c.get("/api/reports/overview", params={"from": now, "to": now - 1}).status_code
        == 422
    )
    for name in (
        "collections",
        "readings",
        "alerts",
        "network",
        "routes",
        "containers",
        "vehicles",
    ):
        resp = c.get(
            f"/api/exports/{name}.csv", params={"from": now - 2 * 86400, "to": now}
        )
        assert (
            resp.status_code == 200
            and "attachment" in resp.headers["content-disposition"]
        )
        rows = list(csv.reader(io.StringIO(resp.text.lstrip("﻿"))))
        assert len(rows) >= 2, name
    assert c.get("/api/exports/secrets.csv").status_code == 404
    admin = login()
    audit = admin.get("/api/exports/audit.csv")
    assert audit.status_code == 200 and "export.csv" in audit.text

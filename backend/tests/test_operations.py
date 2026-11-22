import time

import pytest
from sqlalchemy import func, select
from app import fleet
from app.analytics import snapshot
from app.models import (
    Alert,
    Collection,
    Container,
    Message,
    Reading,
    SessionState,
    Stop,
    Vehicle,
)
from app.roads import metres
from app.routing import optimize
from app.seed import reset
from app.simulation import sensor_action, step
from app.telemetry import generate, ingest


def count(db, model):
    return db.scalar(select(func.count()).select_from(model))


def test_seeded_inventory_and_reset_isolates_inflight(city):
    db, s = city
    first = [
        (b.id, b.fill, b.lat, b.lon)
        for b in db.scalars(select(Container).order_by(Container.id))
    ]
    step(db, s)
    m = db.scalars(select(Message).where(Message.status == "pending")).first()
    old = m.payload.copy()
    epoch = s.epoch
    fresh = reset(db)
    assert fresh.epoch != epoch and not ingest(db, old)
    assert first == [
        (b.id, b.fill, b.lat, b.lon)
        for b in db.scalars(select(Container).order_by(Container.id))
    ]
    assert len(first) == 60 and count(db, Vehicle) == 3 and count(db, Message) == 0


def test_live_delivery_idempotency_alert_delay_and_quarantine(city):
    db, s = city
    b = db.get(Container, "PR-001")
    start = time.time() - 0.5
    before = count(db, Reading)
    m = generate(db, s, b, 501, 100, 15, 17, start)
    db.flush()
    assert ingest(db, m.payload, start + 0.3)
    assert not ingest(db, m.payload)
    assert count(db, Reading) == before + 1 and b.fill == 100
    assert m.stale and m.e2e >= 490 and m.alert_delay == m.e2e
    categories = set(
        db.scalars(select(Alert.category).where(Alert.device == b.id, Alert.active))
    )
    assert {"Low battery", "Overflow", "Delayed telemetry"} <= categories
    bad = generate(db, s, b, 601, 140, 80, 23)
    db.flush()
    assert ingest(db, bad.payload)
    assert b.fill == 100
    assert db.scalar(select(Reading).order_by(Reading.id.desc())).valid is False


def test_disconnect_restore_and_out_of_order(city):
    db, s = city
    b = db.get(Container, "PR-001")
    sensor_action(db, s, b.id, "disconnect")
    with pytest.raises(ValueError):
        sensor_action(db, s, b.id, "emergency")
    sensor_action(db, s, b.id, "restore")
    for seq, fill in [(200, 88), (100, 40)]:
        m = generate(db, s, b, seq, fill, 88, 19)
        db.flush()
        assert ingest(db, m.payload)
    assert b.fill == 88 and m.stale
    offline = db.scalar(
        select(Alert).where(Alert.device == b.id, Alert.category == "Sensor offline")
    )
    assert offline.status == "Resolved"


@pytest.mark.parametrize("approx", [False, True])
def test_routing_is_capacity_feasible_with_common_served_set(city, approx):
    db, s = city
    plan = optimize(db, s, 35, approx)
    all_stops = [i for r in plan["routes"] for i in r["stops"]]
    assert len(all_stops) == len(set(all_stops)) == plan["count"]
    assert plan["optimized"] <= plan["baseline"] and plan["baseline"] > 0
    assert len(plan["skipped"]) > 0
    for r in plan["routes"]:
        assert sum(r["demands"]) <= db.get(Vehicle, r["vehicle"]).capacity
        assert sum(r["lengths"]) == r["distance"]
        assert len(r["legs"]) == len(r["stops"]) + 1
    assert ("Approximate" if approx else "OSM") in plan["model"]


def test_fleet_moves_pauses_collects_and_returns(city):
    db, s = city
    plan = optimize(db, s, 80, True)
    r = plan["routes"][0]
    v = db.get(Vehicle, r["vehicle"])
    fleet.command(db, s, v.id, "assign")
    fleet.command(db, s, v.id, "start")
    before = v.lat, v.lon
    fleet.advance(db, s, 1)
    assert 0 < metres(before, (v.lat, v.lon)) <= 8
    fleet.command(db, s, v.id, "pause")
    paused = v.lat, v.lon
    fleet.advance(db, s, 50)
    assert paused == (v.lat, v.lon)
    fleet.command(db, s, v.id, "resume")
    fleet.advance(db, s, r["lengths"][0] / 7 + 1)
    b = db.get(Container, r["stops"][0])
    assert b.fill < 1 and v.load <= v.capacity and v.completed == 1
    assert db.scalar(select(Collection).where(Collection.device == b.id)).litres > 0
    fleet.advance(db, s, 20000)
    assert (
        v.status == "Complete"
        and v.load == 0
        and count(db, Collection) == len(r["stops"])
    )
    assert all(st.done for st in db.scalars(select(Stop)))
    fleet.command(db, s, v.id, "reset")
    assert v.status == "Ready"


def test_state_persists_across_transactions(factory):
    with factory.begin() as db:
        s = reset(db)
        s.speed = 60
        sensor_action(db, s, "PR-001", "disconnect")
    with factory.begin() as db:
        assert db.get(SessionState, 1).speed == 60
        assert not db.get(Container, "PR-001").online
        assert snapshot(db, False)["openAlerts"] > 0

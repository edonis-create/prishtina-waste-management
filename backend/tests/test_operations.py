import time

import pytest
from sqlalchemy import func, select

from app import fleet
from app.live import snapshot
from app.models import (
    Alert,
    Collection,
    Container,
    Message,
    Reading,
    Route,
    SimState,
    Stop,
    User,
    Vehicle,
)
from app.roads import metres
from app.routing import optimize
from app.seed import reset
from app.simulation import sensor_action, step
from app.telemetry import generate, ingest


def count(db, model, *where):
    q = select(func.count()).select_from(model)
    for w in where:
        q = q.where(w)
    return db.scalar(q)


def test_seed_creates_assets_accounts_and_consistent_history(city):
    db, s = city
    assert count(db, Container) == 60 and count(db, Vehicle) == 3
    assert count(db, User) == 6
    assert {v.driver_id is not None for v in db.scalars(select(Vehicle))} == {True}
    now = time.time()
    # About two days of hourly reports for 60 sensors, minus drops and outages.
    assert 2000 < count(db, Reading) < 3200
    assert count(db, Message) >= count(db, Reading) - count(db, Collection)
    assert db.scalar(select(func.max(Reading.ts))) <= now
    assert count(db, Route, Route.status == "completed") >= 1
    assert count(db, Collection) > 0
    for r in db.scalars(select(Route)):
        assert r.completed_at > r.started_at and r.distance > 0
        litres = db.scalar(
            select(func.sum(Collection.litres)).where(Collection.route == r.id)
        )
        assert litres == r.litres
    # Alerts that were resolved happened in order; some remain active now.
    for a in db.scalars(select(Alert).where(Alert.status == "resolved")):
        assert a.resolved_at >= a.ts
    assert count(db, Alert, Alert.active.is_(True)) > 0
    offline = [
        b.id for b in db.scalars(select(Container).where(Container.online.is_(False)))
    ]
    assert {"PR-015", "PR-044"} <= set(offline)


def test_reset_is_deterministic_and_rejects_inflight(city):
    db, s = city
    first = [
        (b.id, b.lat, b.lon, b.capacity)
        for b in db.scalars(select(Container).order_by(Container.id))
    ]
    b = db.get(Container, "PR-001")
    m = generate(db, s, b, 50, 15, 17)
    db.flush()
    old, epoch = m.payload.copy(), s.epoch
    fresh = reset(db, days=0)
    assert fresh.epoch != epoch and not ingest(db, old)
    assert first == [
        (b.id, b.lat, b.lon, b.capacity)
        for b in db.scalars(select(Container).order_by(Container.id))
    ]
    assert count(db, Message) == 0 and count(db, User) == 6


def test_live_delivery_idempotency_alert_delay_and_quarantine(city):
    db, s = city
    b = db.get(Container, "PR-001")
    b.battery = 15
    start = time.time() - 0.5
    before = count(db, Reading)
    m = generate(db, s, b, 100, 15, 17, start)
    db.flush()
    assert ingest(db, m.payload, start + 0.3)
    assert not ingest(db, m.payload)
    assert count(db, Reading) == before + 1 and b.fill == 100
    assert m.stale and m.e2e >= 490 and m.alert_delay == m.e2e
    categories = set(
        db.scalars(select(Alert.category).where(Alert.device == b.id, Alert.active))
    )
    assert {"Low battery", "Overflow", "Delayed telemetry"} <= categories
    bad = generate(db, s, b, 140, 80, 23)
    db.flush()
    assert ingest(db, bad.payload)
    assert b.fill == 100
    assert db.scalar(select(Reading).order_by(Reading.id.desc())).valid is False


def test_disconnect_restore_and_out_of_order(city):
    db, s = city
    b = db.get(Container, "PR-002")
    sensor_action(db, s, b.id, "disconnect")
    with pytest.raises(ValueError):
        sensor_action(db, s, b.id, "emergency")
    sensor_action(db, s, b.id, "restore")
    newer = generate(db, s, b, 88, 88, 19)
    db.flush()
    assert ingest(db, newer.payload)
    late = generate(db, s, b, 40, 88, 19)
    db.flush()
    # Simulate reordering: the late message carries an older sequence number.
    b.last_seq = late.seq + 1
    assert ingest(db, late.payload)
    assert b.fill == 88 and late.stale
    offline = db.scalars(
        select(Alert).where(Alert.device == b.id, Alert.category == "Sensor offline")
    ).all()
    assert offline[-1].status == "resolved"


def test_simulation_step_uses_real_time_and_acceleration(city):
    db, s = city
    now = time.time()
    s.last_tick, s.acceleration = now - 1, 3600
    b = db.get(Container, "PR-003")
    physical, battery = b.physical, b.battery
    for x in db.scalars(select(Container)):
        x.next_report = now + 999
    b.next_report = now - 1
    seq = s.seq
    step(db, s, now)
    assert s.clock == now and s.seq == seq + 1
    # One real second at 3600x is one simulated hour of deposition.
    assert 0.5 < b.physical - physical < 3.5 or b.physical == 100
    assert b.battery < battery
    msg = db.get(Message, s.seq)
    assert msg.device == b.id and abs(msg.generated - now) < 1e-6
    s.running = False
    before = b.physical
    step(db, s, now + 1)
    assert b.physical == before
    # Long gaps (backend stopped) are capped instead of jumping ahead.
    s.running, s.acceleration = True, 1
    s.last_tick = now - 86400
    step(db, s, now + 2)
    assert 0 <= b.physical - before < 0.05


@pytest.mark.parametrize("approx", [False, True])
def test_routing_is_capacity_feasible_with_common_served_set(city, approx):
    db, s = city
    for b in db.scalars(select(Container).where(Container.online)):
        b.fill = max(b.fill, 40)
    plan = optimize(db, s, 35, approx)
    all_stops = [i for r in plan["routes"] for i in r["stops"]]
    assert len(all_stops) == len(set(all_stops)) == plan["count"]
    assert plan["optimized"] <= plan["baseline"] and plan["baseline"] > 0
    assert len(plan["skipped"]) > 0
    for r in plan["routes"]:
        assert sum(r["demands"]) <= db.get(Vehicle, r["vehicle"]).capacity
        assert sum(r["lengths"]) == r["distance"]
        assert len(r["legs"]) == len(r["stops"]) + 1
        assert r["assigned"] is False
    assert ("Approximate" if approx else "OSM") in plan["model"]


def test_fleet_lifecycle_collects_skips_and_records_history(city):
    db, s = city
    for b in db.scalars(select(Container).where(Container.online)):
        b.fill = b.physical = max(b.fill, 85)
    plan = optimize(db, s, 80, True)
    r = plan["routes"][0]
    v = db.get(Vehicle, r["vehicle"])
    route = fleet.command(db, s, v.id, "assign")
    assert v.status == "assigned" and route.status == "active"
    with pytest.raises(ValueError):
        fleet.command(db, s, v.id, "assign")
    # A reserved container is excluded from later plans.
    replan = optimize(db, s, 80, True)
    assert not set(r["stops"]) & {i for x in replan["routes"] for i in x["stops"]}
    fleet.command(db, s, v.id, "start")
    assert route.started_at == s.clock
    before = v.lat, v.lon
    fleet.advance(db, s, 1)
    assert 0 < metres(before, (v.lat, v.lon)) <= 8
    fleet.command(db, s, v.id, "pause")
    paused = v.lat, v.lon
    fleet.advance(db, s, 50)
    assert paused == (v.lat, v.lon)
    fleet.command(db, s, v.id, "resume")
    stops = db.scalars(
        select(Stop).where(Stop.route == route.id).order_by(Stop.position)
    ).all()
    if len(stops) > 1:
        fleet.skip(db, s, stops[1], "Blocked by parked car")
    fleet.advance(db, s, r["lengths"][0] / 7 + 1)
    b = db.get(Container, r["stops"][0])
    assert b.fill < 1 and v.load <= v.capacity
    assert db.scalar(select(Collection).where(Collection.route == route.id)).litres > 0
    fleet.advance(db, s, 20000)
    assert v.status == "available" and v.load == 0
    assert route.status == "completed" and route.completed_at is not None
    statuses = [st.status for st in stops]
    assert "pending" not in statuses
    if len(stops) > 1:
        assert statuses[1] == "skipped"
    assert route.litres == db.scalar(
        select(func.sum(Collection.litres)).where(Collection.route == route.id)
    )
    assert count(db, Collection, Collection.route == route.id) == statuses.count(
        "collected"
    )


def test_cancel_returns_vehicle_and_releases_stops(city):
    db, s = city
    for b in db.scalars(select(Container).where(Container.online)):
        b.fill = max(b.fill, 85)
    plan = optimize(db, s, 80, True)
    vid = plan["routes"][0]["vehicle"]
    route = fleet.command(db, s, vid, "assign")
    fleet.command(db, s, vid, "start")
    fleet.advance(db, s, 30)
    fleet.command(db, s, vid, "cancel")
    v = db.get(Vehicle, vid)
    assert v.status == "available" and route.status == "cancelled"
    assert all(
        st.status != "pending"
        for st in db.scalars(select(Stop).where(Stop.route == route.id))
    )
    with pytest.raises(ValueError):
        fleet.command(db, s, vid, "cancel")


def test_state_persists_across_transactions(factory):
    with factory.begin() as db:
        s = reset(db, days=0)
        s.acceleration = 60
        sensor_action(db, s, "PR-001", "disconnect")
    with factory.begin() as db:
        assert db.get(SimState, 1).acceleration == 60
        assert not db.get(Container, "PR-001").online
        snap = snapshot(db, False)
        assert snap["alerts"]["open"] > 0 and len(snap["bins"]) == 60
        assert snap["network"]["window"] == 900

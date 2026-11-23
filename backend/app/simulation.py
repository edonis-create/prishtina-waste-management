"""Background simulation tick on wall-clock time.

Timestamps are always real. `acceleration` speeds up physical processes only:
waste deposition, battery drain, vehicle driving and service time.
"""

import random
import time

from sqlalchemy import select

from simulator.sensors import deposit, drain, local_hour, temperature
from .alerts import flag
from .fleet import advance
from .models import Container
from .telemetry import generate

_rng = random.Random()
OFFLINE_RATE = 0.00003  # per sensor per real second
MAX_GAP = 5.0  # seconds; longer gaps (backend stopped) pause the world


def sensor_action(db, state, id, action, value=None, now=None):
    now = time.time() if now is None else now
    b = db.get(Container, id)
    if not b or b.status == "retired":
        raise ValueError("Unknown container.")
    if action in ("disconnect", "restore"):
        b.online = action == "restore"
        b.reconnect = None
        flag(db, b.id, "Sensor offline", not b.online, now)
        return None
    if not b.online:
        raise ValueError("Restore sensor connectivity before transmitting.")
    if action == "anomaly":
        fill = 137
    else:
        fill = 100 if action == "emergency" else value
        if fill is None:
            raise ValueError("Supply a fill percentage for this override.")
        b.physical = fill
    b.next_report = now + state.report_interval
    return generate(db, state, b, fill, b.battery, b.temp, now)


def step(db, state, now=None):
    now = time.time() if now is None else now
    dt = (
        0.0
        if state.last_tick is None
        else max(0.0, min(MAX_GAP, now - state.last_tick))
    )
    state.last_tick = now
    state.clock = now
    if not state.running or dt == 0:
        return
    effective = dt * state.acceleration
    hour = local_hour(now)
    bins = db.scalars(
        select(Container).where(Container.status != "retired").order_by(Container.id)
    ).all()
    for b in bins:
        if b.status == "active":
            b.physical = min(
                100.0, b.physical + deposit(b.fill_rate, hour, effective, _rng)
            )
        b.battery = drain(b.battery, effective)
        if b.status != "active":
            continue
        if b.online and _rng.random() < OFFLINE_RATE * dt:
            b.online, b.reconnect = False, now + _rng.uniform(60, 300)
            flag(db, b.id, "Sensor offline", True, now)
        if not b.online and b.reconnect and now >= b.reconnect:
            b.online, b.reconnect = True, None
            flag(db, b.id, "Sensor offline", False, now)
        if not b.online or b.next_report > now:
            continue
        b.next_report = now + state.report_interval * _rng.uniform(0.85, 1.15)
        b.battery = drain(b.battery, 0, transmissions=1)
        generate(db, state, b, b.physical, b.battery, temperature(hour, _rng), now)
    advance(db, state, effective)


def stagger_reports(db, state, now=None):
    """Spread the next report of each sensor across one interval (after start-up)."""
    now = time.time() if now is None else now
    for b in db.scalars(select(Container)):
        b.next_report = now + _rng.uniform(1, state.report_interval)

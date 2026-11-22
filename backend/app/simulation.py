import random
from sqlalchemy import select
from simulator.sensors import sample
from .alerts import flag
from .fleet import advance
from .models import Container
from .telemetry import generate


def sensor_action(db, state, id, action, value=None):
    b = db.get(Container, id)
    if not b:
        raise ValueError("Unknown container.")
    if action in ("disconnect", "restore"):
        b.online = action == "restore"
        b.reconnect = 0
        flag(db, b.id, "Sensor offline", not b.online, state.clock)
        return
    if not b.online:
        raise ValueError("Restore sensor connectivity before transmitting.")
    state.tick += 1
    if action == "anomaly":
        fill = 137
    else:
        fill = 100 if action == "emergency" else value
        if fill is None:
            raise ValueError("Supply a fill percentage for this override.")
        b.physical, b.physical_at = fill, state.clock
    return generate(db, state, b, state.tick * 100 + 90, fill, b.battery, b.temp)


def step(db, state, seconds=1):
    state.tick += 1
    elapsed = seconds * state.speed
    state.clock += elapsed
    bins = db.scalars(select(Container).order_by(Container.id)).all()
    for offset in range(4):
        idx = ((state.tick - 1) * 4 + offset) % len(bins)
        b = bins[idx]
        rng = random.Random(f"{state.seed}/availability/{state.tick}/{idx}")
        if b.online and rng.random() < 0.0015:
            b.online, b.reconnect = False, state.tick + 30
            flag(db, b.id, "Sensor offline", True, state.clock)
        if not b.online and b.reconnect and state.tick >= b.reconnect:
            b.online, b.reconnect = True, 0
            flag(db, b.id, "Sensor offline", False, state.clock)
        if not b.online:
            continue
        seq = state.tick * 100 + offset
        b.physical, charge, temp = sample(
            state.seed,
            seq,
            b.id,
            b.physical,
            b.battery,
            state.clock - b.physical_at,
            state.clock,
        )
        b.physical_at = state.clock
        generate(db, state, b, seq, b.physical, charge, temp)
    advance(db, state, elapsed)

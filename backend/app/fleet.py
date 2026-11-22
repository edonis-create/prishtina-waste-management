import math
from sqlalchemy import select
from .alerts import assess
from .models import Collection, Container, Reading, Route, Stop, Vehicle
from .roads import metres
from .routing import MPS, SERVICE, assign
from .seed import DEPOT


def position(path, fraction):
    segments = [metres(a, b) for a, b in zip(path, path[1:])]
    distance = sum(segments) * max(0, min(1, fraction))
    for a, b, length in zip(path, path[1:], segments):
        if distance <= length and length > 0:
            f = distance / length
            return a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1])
        distance -= length
    return path[-1]


def command(db, state, id, action):
    v = db.get(Vehicle, id)
    if not v:
        raise ValueError("Unknown vehicle.")
    if action == "assign":
        return assign(db, state, id)
    if action == "reset":
        r = db.scalar(select(Route).where(Route.vehicle == v.id))
        if r:
            db.query(Stop).filter_by(route=r.id).delete()
            db.delete(r)
        v.lat, v.lon = DEPOT
        v.status, v.load = "Ready", 0
        state.plan = None
        return
    transitions = {
        ("start", "Assigned"): "Collecting",
        ("pause", "Collecting"): "Paused",
        ("resume", "Paused"): "Collecting",
    }
    status = transitions.get((action, v.status))
    if not status:
        raise ValueError(f"Cannot {action} a vehicle that is {v.status.lower()}.")
    v.status = status


def advance(db, state, seconds):
    for v in db.scalars(select(Vehicle).where(Vehicle.status == "Collecting")):
        r = db.scalar(select(Route).where(Route.vehicle == v.id))
        budget = seconds
        while budget > 0 and v.status == "Collecting":
            if r.service > 0:
                used = min(budget, r.service)
                r.service -= used
                budget -= used
                continue
            length = r.lengths[r.leg]
            move = min(max(0, length - r.along), budget * MPS)
            r.along += move
            v.travelled += move
            r.remaining = max(0, r.remaining - move)
            budget -= move / MPS
            v.lat, v.lon = position(
                r.geometry[r.leg], r.along / length if length else 1
            )
            if r.along + 1e-6 < length:
                break
            stop = db.scalar(
                select(Stop).where(Stop.route == r.id, Stop.position == r.leg)
            )
            if stop:
                b = db.get(Container, stop.device)
                # Planned reservation protects capacity for later stops, even after an override.
                litres = min(
                    stop.demand,
                    math.ceil(b.physical * b.capacity / 100),
                    v.capacity - v.load,
                )
                b.physical = b.fill = max(0, b.physical - litres / b.capacity * 100)
                b.collected = b.last = b.physical_at = state.clock
                b.floor_seq = state.tick * 100 + 100
                db.add(
                    Collection(device=b.id, vehicle=v.id, litres=litres, ts=state.clock)
                )
                db.add(
                    Reading(
                        device=b.id,
                        fill=b.fill,
                        battery=b.battery,
                        temp=b.temp,
                        ts=state.clock,
                    )
                )
                v.load += litres
                v.completed += 1
                stop.done = True
                assess(db, b, state.clock)
                r.service = SERVICE
            else:
                v.status, v.load, r.remaining = "Complete", 0, 0
            r.leg += 1
            r.along = 0

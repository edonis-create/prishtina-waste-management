"""Vehicle state machine and movement along assigned road geometry.

Vehicle.status: available -> assigned -> collecting <-> paused -> available
Route.status:   active -> completed | cancelled
Stop.status:    pending -> collected | skipped | cancelled
"""

import math

from sqlalchemy import select

from .alerts import assess
from .models import Collection, Container, Reading, Route, Stop, Vehicle
from .roads import metres
from .routing import MPS, SERVICE, assign
from .seed import DEPOT

TRANSITIONS = {
    ("start", "assigned"): "collecting",
    ("pause", "collecting"): "paused",
    ("resume", "paused"): "collecting",
}


def position(path, fraction):
    segments = [metres(a, b) for a, b in zip(path, path[1:])]
    distance = sum(segments) * max(0, min(1, fraction))
    for a, b, length in zip(path, path[1:], segments):
        if distance <= length and length > 0:
            f = distance / length
            return a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1])
        distance -= length
    return path[-1]


def active_route(db, vehicle_id):
    return db.scalar(
        select(Route).where(Route.vehicle == vehicle_id, Route.status == "active")
    )


def cancel(db, state, v):
    r = active_route(db, v.id)
    if r:
        r.status = "cancelled"
        r.completed_at = state.clock
        for st in db.scalars(
            select(Stop).where(Stop.route == r.id, Stop.status == "pending")
        ):
            st.status = "cancelled"
    v.lat, v.lon = DEPOT
    v.status, v.load = "available", 0
    if state.plan:
        state.plan = {
            **state.plan,
            "routes": [x for x in state.plan["routes"] if x["vehicle"] != v.id],
        }


def command(db, state, id, action, user=None):
    v = db.get(Vehicle, id)
    if not v:
        raise ValueError("Unknown vehicle.")
    if action == "assign":
        return assign(db, state, id, user)
    if action == "cancel":
        if v.status == "available":
            raise ValueError("This vehicle has no active route.")
        return cancel(db, state, v)
    status = TRANSITIONS.get((action, v.status))
    if not status:
        raise ValueError(f"Cannot {action} a vehicle that is {v.status}.")
    if action == "start":
        r = active_route(db, v.id)
        if r and r.started_at is None:
            r.started_at = state.clock
    v.status = status


def skip(db, state, stop, reason):
    if stop.status != "pending":
        raise ValueError("Only pending stops can be skipped.")
    stop.status = "skipped"
    stop.note = reason[:255]
    stop.completed_at = state.clock


def advance(db, state, seconds):
    """Move collecting vehicles by `seconds` of simulated driving and service time."""
    for v in db.scalars(select(Vehicle).where(Vehicle.status == "collecting")):
        r = active_route(db, v.id)
        if not r:
            v.status = "available"
            continue
        budget = seconds
        while budget > 0 and v.status == "collecting":
            if r.service > 0:
                used = min(budget, r.service)
                r.service -= used
                budget -= used
                continue
            length = r.lengths[r.leg]
            move = min(max(0, length - r.along), budget * MPS)
            r.along += move
            r.travelled += move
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
            if stop and stop.status == "pending":
                b = db.get(Container, stop.device)
                # The planned reservation protects capacity for later stops.
                litres = max(
                    0,
                    min(
                        stop.demand,
                        math.ceil(b.physical * b.capacity / 100),
                        v.capacity - v.load,
                    ),
                )
                b.physical = b.fill = max(0, b.physical - litres / b.capacity * 100)
                b.collected = b.last = state.clock
                b.floor_seq = state.seq + 1
                db.add(
                    Collection(
                        device=b.id,
                        vehicle=v.id,
                        route=r.id,
                        litres=litres,
                        ts=state.clock,
                    )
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
                r.litres += litres
                stop.status, stop.litres, stop.completed_at = (
                    "collected",
                    litres,
                    state.clock,
                )
                assess(db, b, state.clock)
                r.service = SERVICE
            elif not stop:
                # Final leg: back at the depot, the load is discharged.
                v.status, v.load = "available", 0
                r.remaining, r.status, r.completed_at = 0, "completed", state.clock
                r.leg += 1
                break
            r.leg += 1
            r.along = 0

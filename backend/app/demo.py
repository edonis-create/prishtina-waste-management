"""Server-owned presentation choreography survives page refreshes."""

import os
from simulator.network import replay
from . import fleet
from .models import Container
from .routing import optimize
from .seed import reset
from .simulation import sensor_action

DURATIONS = [30, 40, 35, 45, 75, 50, 25]


def start(db):
    state = reset(db)
    state.demo = {
        "stage": 0,
        "elapsed": 0,
        "paused": False,
        "finished": False,
        "focus": "PR-001",
    }
    state.speed = 8
    return state


def enter(db, state, n):
    if n == 1:
        state.speed = 180
    if n == 2:
        state.speed = 8
        b = db.get(Container, "PR-001")
        b.online = True
        sensor_action(db, state, b.id, "emergency")
    if n == 3:
        optimize(db, state, 80)
    if n == 4:
        state.speed = 24
        for r in state.plan["routes"]:
            fleet.command(db, state, r["vehicle"], "assign")
            fleet.command(db, state, r["vehicle"], "start")
    if n == 5:
        state.comparison = replay(state.profiles, state.seed)
    if n == 6:
        state.speed = 4


def advance(db, state, seconds):
    d = state.demo
    if not d or d["paused"] or d["finished"]:
        return
    # Test-only acceleration affects the presentation timer, never the link's delay.
    elapsed = d["elapsed"] + seconds * float(os.getenv("DEMO_TIMER_SCALE", "1"))
    n = d["stage"]
    if elapsed >= DURATIONS[n]:
        if n == 6:
            state.demo = {**d, "finished": True, "elapsed": DURATIONS[n]}
            state.running = False
            return
        n += 1
        enter(db, state, n)
        elapsed = 0
    state.demo = {**d, "stage": n, "elapsed": elapsed}

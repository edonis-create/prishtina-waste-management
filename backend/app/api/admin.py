import time
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import Field
from sqlalchemy import func, select

from simulator.network import PROFILES, replay
from .. import runtime
from ..audit import record
from ..db import transaction
from ..models import (
    Alert,
    AuditLog,
    Collection,
    Container,
    Message,
    Reading,
    Route,
    SimState,
    User,
)
from ..security import Principal, require
from ..seed import reset
from ..simulation import sensor_action, stagger_reports
from .common import Input, ip

router = APIRouter(prefix="/api/admin", tags=["Simulation console"])
admin = require("admin")


class SimulationInput(Input):
    running: bool | None = None
    acceleration: float | None = Field(default=None, ge=1, le=720)
    report_interval: float | None = Field(default=None, ge=5, le=3600)


class Profile(Input):
    latency: float = Field(ge=0, le=5000)
    jitter: float = Field(ge=0, le=3000)
    loss: float = Field(ge=0, le=100)
    throughput: float = Field(ge=0.001, le=10000)


class ProfileInput(Input):
    settings: Profile | None = None
    activate: bool = False
    restore_default: bool = False


class BenchmarkInput(Input):
    count: int = Field(default=600, ge=1, le=6000)
    burst: int = Field(default=12, ge=1, le=600)
    seed: int = Field(default=2026, ge=0, le=99999999)
    profiles: list[str] | None = None


class SensorInput(Input):
    action: Literal["emergency", "disconnect", "restore", "anomaly", "override"]
    value: float | None = Field(default=None, ge=0, le=100)


class ResetInput(Input):
    confirm: Literal["RESET"]
    history_days: int = Field(default=14, ge=0, le=60)
    seed: int = Field(default=2026, ge=0, le=99999999)


def status(db, broker):
    s = db.get(SimState, 1)

    def count(model):
        return db.scalar(select(func.count()).select_from(model))

    return {
        "running": s.running,
        "acceleration": s.acceleration,
        "reportInterval": s.report_interval,
        "profile": s.profile,
        "profiles": s.profiles,
        "defaults": PROFILES,
        "seed": s.seed,
        "seededAt": s.seeded_at,
        "seq": s.seq,
        "comparison": s.comparison,
        "broker": broker(),
        "counts": {
            "containers": db.scalar(
                select(func.count(Container.id)).where(Container.status != "retired")
            ),
            "readings": count(Reading),
            "messages": count(Message),
            "collections": count(Collection),
            "routes": count(Route),
            "alerts": count(Alert),
            "users": count(User),
            "audit": count(AuditLog),
        },
    }


def broker_status():
    return runtime.broker.connected


@router.get("/simulation")
async def simulation(_: Principal = Depends(admin)):
    with transaction() as db:
        return status(db, broker_status)


@router.patch("/simulation")
async def update_simulation(
    body: SimulationInput, request: Request, user: Principal = Depends(admin)
):
    changes = body.model_dump(exclude_none=True)
    with transaction() as db:
        s = db.get(SimState, 1)
        for k, v in changes.items():
            setattr(s, k, v)
        if "report_interval" in changes:
            stagger_reports(db, s)
        record(db, user, "simulation.update", None, changes, ip=ip(request))
        return status(db, broker_status)


@router.put("/network/profiles/{name}")
async def update_profile(
    name: str, body: ProfileInput, request: Request, user: Principal = Depends(admin)
):
    with transaction() as db:
        s = db.get(SimState, 1)
        if name not in s.profiles:
            raise HTTPException(404, "Unknown network profile.")
        profiles = dict(s.profiles)
        if body.restore_default and name in PROFILES:
            profiles[name] = dict(PROFILES[name])
        elif body.settings:
            profiles[name] = body.settings.model_dump()
        s.profiles = profiles
        if body.activate:
            s.profile = name
            s.link_free = 0
        record(
            db,
            user,
            "network.profile",
            name,
            {"settings": profiles[name], "activated": body.activate},
            ip=ip(request),
        )
        return status(db, broker_status)


@router.post("/network/benchmark")
async def benchmark(
    body: BenchmarkInput, request: Request, user: Principal = Depends(admin)
):
    with transaction() as db:
        s = db.get(SimState, 1)
        chosen = {
            k: v
            for k, v in s.profiles.items()
            if not body.profiles or k in body.profiles
        }
        if not chosen:
            raise HTTPException(422, "Choose at least one network profile.")
        s.comparison = {
            **replay(chosen, body.seed, body.count, body.burst),
            "ts": time.time(),
        }
        record(
            db,
            user,
            "network.benchmark",
            ", ".join(chosen),
            {"count": body.count, "burst": body.burst, "seed": body.seed},
            ip=ip(request),
        )
        return s.comparison


@router.post("/sensors/{id}")
async def sensor(
    id: str, body: SensorInput, request: Request, user: Principal = Depends(admin)
):
    with transaction() as db:
        s = db.get(SimState, 1)
        sensor_action(db, s, id, body.action, body.value)
        record(
            db,
            user,
            f"sensor.{body.action}",
            id,
            {"value": body.value} if body.value is not None else None,
            ip=ip(request),
        )
    return {"ok": True}


@router.post("/dataset/reset")
async def reset_dataset(
    body: ResetInput, request: Request, user: Principal = Depends(admin)
):
    started = time.time()
    with transaction() as db:
        reset(db, body.seed, days=body.history_days)
        record(
            db,
            user,
            "dataset.reset",
            None,
            {"history_days": body.history_days, "seed": body.seed},
            ip=ip(request),
        )
    return {"ok": True, "seconds": round(time.time() - started, 2)}

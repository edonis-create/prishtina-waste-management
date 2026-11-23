import time
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import Field
from sqlalchemy import select

from .. import fleet
from ..alerts import FIELD_CATEGORIES, SEVERITY
from ..audit import record
from ..db import transaction
from ..models import Alert, Collection, Container, Route, SimState, Stop, Vehicle
from ..routing import MPS, SERVICE
from ..security import Principal, require
from .common import Input, ip

router = APIRouter(prefix="/api/driver", tags=["Driver"])
driver = require("driver")


class RouteAction(Input):
    action: Literal["start", "pause", "resume"]


class SkipInput(Input):
    reason: str = Field(min_length=2, max_length=255)


class IssueInput(Input):
    device: str = Field(max_length=16)
    category: Literal[
        "Damaged container", "Blocked access", "Illegal dumping", "Other issue"
    ]
    note: str = Field(default="", max_length=1000)


def my_vehicle(db, user):
    v = db.scalar(select(Vehicle).where(Vehicle.driver_id == user.id))
    if not v:
        raise HTTPException(
            404, "No vehicle is assigned to you. Contact your dispatcher."
        )
    return v


def assignment(db, v, state):
    r = fleet.active_route(db, v.id)
    day = time.time() - (time.time() + 3600) % 86400
    today = db.scalars(
        select(Collection).where(Collection.vehicle == v.id, Collection.ts >= day)
    ).all()
    data = {
        "vehicle": {
            "id": v.id,
            "plate": v.plate,
            "model": v.model,
            "status": v.status,
            "service_status": v.service_status,
            "load": v.load,
            "capacity": v.capacity,
            "lat": v.lat,
            "lon": v.lon,
        },
        "today": {"stops": len(today), "litres": sum(c.litres for c in today)},
        "route": None,
        "categories": FIELD_CATEGORIES,
        "acceleration": state.acceleration,
    }
    if not r:
        return data
    stops = list(
        db.scalars(select(Stop).where(Stop.route == r.id).order_by(Stop.position))
    )
    bins = {
        b.id: b
        for b in db.scalars(
            select(Container).where(Container.id.in_([s.device for s in stops]))
        )
    }
    pending = [s for s in stops if s.status == "pending"]
    # Remaining time at 1x: driving plus service at pending stops.
    eta = (r.remaining / MPS + len(pending) * SERVICE + r.service) / max(
        1, state.acceleration
    )
    data["route"] = {
        "id": r.id,
        "leg": r.leg,
        "distance": r.distance,
        "remaining": r.remaining,
        "litres": r.litres,
        "startedAt": r.started_at,
        "createdAt": r.created_at,
        "eta": time.time() + eta,
        "legs": r.geometry,
        "stops": [
            {
                "id": s.id,
                "position": s.position,
                "device": s.device,
                "address": bins[s.device].address,
                "area": bins[s.device].area,
                "lat": bins[s.device].lat,
                "lon": bins[s.device].lon,
                "fill": bins[s.device].fill,
                "waste_type": bins[s.device].waste_type,
                "demand": s.demand,
                "status": s.status,
                "litres": s.litres,
                "completedAt": s.completed_at,
                "note": s.note,
            }
            for s in stops
        ],
        "next": pending[0].id if pending else None,
    }
    return data


@router.get("/assignment")
async def my_assignment(user: Principal = Depends(driver)):
    with transaction() as db:
        v = my_vehicle(db, user)
        return assignment(db, v, db.get(SimState, 1))


@router.post("/route")
async def route_action(
    body: RouteAction, request: Request, user: Principal = Depends(driver)
):
    with transaction() as db:
        v = my_vehicle(db, user)
        s = db.get(SimState, 1)
        fleet.command(db, s, v.id, body.action, user)
        record(db, user, f"driver.route_{body.action}", v.id, ip=ip(request))
        return assignment(db, v, s)


@router.post("/stops/{stop_id}/skip")
async def skip_stop(
    stop_id: int, body: SkipInput, request: Request, user: Principal = Depends(driver)
):
    with transaction() as db:
        v = my_vehicle(db, user)
        s = db.get(SimState, 1)
        stop = db.get(Stop, stop_id)
        r = db.get(Route, stop.route) if stop else None
        if not stop or not r or r.vehicle != v.id or r.status != "active":
            raise HTTPException(404, "This stop is not on your active route.")
        fleet.skip(db, s, stop, body.reason)
        record(
            db,
            user,
            "driver.stop_skip",
            stop.device,
            {"reason": body.reason},
            ip=ip(request),
        )
        return assignment(db, v, s)


@router.post("/issues", status_code=201)
async def report_issue(
    body: IssueInput, request: Request, user: Principal = Depends(driver)
):
    with transaction() as db:
        b = db.get(Container, body.device)
        if not b or b.status == "retired":
            raise HTTPException(404, "Unknown container.")
        a = Alert(
            device=b.id,
            category=body.category,
            severity=SEVERITY[body.category],
            source="field",
            ts=time.time(),
            status="open",
            active=True,
            note=body.note or None,
            created_by=user.id,
        )
        db.add(a)
        db.flush()
        record(
            db, user, "driver.issue", b.id, {"category": body.category}, ip=ip(request)
        )
        return {"id": a.id}

import time
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import Field
from sqlalchemy import func, or_, select

from .. import fleet
from ..audit import record
from ..db import transaction
from ..models import Alert, Container, Route, SimState, Stop, User, Vehicle
from ..routing import optimize
from ..security import OPERATORS, STAFF, Principal, require
from .common import Input, ip, page_args, time_range

router = APIRouter(prefix="/api", tags=["Operations"])
operators = require(*OPERATORS)
staff = require(*STAFF)


class PlanInput(Input):
    threshold: float = Field(default=80, ge=0, le=100)
    approximate: bool = False
    vehicles: list[str] | None = Field(default=None, max_length=50)


class AssignInput(Input):
    vehicles: list[str] = Field(min_length=1, max_length=50)


class VehicleCommand(Input):
    action: Literal["start", "pause", "resume", "cancel"]


class AlertAction(Input):
    note: str | None = Field(default=None, max_length=1000)


class BulkAck(Input):
    ids: list[int] = Field(min_length=1, max_length=500)


# Dispatch -------------------------------------------------------------------


@router.get("/dispatch/plan")
async def current_plan(_: Principal = Depends(staff)):
    with transaction() as db:
        return db.get(SimState, 1).plan


@router.post("/dispatch/plan")
async def plan(body: PlanInput, request: Request, user: Principal = Depends(operators)):
    with transaction() as db:
        s = db.get(SimState, 1)
        result = optimize(db, s, body.threshold, body.approximate, user, body.vehicles)
        record(
            db,
            user,
            "dispatch.plan",
            f"{result['count']} stops",
            {
                "threshold": body.threshold,
                "model": result["model"],
                "optimized_m": round(result["optimized"]),
                "baseline_m": round(result["baseline"]),
            },
            ip=ip(request),
        )
        return result


@router.delete("/dispatch/plan")
async def discard_plan(request: Request, user: Principal = Depends(operators)):
    with transaction() as db:
        db.get(SimState, 1).plan = None
        record(db, user, "dispatch.discard", ip=ip(request))
    return {"ok": True}


@router.post("/dispatch/assign")
async def assign(
    body: AssignInput, request: Request, user: Principal = Depends(operators)
):
    with transaction() as db:
        s = db.get(SimState, 1)
        routes = []
        for vid in body.vehicles:
            r = fleet.command(db, s, vid, "assign", user)
            routes.append(r.id)
            record(
                db,
                user,
                "route.assign",
                vid,
                {
                    "route": r.id,
                    "stops": len(
                        next(x for x in s.plan["routes"] if x["vehicle"] == vid)[
                            "stops"
                        ]
                    ),
                },
                ip=ip(request),
            )
        return {"routes": routes}


@router.post("/vehicles/{id}/command")
async def vehicle_command(
    id: str,
    body: VehicleCommand,
    request: Request,
    user: Principal = Depends(operators),
):
    with transaction() as db:
        s = db.get(SimState, 1)
        fleet.command(db, s, id, body.action, user)
        record(db, user, f"vehicle.{body.action}", id, ip=ip(request))
    return {"ok": True}


# Route history ---------------------------------------------------------------


def route_row(db, r, names, plates, stops=False):
    counts = dict(
        db.execute(
            select(Stop.status, func.count(Stop.id))
            .where(Stop.route == r.id)
            .group_by(Stop.status)
        ).all()
    )
    data = {
        "id": r.id,
        "vehicle": r.vehicle,
        "plate": plates.get(r.vehicle),
        "status": r.status,
        "createdAt": r.created_at,
        "createdBy": names.get(r.created_by),
        "startedAt": r.started_at,
        "completedAt": r.completed_at,
        "distance": r.distance,
        "travelled": r.travelled,
        "remaining": r.remaining,
        "litres": r.litres,
        "model": r.model,
        "stops": sum(counts.values()),
        "collected": counts.get("collected", 0),
        "skipped": counts.get("skipped", 0),
    }
    if stops:
        bins = {
            b.id: b
            for b in db.scalars(
                select(Container).where(
                    Container.id.in_(select(Stop.device).where(Stop.route == r.id))
                )
            )
        }
        data["stopList"] = [
            {
                "id": st.id,
                "position": st.position,
                "device": st.device,
                "address": bins[st.device].address if st.device in bins else None,
                "area": bins[st.device].area if st.device in bins else None,
                "demand": st.demand,
                "status": st.status,
                "litres": st.litres,
                "completedAt": st.completed_at,
                "note": st.note,
            }
            for st in db.scalars(
                select(Stop).where(Stop.route == r.id).order_by(Stop.position)
            )
        ]
        data["legs"] = r.geometry
    return data


@router.get("/routes")
async def routes(
    status: str | None = Query(None, pattern="^(active|completed|cancelled)$"),
    vehicle: str | None = None,
    period=Depends(time_range),
    paging=Depends(page_args),
    _: Principal = Depends(staff),
):
    page, size = paging
    start, end = period
    stmt = select(Route).where(Route.created_at >= start, Route.created_at < end)
    if status:
        stmt = stmt.where(Route.status == status)
    if vehicle:
        stmt = stmt.where(Route.vehicle == vehicle)
    with transaction() as db:
        names = dict(db.execute(select(User.id, User.name)).all())
        plates = dict(db.execute(select(Vehicle.id, Vehicle.plate)).all())
        total = db.scalar(select(func.count()).select_from(stmt.subquery()))
        items = db.scalars(
            stmt.order_by(Route.created_at.desc()).offset((page - 1) * size).limit(size)
        )
        return {
            "items": [route_row(db, r, names, plates) for r in items],
            "total": total,
            "page": page,
            "size": size,
        }


@router.get("/routes/{id}")
async def route_detail(id: int, _: Principal = Depends(staff)):
    with transaction() as db:
        r = db.get(Route, id)
        if not r:
            raise HTTPException(404, "Unknown route.")
        names = dict(db.execute(select(User.id, User.name)).all())
        plates = dict(db.execute(select(Vehicle.id, Vehicle.plate)).all())
        return route_row(db, r, names, plates, stops=True)


# Alerts ----------------------------------------------------------------------


def alert_row(a, names, bins):
    b = bins.get(a.device)
    return {
        "id": a.id,
        "device": a.device,
        "address": b.address if b else None,
        "area": b.area if b else None,
        "category": a.category,
        "severity": a.severity,
        "source": a.source,
        "ts": a.ts,
        "status": a.status,
        "active": a.active,
        "note": a.note,
        "createdBy": names.get(a.created_by),
        "ackBy": names.get(a.ack_by),
        "ackAt": a.ack_at,
        "resolvedBy": names.get(a.resolved_by),
        "resolvedAt": a.resolved_at,
    }


def alert_query(
    status=None, severity=None, category=None, source=None, q=None, device=None
):
    stmt = select(Alert)
    if status == "unresolved":
        stmt = stmt.where(Alert.status != "resolved")
    elif status:
        stmt = stmt.where(Alert.status == status)
    if severity:
        stmt = stmt.where(Alert.severity == severity)
    if category:
        stmt = stmt.where(Alert.category == category)
    if source:
        stmt = stmt.where(Alert.source == source)
    if device:
        stmt = stmt.where(Alert.device == device)
    if q:
        like = f"%{q.lower()}%"
        stmt = stmt.where(
            or_(
                func.lower(Alert.device).like(like),
                func.lower(Alert.category).like(like),
                Alert.device.in_(
                    select(Container.id).where(func.lower(Container.address).like(like))
                ),
            )
        )
    return stmt


@router.get("/alerts")
async def alerts(
    status: str | None = Query(
        None, pattern="^(open|acknowledged|resolved|unresolved)$"
    ),
    severity: str | None = Query(None, pattern="^(critical|warning|notice)$"),
    category: str | None = Query(None, max_length=40),
    source: str | None = Query(None, pattern="^(system|field)$"),
    device: str | None = Query(None, max_length=16),
    q: str | None = Query(None, max_length=80),
    paging=Depends(page_args),
    _: Principal = Depends(staff),
):
    page, size = paging
    stmt = alert_query(status, severity, category, source, q, device)
    with transaction() as db:
        total = db.scalar(select(func.count()).select_from(stmt.subquery()))
        items = list(
            db.scalars(
                stmt.order_by(Alert.ts.desc(), Alert.id.desc())
                .offset((page - 1) * size)
                .limit(size)
            )
        )
        names = dict(db.execute(select(User.id, User.name)).all())
        bins = {
            b.id: b
            for b in db.scalars(
                select(Container).where(Container.id.in_({a.device for a in items}))
            )
        }
        summary = dict(
            db.execute(
                select(Alert.status, func.count(Alert.id)).group_by(Alert.status)
            ).all()
        )
        return {
            "items": [alert_row(a, names, bins) for a in items],
            "total": total,
            "page": page,
            "size": size,
            "summary": summary,
        }


def acknowledge_one(db, a, user, note):
    if a.status != "open":
        return False
    a.status, a.ack_by, a.ack_at = "acknowledged", user.id, time.time()
    if note:
        a.note = note
    return True


@router.post("/alerts/{id}/acknowledge")
async def acknowledge(
    id: int,
    request: Request,
    body: AlertAction | None = None,
    user: Principal = Depends(operators),
):
    with transaction() as db:
        a = db.get(Alert, id)
        if not a:
            raise HTTPException(404, "Unknown alert.")
        if not acknowledge_one(db, a, user, body.note if body else None):
            raise HTTPException(409, "Only open alerts can be acknowledged.")
        record(
            db, user, "alert.acknowledge", f"{a.device} · {a.category}", ip=ip(request)
        )
    return {"ok": True}


@router.post("/alerts/acknowledge")
async def acknowledge_many(
    body: BulkAck, request: Request, user: Principal = Depends(operators)
):
    with transaction() as db:
        done = 0
        for a in db.scalars(select(Alert).where(Alert.id.in_(body.ids))):
            done += acknowledge_one(db, a, user, None)
        record(db, user, "alert.acknowledge_bulk", f"{done} alerts", ip=ip(request))
    return {"acknowledged": done}


@router.post("/alerts/{id}/resolve")
async def resolve(
    id: int,
    request: Request,
    body: AlertAction | None = None,
    user: Principal = Depends(operators),
):
    with transaction() as db:
        a = db.get(Alert, id)
        if not a:
            raise HTTPException(404, "Unknown alert.")
        if a.status == "resolved":
            raise HTTPException(409, "This alert is already resolved.")
        now = time.time()
        if a.status == "open":
            a.ack_by, a.ack_at = user.id, now
        a.status, a.active, a.resolved_by, a.resolved_at = (
            "resolved",
            False,
            user.id,
            now,
        )
        if body and body.note:
            a.note = body.note
        record(db, user, "alert.resolve", f"{a.device} · {a.category}", ip=ip(request))
    return {"ok": True}

import random
import time
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import Field
from sqlalchemy import func, or_, select

from ..alerts import clear_all, flag
from ..audit import record
from ..db import transaction
from ..fleet import active_route
from ..models import (
    Alert,
    Collection,
    Container,
    Reading,
    Route,
    SimState,
    User,
    Vehicle,
)
from ..routing import reserved_devices
from ..security import STAFF, Principal, require
from ..seed import AREAS, CAPACITIES, DEPOT, WASTE_TYPES
from .common import Input, ip

router = APIRouter(prefix="/api", tags=["Assets"])
admin = require("admin")
staff = require(*STAFF)
everyone = require("admin", "dispatcher", "viewer", "driver")

WasteType = Literal["mixed", "recycling", "organic", "glass"]
ContainerStatus = Literal["active", "maintenance", "retired"]
ServiceStatus = Literal["active", "maintenance", "retired"]
LAT = dict(ge=42.622, le=42.692)
LON = dict(ge=21.105, le=21.223)


class ContainerCreate(Input):
    address: str = Field(min_length=2, max_length=160)
    area: str
    lat: float = Field(**LAT)
    lon: float = Field(**LON)
    capacity: int
    waste_type: WasteType = "mixed"
    status: Literal["active", "maintenance"] = "active"


class ContainerUpdate(Input):
    address: str | None = Field(default=None, min_length=2, max_length=160)
    area: str | None = None
    lat: float | None = Field(default=None, **LAT)
    lon: float | None = Field(default=None, **LON)
    capacity: int | None = None
    waste_type: WasteType | None = None
    status: ContainerStatus | None = None


class VehicleCreate(Input):
    plate: str = Field(min_length=3, max_length=16)
    model: str = Field(default="", max_length=80)
    capacity: int = Field(ge=500, le=40000)
    driver_id: int | None = None
    service_status: Literal["active", "maintenance"] = "active"


class VehicleUpdate(Input):
    plate: str | None = Field(default=None, min_length=3, max_length=16)
    model: str | None = Field(default=None, max_length=80)
    capacity: int | None = Field(default=None, ge=500, le=40000)
    driver_id: int | None = Field(default=None, ge=0)
    service_status: ServiceStatus | None = None


def container_row(b, alerts=0):
    return {
        "id": b.id,
        "address": b.address,
        "area": b.area,
        "lat": b.lat,
        "lon": b.lon,
        "capacity": b.capacity,
        "waste_type": b.waste_type,
        "status": b.status,
        "installed_at": b.installed_at,
        "fill": b.fill,
        "battery": b.battery,
        "temp": b.temp,
        "online": b.online,
        "last": b.last,
        "collected": b.collected,
        "openAlerts": alerts,
    }


def validate(area=None, capacity=None):
    if area is not None and area not in AREAS:
        raise HTTPException(422, "Choose one of the configured neighborhoods.")
    if capacity is not None and capacity not in CAPACITIES:
        raise HTTPException(422, f"Capacity must be one of {CAPACITIES} litres.")


@router.get("/containers")
async def containers(
    q: str | None = Query(None, max_length=80),
    area: str | None = None,
    status: str | None = Query(None, pattern="^(active|maintenance|retired|all)$"),
    _: Principal = Depends(everyone),
):
    stmt = select(Container)
    if status != "all":
        stmt = (
            stmt.where(Container.status == status)
            if status
            else stmt.where(Container.status != "retired")
        )
    if area:
        stmt = stmt.where(Container.area == area)
    if q:
        like = f"%{q.lower()}%"
        stmt = stmt.where(
            or_(
                func.lower(Container.id).like(like),
                func.lower(Container.address).like(like),
            )
        )
    with transaction() as db:
        counts = dict(
            db.execute(
                select(Alert.device, func.count(Alert.id))
                .where(Alert.status != "resolved")
                .group_by(Alert.device)
            ).all()
        )
        return [
            container_row(b, counts.get(b.id, 0))
            for b in db.scalars(stmt.order_by(Container.id))
        ]


@router.get("/containers/{id}")
async def container(id: str, _: Principal = Depends(everyone)):
    with transaction() as db:
        b = db.get(Container, id)
        if not b:
            raise HTTPException(404, "Unknown container.")
        week = time.time() - 7 * 86400
        stats = db.execute(
            select(
                func.count(Collection.id), func.coalesce(func.sum(Collection.litres), 0)
            ).where(Collection.device == id, Collection.ts >= week)
        ).one()
        return {
            **container_row(b),
            "fill_rate": b.fill_rate,
            "week": {"collections": stats[0], "litres": int(stats[1])},
            "alerts": [
                {
                    "id": a.id,
                    "category": a.category,
                    "severity": a.severity,
                    "status": a.status,
                    "ts": a.ts,
                    "source": a.source,
                }
                for a in db.scalars(
                    select(Alert)
                    .where(Alert.device == id)
                    .order_by(Alert.ts.desc())
                    .limit(10)
                )
            ],
            "collections": [
                {"id": c.id, "ts": c.ts, "vehicle": c.vehicle, "litres": c.litres}
                for c in db.scalars(
                    select(Collection)
                    .where(Collection.device == id)
                    .order_by(Collection.ts.desc())
                    .limit(10)
                )
            ],
        }


@router.get("/containers/{id}/history")
async def history(
    id: str,
    hours: float = Query(48, ge=1, le=24 * 60),
    _: Principal = Depends(everyone),
):
    with transaction() as db:
        if not db.get(Container, id):
            raise HTTPException(404, "Unknown container.")
        rows = db.execute(
            select(
                Reading.ts, Reading.fill, Reading.battery, Reading.temp, Reading.valid
            )
            .where(Reading.device == id, Reading.ts >= time.time() - hours * 3600)
            .order_by(Reading.ts)
        ).all()
    step = max(1, len(rows) // 1500)
    return [
        {
            "ts": r.ts,
            "fill": r.fill,
            "battery": r.battery,
            "temp": r.temp,
            "valid": r.valid,
        }
        for i, r in enumerate(rows)
        if i % step == 0 or i == len(rows) - 1 or not r.valid
    ]


@router.post("/containers", status_code=201)
async def create_container(
    body: ContainerCreate, request: Request, user: Principal = Depends(admin)
):
    validate(body.area, body.capacity)
    now = time.time()
    with transaction() as db:
        ids = db.scalars(select(Container.id).where(Container.id.like("PR-%"))).all()
        number = max([int(i[3:]) for i in ids if i[3:].isdigit()] or [0]) + 1
        state = db.get(SimState, 1)
        b = Container(
            id=f"PR-{number:03d}",
            **body.model_dump(),
            installed_at=now,
            fill_rate=round(random.uniform(0.8, 2.4), 2),
            fill=0,
            physical=0,
            battery=100,
            temp=18,
            online=True,
            last=now,
            next_report=now + random.uniform(1, state.report_interval if state else 60),
            last_seq=state.seq if state else -1,
        )
        db.add(b)
        db.flush()
        record(db, user, "container.create", b.id, body.model_dump(), ip=ip(request))
        return container_row(b)


@router.patch("/containers/{id}")
async def update_container(
    id: str, body: ContainerUpdate, request: Request, user: Principal = Depends(admin)
):
    validate(body.area, body.capacity)
    changes = body.model_dump(exclude_none=True)
    with transaction() as db:
        b = db.get(Container, id)
        if not b:
            raise HTTPException(404, "Unknown container.")
        if changes.get("status", "active") != "active" and id in set(
            db.scalars(reserved_devices())
        ):
            raise HTTPException(
                409, "This container is a pending stop on an active route."
            )
        now = time.time()
        if changes.get("status") == "retired":
            clear_all(db, id, now)
        if b.status == "retired" and changes.get("status") in ("active", "maintenance"):
            b.last, b.next_report = now, now + 5
        for k, v in changes.items():
            setattr(b, k, v)
        record(db, user, "container.update", id, changes, ip=ip(request))
        return container_row(b)


@router.post("/containers/{id}/replace-battery")
async def replace_battery(id: str, request: Request, user: Principal = Depends(admin)):
    with transaction() as db:
        b = db.get(Container, id)
        if not b or b.status == "retired":
            raise HTTPException(404, "Unknown container.")
        b.battery = 100.0
        flag(db, id, "Low battery", False, time.time())
        record(db, user, "container.battery_replaced", id, ip=ip(request))
        return container_row(b)


def vehicle_row(db, v):
    driver = db.get(User, v.driver_id) if v.driver_id else None
    r = active_route(db, v.id)
    week = time.time() - 7 * 86400
    trips = db.execute(
        select(func.count(Route.id), func.coalesce(func.sum(Route.travelled), 0)).where(
            Route.vehicle == v.id,
            Route.status == "completed",
            Route.completed_at >= week,
        )
    ).one()
    return {
        "id": v.id,
        "plate": v.plate,
        "model": v.model,
        "capacity": v.capacity,
        "service_status": v.service_status,
        "status": v.status,
        "load": v.load,
        "completed": v.completed,
        "travelled": v.travelled,
        "driver": {"id": driver.id, "name": driver.name, "email": driver.email}
        if driver
        else None,
        "route": r.id if r else None,
        "week": {"routes": trips[0], "distance": float(trips[1])},
    }


def check_driver(db, driver_id, vehicle_id=None):
    if not driver_id:
        return None
    d = db.get(User, driver_id)
    if not d or d.role != "driver" or not d.active:
        raise HTTPException(422, "Choose an active user with the driver role.")
    taken = db.scalar(
        select(Vehicle.id).where(
            Vehicle.driver_id == driver_id, Vehicle.id != vehicle_id
        )
    )
    if taken:
        raise HTTPException(409, f"This driver is already assigned to {taken}.")
    return driver_id


@router.get("/vehicles")
async def list_vehicles(_: Principal = Depends(staff)):
    with transaction() as db:
        return [
            vehicle_row(db, v) for v in db.scalars(select(Vehicle).order_by(Vehicle.id))
        ]


@router.post("/vehicles", status_code=201)
async def create_vehicle(
    body: VehicleCreate, request: Request, user: Principal = Depends(admin)
):
    with transaction() as db:
        plate = body.plate.upper()
        if db.scalar(select(Vehicle.id).where(Vehicle.plate == plate)):
            raise HTTPException(409, "A vehicle with this plate already exists.")
        ids = db.scalars(select(Vehicle.id).where(Vehicle.id.like("TRK-%"))).all()
        number = max([int(i[4:]) for i in ids if i[4:].isdigit()] or [0]) + 1
        v = Vehicle(
            id=f"TRK-{number:02d}",
            plate=plate,
            model=body.model,
            capacity=body.capacity,
            driver_id=check_driver(db, body.driver_id),
            service_status=body.service_status,
            lat=DEPOT[0],
            lon=DEPOT[1],
            status="available",
        )
        db.add(v)
        db.flush()
        record(db, user, "vehicle.create", v.id, body.model_dump(), ip=ip(request))
        return vehicle_row(db, v)


@router.patch("/vehicles/{id}")
async def update_vehicle(
    id: str, body: VehicleUpdate, request: Request, user: Principal = Depends(admin)
):
    changes = body.model_dump(exclude_unset=True)
    with transaction() as db:
        v = db.get(Vehicle, id)
        if not v:
            raise HTTPException(404, "Unknown vehicle.")
        busy = v.status != "available"
        if busy and (
            changes.get("service_status", "active") != "active"
            or changes.get("capacity", v.capacity) != v.capacity
        ):
            raise HTTPException(409, "Finish or cancel the active route first.")
        if "plate" in changes:
            changes["plate"] = changes["plate"].upper()
            if db.scalar(
                select(Vehicle.id).where(
                    Vehicle.plate == changes["plate"], Vehicle.id != id
                )
            ):
                raise HTTPException(409, "A vehicle with this plate already exists.")
        if "driver_id" in changes:
            changes["driver_id"] = check_driver(db, changes["driver_id"], id)
        for k, val in changes.items():
            setattr(v, k, val)
        record(db, user, "vehicle.update", id, changes, ip=ip(request))
        return vehicle_row(db, v)


@router.get("/meta")
async def meta(_: Principal = Depends(everyone)):
    return {
        "areas": list(AREAS),
        "capacities": CAPACITIES,
        "wasteTypes": WASTE_TYPES,
        "depot": DEPOT,
        "stopStatuses": ["pending", "collected", "skipped", "cancelled"],
    }

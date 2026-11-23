import csv
import io
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from sqlalchemy import Integer, case, cast, func, select

from .. import config
from ..audit import record
from ..db import dialect, transaction
from ..models import (
    Alert,
    AuditLog,
    Collection,
    Container,
    Message,
    Reading,
    Route,
    Stop,
    User,
    Vehicle,
)
from ..security import STAFF, Principal, require
from .common import ip, time_range
from .users import audit_query

try:
    from zoneinfo import ZoneInfo

    ZONE = ZoneInfo(config.TIMEZONE)
except Exception:  # pragma: no cover - missing tzdata
    ZONE = timezone(timedelta(hours=1))

router = APIRouter(prefix="/api", tags=["Reports"])
staff = require(*STAFF)


def offset(ts):
    return int(datetime.fromtimestamp(ts, ZONE).utcoffset().total_seconds())


def bucket_size(start, end):
    return 3600 if end - start <= 3 * 86400 else 86400


def bucket(db, col, size, shift):
    shifted = (col + shift) / size
    return (
        func.floor(shifted) if dialect(db) == "postgresql" else cast(shifted, Integer)
    )


def timeline(start, end, size, shift):
    first = int((start + shift) // size)
    last = int((end + shift - 1e-6) // size)
    return [(i, i * size - shift) for i in range(first, last + 1)]


def mean(values):
    values = [v for v in values if v is not None]
    return sum(values) / len(values) if values else None


@router.get("/reports/overview")
async def overview(period=Depends(time_range), _: Principal = Depends(staff)):
    start, end = period
    size = bucket_size(start, end)
    shift = offset(start)
    slots = timeline(start, end, size, shift)
    with transaction() as db:
        b_col = bucket(db, Collection.ts, size, shift)
        coll = {
            int(k): (n, int(lit or 0))
            for k, n, lit in db.execute(
                select(b_col, func.count(Collection.id), func.sum(Collection.litres))
                .where(Collection.ts >= start, Collection.ts < end)
                .group_by(b_col)
            ).all()
        }
        b_read = bucket(db, Reading.ts, size, shift)
        fill_rows = db.execute(
            select(b_read, Container.area, func.avg(Reading.fill))
            .join(Container, Container.id == Reading.device)
            .where(Reading.ts >= start, Reading.ts < end, Reading.valid.is_(True))
            .group_by(b_read, Container.area)
        ).all()
        fill = {}
        for k, area, avg in fill_rows:
            fill.setdefault(int(k), {})[area] = round(avg, 1)
        b_msg = bucket(db, Message.generated, size, shift)
        net = {
            int(k): row
            for k, *row in db.execute(
                select(
                    b_msg,
                    func.count(Message.seq),
                    func.sum(case((Message.status == "delivered", 1), else_=0)),
                    func.sum(case((Message.status == "dropped", 1), else_=0)),
                    func.avg(case((Message.status == "delivered", Message.delay))),
                    func.avg(Message.e2e),
                )
                .where(Message.generated >= start, Message.generated < end)
                .group_by(b_msg)
            ).all()
        }
        b_alert = bucket(db, Alert.ts, size, shift)
        alert_series = {
            int(k): n
            for k, n in db.execute(
                select(b_alert, func.count(Alert.id))
                .where(Alert.ts >= start, Alert.ts < end)
                .group_by(b_alert)
            ).all()
        }
        by_area = {
            area: {"area": area, "collections": n, "litres": int(lit or 0)}
            for area, n, lit in db.execute(
                select(
                    Container.area,
                    func.count(Collection.id),
                    func.sum(Collection.litres),
                )
                .join(Container, Container.id == Collection.device)
                .where(Collection.ts >= start, Collection.ts < end)
                .group_by(Container.area)
            ).all()
        }
        for area, avg in db.execute(
            select(Container.area, func.avg(Reading.fill))
            .join(Container, Container.id == Reading.device)
            .where(Reading.ts >= start, Reading.ts < end, Reading.valid.is_(True))
            .group_by(Container.area)
        ).all():
            by_area.setdefault(area, {"area": area, "collections": 0, "litres": 0})[
                "avgFill"
            ] = avg
        plates = dict(db.execute(select(Vehicle.id, Vehicle.plate)).all())
        vehicles = [
            {
                "vehicle": v,
                "plate": plates.get(v),
                "routes": n,
                "distance": float(d or 0),
                "litres": int(lit or 0),
            }
            for v, n, d, lit in db.execute(
                select(
                    Route.vehicle,
                    func.count(Route.id),
                    func.sum(Route.travelled),
                    func.sum(Route.litres),
                )
                .where(
                    Route.status == "completed",
                    Route.completed_at >= start,
                    Route.completed_at < end,
                )
                .group_by(Route.vehicle)
                .order_by(Route.vehicle)
            ).all()
        ]
        categories = [
            {"category": c, "severity": s, "count": n}
            for c, s, n in db.execute(
                select(Alert.category, Alert.severity, func.count(Alert.id))
                .where(Alert.ts >= start, Alert.ts < end)
                .group_by(Alert.category, Alert.severity)
                .order_by(func.count(Alert.id).desc())
            ).all()
        ]
        response = db.execute(
            select(
                func.avg(case((Alert.ack_at.is_not(None), Alert.ack_at - Alert.ts))),
                func.avg(
                    case((Alert.resolved_at.is_not(None), Alert.resolved_at - Alert.ts))
                ),
                func.sum(case((Alert.status == "resolved", 1), else_=0)),
            ).where(Alert.ts >= start, Alert.ts < end)
        ).one()
        skipped = db.scalar(
            select(func.count(Stop.id)).where(
                Stop.status == "skipped",
                Stop.completed_at >= start,
                Stop.completed_at < end,
            )
        )
        msgs = db.execute(
            select(
                func.count(Message.seq),
                func.sum(case((Message.status == "delivered", 1), else_=0)),
                func.sum(case((Message.status == "dropped", 1), else_=0)),
                func.avg(case((Message.status == "delivered", Message.delay))),
                func.avg(Message.e2e),
                func.sum(case((Message.stale.is_(True), 1), else_=0)),
            ).where(Message.generated >= start, Message.generated < end)
        ).one()
        avg_fill = db.scalar(
            select(func.avg(Reading.fill)).where(
                Reading.ts >= start, Reading.ts < end, Reading.valid.is_(True)
            )
        )
    total_c = sum(n for n, _ in coll.values())
    delivered, dropped = int(msgs[1] or 0), int(msgs[2] or 0)
    return {
        "period": {"from": start, "to": end, "bucket": size},
        "kpis": {
            "collections": total_c,
            "litres": sum(x for _, x in coll.values()),
            "routes": sum(v["routes"] for v in vehicles),
            "distance": sum(v["distance"] for v in vehicles),
            "skipped": skipped or 0,
            "avgFill": avg_fill,
            "alerts": sum(alert_series.values()),
            "resolved": int(response[2] or 0),
            "mtta": response[0],
            "mttr": response[1],
            "messages": int(msgs[0] or 0),
            "delivered": delivered,
            "dropped": dropped,
            "success": 100 * delivered / (delivered + dropped)
            if delivered + dropped
            else None,
            "latency": msgs[3],
            "e2e": msgs[4],
            "stale": int(msgs[5] or 0),
        },
        "series": [
            {
                "ts": ts,
                "collections": coll.get(k, (0, 0))[0],
                "litres": coll.get(k, (0, 0))[1],
                "alerts": alert_series.get(k, 0),
                "fill": mean(fill.get(k, {}).values()),
                "areas": fill.get(k, {}),
                "messages": int(net[k][0]) if k in net else 0,
                "delivered": int(net[k][1] or 0) if k in net else 0,
                "dropped": int(net[k][2] or 0) if k in net else 0,
                "latency": net[k][3] if k in net else None,
                "e2e": net[k][4] if k in net else None,
            }
            for k, ts in slots
        ],
        "areas": sorted(by_area.values(), key=lambda a: a["area"]),
        "vehicles": vehicles,
        "categories": categories,
    }


# CSV exports -----------------------------------------------------------------


def iso(ts):
    return (
        ""
        if ts is None
        else datetime.fromtimestamp(ts, ZONE).isoformat(timespec="seconds")
    )


def num(v, digits=2):
    return "" if v is None else round(v, digits)


def stream(header, rows):
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    buffer.write("﻿")  # Excel-friendly UTF-8
    writer.writerow(header)
    for i, r in enumerate(rows):
        writer.writerow(r)
        if i % 500 == 0:
            yield buffer.getvalue()
            buffer.seek(0)
            buffer.truncate(0)
    yield buffer.getvalue()


def dataset(name, start, end):
    with transaction() as db:
        names = dict(db.execute(select(User.id, User.name)).all())
        if name == "collections":
            area = dict(db.execute(select(Container.id, Container.area)).all())
            yield ["time", "container", "neighborhood", "vehicle", "route", "litres"]
            for c in db.scalars(
                select(Collection)
                .where(Collection.ts >= start, Collection.ts < end)
                .order_by(Collection.ts)
                .execution_options(yield_per=2000)
            ):
                yield [
                    iso(c.ts),
                    c.device,
                    area.get(c.device, ""),
                    c.vehicle,
                    c.route or "",
                    c.litres,
                ]
        elif name == "readings":
            yield [
                "time",
                "container",
                "fill_percent",
                "battery_percent",
                "temperature_c",
                "valid",
            ]
            for r in db.execute(
                select(
                    Reading.ts,
                    Reading.device,
                    Reading.fill,
                    Reading.battery,
                    Reading.temp,
                    Reading.valid,
                )
                .where(Reading.ts >= start, Reading.ts < end)
                .order_by(Reading.ts)
                .execution_options(yield_per=5000)
            ):
                yield [
                    iso(r.ts),
                    r.device,
                    num(r.fill),
                    num(r.battery),
                    num(r.temp, 1),
                    int(bool(r.valid)),
                ]
        elif name == "alerts":
            yield [
                "id",
                "raised",
                "container",
                "category",
                "severity",
                "source",
                "status",
                "acknowledged",
                "acknowledged_by",
                "resolved",
                "resolved_by",
                "reported_by",
                "note",
            ]
            for a in db.scalars(
                select(Alert)
                .where(Alert.ts >= start, Alert.ts < end)
                .order_by(Alert.ts)
            ):
                yield [
                    a.id,
                    iso(a.ts),
                    a.device,
                    a.category,
                    a.severity,
                    a.source,
                    a.status,
                    iso(a.ack_at),
                    names.get(a.ack_by, ""),
                    iso(a.resolved_at),
                    names.get(a.resolved_by, ""),
                    names.get(a.created_by, ""),
                    a.note or "",
                ]
        elif name == "network":
            yield [
                "seq",
                "generated",
                "container",
                "profile",
                "status",
                "model_delay_ms",
                "end_to_end_ms",
                "processing_ms",
                "stale",
            ]
            for m in db.execute(
                select(
                    Message.seq,
                    Message.generated,
                    Message.device,
                    Message.profile,
                    Message.status,
                    Message.delay,
                    Message.e2e,
                    Message.processing,
                    Message.stale,
                )
                .where(Message.generated >= start, Message.generated < end)
                .order_by(Message.seq)
                .execution_options(yield_per=5000)
            ):
                yield [
                    m.seq,
                    iso(m.generated),
                    m.device,
                    m.profile,
                    m.status,
                    num(m.delay),
                    num(m.e2e),
                    num(m.processing, 3),
                    int(bool(m.stale)),
                ]
        elif name == "routes":
            yield [
                "id",
                "vehicle",
                "status",
                "created",
                "created_by",
                "started",
                "completed",
                "planned_km",
                "travelled_km",
                "litres",
                "stops",
                "collected",
                "skipped",
            ]
            for r in db.scalars(
                select(Route)
                .where(Route.created_at >= start, Route.created_at < end)
                .order_by(Route.created_at)
            ):
                counts = dict(
                    db.execute(
                        select(Stop.status, func.count(Stop.id))
                        .where(Stop.route == r.id)
                        .group_by(Stop.status)
                    ).all()
                )
                yield [
                    r.id,
                    r.vehicle,
                    r.status,
                    iso(r.created_at),
                    names.get(r.created_by, ""),
                    iso(r.started_at),
                    iso(r.completed_at),
                    num(r.distance / 1000, 3),
                    num(r.travelled / 1000, 3),
                    r.litres,
                    sum(counts.values()),
                    counts.get("collected", 0),
                    counts.get("skipped", 0),
                ]
        elif name == "containers":
            yield [
                "id",
                "address",
                "neighborhood",
                "lat",
                "lon",
                "capacity_l",
                "waste_type",
                "status",
                "installed",
                "fill_percent",
                "battery_percent",
                "online",
                "last_report",
                "last_collection",
            ]
            for b in db.scalars(select(Container).order_by(Container.id)):
                yield [
                    b.id,
                    b.address,
                    b.area,
                    b.lat,
                    b.lon,
                    b.capacity,
                    b.waste_type,
                    b.status,
                    iso(b.installed_at),
                    num(b.fill, 1),
                    num(b.battery, 1),
                    int(b.online),
                    iso(b.last),
                    iso(b.collected),
                ]
        elif name == "vehicles":
            yield [
                "id",
                "plate",
                "model",
                "capacity_l",
                "service_status",
                "status",
                "driver",
                "load_l",
                "stops_completed",
                "distance_km",
            ]
            for v in db.scalars(select(Vehicle).order_by(Vehicle.id)):
                yield [
                    v.id,
                    v.plate,
                    v.model,
                    v.capacity,
                    v.service_status,
                    v.status,
                    names.get(v.driver_id, ""),
                    v.load,
                    v.completed,
                    num(v.travelled / 1000, 2),
                ]
        elif name == "audit":
            yield ["time", "actor", "action", "target", "details", "ip"]
            for a in db.scalars(
                audit_query(None, None, None, start, end).order_by(AuditLog.ts)
            ):
                yield [
                    iso(a.ts),
                    a.actor,
                    a.action,
                    a.target or "",
                    "" if a.details is None else str(a.details),
                    a.ip or "",
                ]


DATASETS = {
    "collections",
    "readings",
    "alerts",
    "network",
    "routes",
    "containers",
    "vehicles",
    "audit",
}


@router.get("/exports/{name}.csv")
async def export(
    name: str,
    request: Request,
    period=Depends(time_range),
    user: Principal = Depends(staff),
):
    if name not in DATASETS:
        raise HTTPException(404, "Unknown dataset.")
    if name == "audit" and user.role != "admin":
        raise HTTPException(403, "You do not have permission for this action.")
    start, end = period
    with transaction() as db:
        record(
            db,
            user,
            "export.csv",
            name,
            {"from": iso(start), "to": iso(end)},
            ip=ip(request),
        )
    rows = dataset(name, start, end)
    header = next(rows)
    stamp = datetime.fromtimestamp(end, ZONE).strftime("%Y%m%d")
    return StreamingResponse(
        stream(header, rows),
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="prishtina-{name}-{stamp}.csv"'
        },
    )

"""Live operational snapshot, pushed to every signed-in client once per second."""

import math
import time

from sqlalchemy import func, select

from .models import (
    Alert,
    Collection,
    Container,
    Message,
    Route,
    SimState,
    Stop,
    User,
    Vehicle,
)
from .seed import AREAS, DEPOT

WINDOW = 900  # seconds of network telemetry summarised live


def row(obj, fields):
    return {name: getattr(obj, name) for name in fields.split()}


def percentile(values, q):
    if not values:
        return None
    ordered = sorted(values)
    return ordered[max(0, math.ceil(q * len(ordered)) - 1)]


def network_window(db, profile, now, window=WINDOW):
    rows = db.execute(
        select(
            Message.generated,
            Message.status,
            Message.delay,
            Message.e2e,
            Message.processing,
            Message.alert_delay,
            Message.stale,
            Message.profile,
        ).where(Message.generated >= now - window)
    ).all()
    mine = [r for r in rows if r.profile == profile]
    delivered = [r for r in mine if r.status == "delivered"]
    dropped = sum(r.status == "dropped" for r in mine)
    done = len(delivered) + dropped
    latency = [r.delay for r in delivered]
    e2e = [r.e2e for r in delivered if r.e2e is not None]
    processing = [r.processing for r in delivered if r.processing is not None]
    alerts = [r.alert_delay for r in delivered if r.alert_delay is not None]
    series = {}
    for r in mine:
        minute = int(r.generated // 60) * 60
        s = series.setdefault(minute, {"ts": minute, "sent": 0, "lost": 0, "lat": []})
        s["sent"] += 1
        if r.status == "dropped":
            s["lost"] += 1
        elif r.status == "delivered" and r.e2e is not None:
            s["lat"].append(r.e2e)
    return {
        "window": window,
        "generated": len(mine),
        "delivered": len(delivered),
        "dropped": dropped,
        "pending": len(mine) - done,
        "success": 100 * len(delivered) / done if done else None,
        "latency": sum(latency) / len(latency) if latency else None,
        "p95": percentile(e2e, 0.95),
        "e2e": sum(e2e) / len(e2e) if e2e else None,
        "processing": sum(processing) / len(processing) if processing else None,
        "alertDelay": sum(alerts) / len(alerts) if alerts else None,
        "stale": sum(bool(r.stale) for r in delivered),
        "rate": len(mine) / (window / 60),
        "series": [
            {
                "ts": s["ts"],
                "sent": s["sent"],
                "lost": s["lost"],
                "e2e": sum(s["lat"]) / len(s["lat"]) if s["lat"] else None,
            }
            for s in sorted(series.values(), key=lambda s: s["ts"])
        ],
    }


def vehicles(db):
    names = dict(db.execute(select(User.id, User.name)).all())
    out = []
    for v in db.scalars(select(Vehicle).order_by(Vehicle.id)):
        r = db.scalar(
            select(Route).where(Route.vehicle == v.id, Route.status == "active")
        )
        stops = (
            list(
                db.scalars(
                    select(Stop).where(Stop.route == r.id).order_by(Stop.position)
                )
            )
            if r
            else []
        )
        out.append(
            {
                **row(
                    v,
                    "id plate model lat lon capacity load status service_status completed travelled",
                ),
                "driver": {"id": v.driver_id, "name": names.get(v.driver_id)}
                if v.driver_id
                else None,
                "remaining": r.remaining if r else 0,
                "route": None
                if not r
                else {
                    "id": r.id,
                    "legs": r.geometry,
                    "leg": r.leg,
                    "distance": r.distance,
                    "litres": r.litres,
                    "startedAt": r.started_at,
                    "stops": [
                        {
                            "id": st.id,
                            "device": st.device,
                            "status": st.status,
                            "demand": st.demand,
                        }
                        for st in stops
                    ],
                },
            }
        )
    return out


def snapshot(db, broker):
    now = time.time()
    s = db.get(SimState, 1)
    bins = db.scalars(
        select(Container).where(Container.status != "retired").order_by(Container.id)
    ).all()
    open_alerts = db.scalars(
        select(Alert)
        .where(Alert.status == "open")
        .order_by(Alert.ts.desc(), Alert.id.desc())
        .limit(8)
    ).all()
    counts = dict(
        db.execute(
            select(Alert.severity, func.count(Alert.id))
            .where(Alert.status == "open")
            .group_by(Alert.severity)
        ).all()
    )
    day = now - (now + 3600) % 86400  # local midnight (CET)
    today = db.execute(
        select(
            func.count(Collection.id), func.coalesce(func.sum(Collection.litres), 0)
        ).where(Collection.ts >= day)
    ).one()
    events = [
        row(m, "seq device profile status delay e2e generated stale")
        for m in db.scalars(
            select(Message)
            .where(Message.status != "pending", Message.generated >= now - WINDOW)
            .order_by(Message.seq.desc())
            .limit(25)
        )
    ]
    return {
        "time": now,
        "sim": {
            "running": s.running,
            "acceleration": s.acceleration,
            "reportInterval": s.report_interval,
            "profile": s.profile,
            "profiles": s.profiles,
            "epoch": s.epoch,
        },
        "broker": broker,
        "depot": DEPOT,
        "areas": list(AREAS),
        "bins": [
            row(
                b,
                "id address area lat lon fill capacity battery temp last online collected status waste_type",
            )
            for b in bins
        ],
        "vehicles": vehicles(db),
        "alerts": {
            "open": sum(counts.values()),
            "critical": counts.get("critical", 0),
            "warning": counts.get("warning", 0),
            "latest": [
                row(a, "id device category severity ts status source")
                for a in open_alerts
            ],
        },
        "today": {"collections": today[0], "litres": int(today[1] or 0)},
        "events": events,
        "network": network_window(db, s.profile, now),
        "plan": s.plan,
    }

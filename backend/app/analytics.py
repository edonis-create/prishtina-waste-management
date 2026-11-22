from sqlalchemy import case, func, select
from .models import (
    Alert,
    Collection,
    Container,
    Message,
    Reading,
    Route,
    SessionState,
    Stop,
    Vehicle,
)
from .seed import AREAS


def row(obj, fields):
    return {name: getattr(obj, name) for name in fields.split()}


def snapshot(db, broker):
    s = db.get(SessionState, 1)
    bins = list(db.scalars(select(Container).order_by(Container.id)))
    vehicles = []
    for v in db.scalars(select(Vehicle).order_by(Vehicle.id)):
        r = db.scalar(select(Route).where(Route.vehicle == v.id))
        vehicles.append(
            {
                **row(v, "id lat lon capacity load status completed travelled"),
                "remaining": r.remaining if r else 0,
                "route": None
                if not r
                else {
                    "legs": r.geometry,
                    "stops": [
                        st.device
                        for st in db.scalars(
                            select(Stop)
                            .where(Stop.route == r.id)
                            .order_by(Stop.position)
                        )
                    ],
                },
            }
        )
    alerts = [
        row(a, "id device category severity ts status")
        for a in db.scalars(
            select(Alert).order_by(Alert.ts.desc(), Alert.id.desc()).limit(200)
        )
    ]
    activity = [
        row(c, "id device vehicle ts litres")
        for c in db.scalars(select(Collection).order_by(Collection.id.desc()).limit(20))
    ]
    events = [
        row(m, "seq device profile status delay e2e processing alert_delay stale")
        for m in db.scalars(
            select(Message)
            .where(Message.status != "pending")
            .order_by(Message.seq.desc())
            .limit(30)
        )
    ]
    network = {}
    for name in s.profiles:
        q = select(
            func.count(Message.seq),
            func.sum(case((Message.status == "delivered", 1), else_=0)),
            func.sum(case((Message.status == "dropped", 1), else_=0)),
            func.avg(case((Message.status == "delivered", Message.delay))),
            func.avg(Message.processing),
            func.avg(Message.e2e),
            func.avg(Message.alert_delay),
            func.sum(case((Message.stale, 1), else_=0)),
        ).where(Message.profile == name)
        n, delivered, dropped, delay, processing, e2e, alert_delay, stale = db.execute(
            q
        ).one()
        delivered, dropped = delivered or 0, dropped or 0
        network[name] = {
            "generated": n,
            "delivered": delivered,
            "dropped": dropped,
            "pending": n - delivered - dropped,
            "success": 100 * delivered / (delivered + dropped)
            if delivered + dropped
            else None,
            "latency": delay,
            "processing": processing,
            "e2e": e2e,
            "alertDelay": alert_delay,
            "stale": stale or 0,
        }
    trend = []
    hour = int(s.clock // 3600) * 3600
    for i in range(7):
        lo = hour - (6 - i) * 3600
        fill = db.scalar(
            select(func.avg(Reading.fill)).where(
                Reading.valid, Reading.ts >= lo, Reading.ts < lo + 3600
            )
        )
        collects = db.scalar(
            select(func.count(Collection.id)).where(
                Collection.ts >= lo, Collection.ts < lo + 3600
            )
        )
        trend.append({"ts": lo, "fill": fill, "collections": collects})
    return {
        "session": row(s, "epoch seed tick running speed clock profile profiles demo"),
        "broker": broker,
        "bins": [
            row(b, "id area lat lon fill capacity battery temp last online collected")
            for b in bins
        ],
        "vehicles": vehicles,
        "areas": list(AREAS),
        "alerts": alerts,
        "openAlerts": db.scalar(
            select(func.count(Alert.id)).where(Alert.status == "Open")
        ),
        "collections": activity,
        "events": events,
        "network": network,
        "trend": trend,
        "plan": s.plan,
        "comparison": s.comparison,
        "totalCollections": db.scalar(select(func.count(Collection.id))),
    }

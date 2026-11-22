import random
import uuid
from sqlalchemy import delete

from simulator.network import PROFILES
from .alerts import assess, flag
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

START = 1795075200.0  # 19 November 2026, 08:00 UTC
DEPOT = (42.6508, 21.1506)
AREAS = {
    "Qendra": (42.66036, 21.16064),
    "Ulpiana": (42.6504, 21.16068),
    "Dardania": (42.65184, 21.15370),
    "Lakrishte": (42.65596, 21.15171),
    "Bregu i Diellit": (42.64995, 21.16878),
    "Kalabria": (42.64316, 21.14602),
    "Arbëria": (42.66199, 21.15011),
    "Tophane": (42.66821, 21.16062),
}


def reset(db, seed=2026):
    for table in (
        Message,
        Alert,
        Collection,
        Stop,
        Route,
        Reading,
        Vehicle,
        Container,
        SessionState,
    ):
        db.execute(delete(table))
    db.expunge_all()
    rng = random.Random(seed)
    state = SessionState(
        id=1, epoch=uuid.uuid4().hex, clock=START, seed=seed, profiles=PROFILES
    )
    db.add(state)
    for i in range(60):
        area = list(AREAS)[i % 8]
        lat, lon = AREAS[area]
        fill = round(rng.uniform(17, 96), 1)
        battery = round(rng.uniform(36, 99), 1) if i != 22 else 16.4
        b = Container(
            id=f"PR-{i + 1:03d}",
            area=area,
            lat=round(lat + rng.uniform(-0.0035, 0.0035), 6),
            lon=round(lon + rng.uniform(-0.0048, 0.0048), 6),
            capacity=rng.choice([660, 770, 1100]),
            fill=fill,
            physical=fill,
            temp=round(rng.uniform(15, 23), 1),
            battery=battery,
            online=i not in (14, 43),
            last=START,
            physical_at=START,
        )
        db.add(b)
        db.flush()
        # Synthetic prehistory supports distribution and trend charts at first boot.
        for h in range(7):
            db.add(
                Reading(
                    device=b.id,
                    ts=START - (6 - h) * 3600,
                    fill=max(0, fill - (6 - h) * 1.3),
                    battery=battery,
                    temp=b.temp,
                )
            )
        assess(db, b, START)
        flag(db, b.id, "Sensor offline", not b.online, START)
    for i in range(3):
        db.add(
            Vehicle(
                id=f"TRK-0{i + 1}", lat=DEPOT[0] + i * 0.0003, lon=DEPOT[1] - i * 0.0002
            )
        )
    db.flush()
    return state

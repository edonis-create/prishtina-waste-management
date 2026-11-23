"""Seed accounts, assets and a realistic operational history ending at the current time.

All operational data is synthetic. Users and the audit log survive a dataset reset.
"""

import heapq
import math
import random
import time
import uuid

from sqlalchemy import delete, func, insert, select

from simulator.network import DEFAULT_PROFILE, PROFILES, STALE_MS, impair
from simulator.sensors import deposit, local_hour, temperature
from . import config
from .alerts import SEVERITY
from .models import (
    Alert,
    Collection,
    Container,
    Message,
    Reading,
    Route,
    SimState,
    Stop,
    User,
    Vehicle,
)
from .roads import metres
from .security import hash_password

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
WASTE_TYPES = ["mixed", "recycling", "organic", "glass"]
CAPACITIES = [120, 240, 660, 770, 1100, 2500, 3000, 5000]
FLEET = [
    ("TRK-01", "01-245-AB", "Mercedes-Benz Econic 2630"),
    ("TRK-02", "01-318-AC", "MAN TGS 26.320"),
    ("TRK-03", "01-472-AD", "Volvo FE 320"),
]
TEST_USERS = [
    (None, "Arben Gashi", "admin"),
    ("dispatcher@prishtina.local", "Drita Berisha", "dispatcher"),
    ("driver1@prishtina.local", "Blerim Hoxha", "driver"),
    ("driver2@prishtina.local", "Valon Kelmendi", "driver"),
    ("driver3@prishtina.local", "Fatlind Morina", "driver"),
    ("viewer@prishtina.local", "Teuta Shala", "viewer"),
]
HISTORY_MODEL = "Historical record · direct distance × 1.25"
SHIFT_THRESHOLD = 70
MPS, SERVICE = 7, 45


def ensure_users(db, now=None):
    """Create the initial accounts on an empty user table."""
    if db.scalar(select(func.count(User.id))):
        return False
    now = now or time.time()
    accounts = TEST_USERS if config.SEED_TEST_USERS else TEST_USERS[:1]
    for email, name, role in accounts:
        admin = email is None
        db.add(
            User(
                email=config.ADMIN_EMAIL if admin else email,
                name=name,
                role=role,
                password_hash=hash_password(
                    config.ADMIN_PASSWORD if admin else config.SEED_PASSWORD
                ),
                active=True,
                language="en",
                created_at=now,
            )
        )
    db.flush()
    return True


def reset(db, seed=2026, now=None, days=None):
    """Replace all operational data with a fresh seeded dataset and history."""
    now = time.time() if now is None else now
    days = config.HISTORY_DAYS if days is None else days
    for table in (
        Message,
        Alert,
        Collection,
        Stop,
        Route,
        Reading,
        Vehicle,
        Container,
        SimState,
    ):
        db.execute(delete(table))
    db.expunge_all()
    rng = random.Random(seed)
    state = SimState(
        id=1,
        epoch=uuid.uuid4().hex,
        seed=seed,
        seq=0,
        clock=now,
        running=True,
        acceleration=config.SIM_ACCELERATION,
        report_interval=config.SIM_REPORT_INTERVAL,
        profile=DEFAULT_PROFILE,
        profiles={k: dict(v) for k, v in PROFILES.items()},
        seeded_at=now,
    )
    db.add(state)
    bins = []
    for i in range(60):
        area = list(AREAS)[i % 8]
        lat, lon = AREAS[area]
        b = Container(
            id=f"PR-{i + 1:03d}",
            address=f"Pika {i // 8 + 1:02d}, {area}",
            area=area,
            lat=round(lat + rng.uniform(-0.0035, 0.0035), 6),
            lon=round(lon + rng.uniform(-0.0048, 0.0048), 6),
            capacity=rng.choice([660, 770, 1100]),
            waste_type=rng.choices(WASTE_TYPES, weights=[6, 2, 1, 1])[0],
            status="active",
            installed_at=now - rng.uniform(120, 900) * 86400,
            fill_rate=round(0.8 + (i + 1) % 7 * 0.26, 2),
            fill=0,
            physical=0,
            battery=round(rng.uniform(36, 99), 1) if i != 22 else 16.4,
            temp=18,
            online=True,
            last=now,
            next_report=now + rng.uniform(1, state.report_interval),
        )
        db.add(b)
        bins.append(b)
    drivers = {
        u.email: u.id for u in db.scalars(select(User).where(User.role == "driver"))
    }
    vehicles = []
    for i, (vid, plate, model) in enumerate(FLEET):
        v = Vehicle(
            id=vid,
            plate=plate,
            model=model,
            capacity=7500,
            driver_id=drivers.get(f"driver{i + 1}@prishtina.local"),
            service_status="active",
            lat=DEPOT[0] + i * 0.0003,
            lon=DEPOT[1] - i * 0.0002,
            status="available",
        )
        db.add(v)
        vehicles.append(v)
    db.flush()
    if days > 0:
        History(db, state, bins, vehicles, rng, now, days).run()
    return state


class History:
    """Event-driven backfill: hourly sensor reports, outages and a daily 07:00 collection shift."""

    def __init__(self, db, state, bins, vehicles, rng, now, days):
        self.db, self.state, self.bins, self.vehicles = db, state, bins, vehicles
        self.rng, self.now = rng, now
        self.start = (int(now // 3600) - days * 24) * 3600
        self.profile = state.profiles[state.profile]
        self.fill = {b.id: (rng.uniform(5, 45), self.start) for b in bins}
        self.known = {b.id: self.fill[b.id][0] for b in bins}
        self.offline = set()
        self.active = {}
        self.alerts, self.messages, self.readings = [], [], []
        self.stops, self.collections = [], []
        self.heap, self.order = [], 0
        staff = self.db.scalars(
            select(User.id)
            .where(User.role.in_(["dispatcher", "admin"]))
            .order_by(User.role.desc())
        ).first()
        self.dispatcher = staff

    def push(self, ts, kind, *data):
        self.order += 1
        heapq.heappush(self.heap, (ts, self.order, kind, data))

    def level(self, b, ts):
        value, since = self.fill[b.id]
        if ts > since:
            value = min(
                100.0,
                value + deposit(b.fill_rate, local_hour(since), ts - since, self.rng),
            )
        self.fill[b.id] = (value, ts)
        return value

    def open(self, device, category, ts):
        key = (device, category)
        if key in self.active:
            return False
        ack = None
        if 6 <= local_hour(ts) < 22 and self.dispatcher and self.rng.random() < 0.75:
            ack = ts + self.rng.uniform(180, 2400)
        a = dict(
            device=device,
            category=category,
            severity=SEVERITY[category],
            source="system",
            ts=ts,
            status="open",
            active=True,
            note=None,
            created_by=None,
            ack_by=None,
            ack_at=ack,
            resolved_by=None,
            resolved_at=None,
        )
        self.alerts.append(a)
        self.active[key] = a
        return True

    def close(self, device, category, ts):
        a = self.active.pop((device, category), None)
        if a:
            a.update(active=False, status="resolved", resolved_at=ts)

    def assess(self, b, fill, ts):
        opened = False
        for category, condition in (
            ("Overflow", fill >= 98),
            ("Nearly full", 80 <= fill < 98),
        ):
            if condition:
                opened |= self.open(b.id, category, ts)
            else:
                self.close(b.id, category, ts)
        return opened

    def report(self, b, ts):
        fill = self.level(b, ts)
        glitch = self.rng.random() < 0.0006
        value = 137.0 if glitch else fill
        battery = round(b.battery + (self.now - ts) / 86400 * 0.06, 4)
        temp = temperature(local_hour(ts), self.rng)
        self.state.seq += 1
        seq = self.state.seq
        delay, dropped, _ = impair(
            self.profile, self.state.seed, seq, ts * 1000, 0, 140
        )
        message = dict(
            seq=seq,
            device=b.id,
            epoch=self.state.epoch,
            profile=self.state.profile,
            generated=ts,
            due=ts + delay / 1000,
            delay=delay,
            status="dropped",
            stale=False,
            alert=value >= 98,
            processing=None,
            e2e=None,
            alert_delay=None,
            payload=dict(
                epoch=self.state.epoch,
                seq=seq,
                device=b.id,
                ts=ts,
                fill=round(value, 3),
                battery=battery,
                temp=temp,
            ),
        )
        self.messages.append(message)
        if dropped:
            return
        processing = self.rng.uniform(0.8, 3.5)
        # Broker hop, ingestion queue and database commit, as measured on the live stack.
        e2e = delay + processing + self.rng.uniform(18, 48)
        message.update(
            status="delivered", processing=processing, e2e=e2e, stale=e2e > STALE_MS
        )
        self.readings.append(
            dict(
                device=b.id,
                ts=ts,
                fill=round(value, 3),
                battery=battery,
                temp=temp,
                valid=not glitch,
            )
        )
        if glitch:
            opened = self.open(b.id, "Abnormal reading", ts)
        else:
            self.close(b.id, "Abnormal reading", ts)
            self.known[b.id] = fill
            self.last[b.id] = ts
            opened = self.assess(b, fill, ts)
        if opened:
            message["alert_delay"] = e2e

    def shift(self, ts):
        # Dispatch uses the last reported fill, like the live planner.
        candidates = sorted(
            (
                b
                for b in self.bins
                if b.id not in self.offline and self.known[b.id] >= SHIFT_THRESHOLD
            ),
            key=lambda b: -self.known[b.id],
        )
        room = [v.capacity for v in self.vehicles]
        groups = [[] for _ in self.vehicles]
        for b in candidates:
            vol = math.ceil(self.known[b.id] / 100 * b.capacity * 1.08)
            k = max(range(len(room)), key=room.__getitem__)
            if room[k] >= vol:
                room[k] -= vol
                groups[k].append((b, vol))
        for v, group in zip(self.vehicles, groups):
            if not group:
                continue
            clock = ts + self.rng.uniform(0, 900)
            route = Route(
                vehicle=v.id,
                status="completed",
                created_at=ts - self.rng.uniform(600, 1800),
                created_by=self.dispatcher,
                started_at=clock,
                distance=0,
                remaining=0,
                travelled=0,
                litres=0,
                leg=len(group) + 1,
                geometry=[],
                lengths=[],
                model=HISTORY_MODEL,
            )
            self.db.add(route)
            self.db.flush()
            pos, todo, distance = DEPOT, list(group), 0.0
            position = 0
            while todo:
                b, vol = min(todo, key=lambda x: metres(pos, (x[0].lat, x[0].lon)))
                todo.remove((b, vol))
                d = metres(pos, (b.lat, b.lon)) * 1.25
                distance += d
                clock += d / MPS
                stop = dict(
                    route=route.id,
                    device=b.id,
                    position=position,
                    demand=vol,
                    status="pending",
                    litres=None,
                    completed_at=None,
                    note=None,
                )
                self.stops.append(stop)
                self.push(clock, "collect", b, v, route, stop)
                clock += SERVICE
                position += 1
                pos = (b.lat, b.lon)
            d = metres(pos, DEPOT) * 1.25
            distance += d
            clock += d / MPS
            route.distance = route.travelled = round(distance)
            route.completed_at = clock
            v.travelled += distance

    def collect(self, ts, b, v, route, stop):
        fill = self.level(b, ts)
        litres = min(stop["demand"], math.ceil(fill / 100 * b.capacity))
        residual = self.rng.uniform(0, 2.5)
        self.fill[b.id] = (residual, ts)
        self.known[b.id] = residual
        self.last[b.id] = ts
        self.collected[b.id] = ts
        stop.update(status="collected", litres=litres, completed_at=ts)
        route.litres += litres
        v.completed += 1
        self.collections.append(
            dict(device=b.id, vehicle=v.id, route=route.id, ts=ts, litres=litres)
        )
        self.readings.append(
            dict(
                device=b.id,
                ts=ts,
                fill=round(residual, 3),
                battery=b.battery,
                temp=b.temp,
                valid=True,
            )
        )
        self.assess(b, residual, ts)

    def run(self):
        rng, now = self.rng, self.now
        self.last = {b.id: self.start for b in self.bins}
        self.collected = {}
        for b in self.bins:
            self.push(self.start + rng.uniform(0, 3600), "report", b)
        for day in range(self.start - 86400, int(now) + 86400, 86400):
            # 07:00 Prishtina time (CET)
            ts = day - day % 86400 + 6 * 3600
            if self.start <= ts and ts + 5 * 3600 < now:
                self.push(ts, "shift")
        for i, b in enumerate(self.bins):
            t = self.start
            while t < now:
                t += rng.expovariate(1 / (9 * 86400))
                if t + 8 * 3600 < now:
                    self.push(t, "offline", b, t + rng.uniform(1, 6) * 3600)
            if i in (14, 43):
                self.push(now - rng.uniform(2, 8) * 3600, "offline", b, None)
        while self.heap and self.heap[0][0] < now:
            ts, _, kind, data = heapq.heappop(self.heap)
            if kind == "report":
                b = data[0]
                if b.id not in self.offline:
                    self.report(b, ts)
                self.push(ts + 3600 * rng.uniform(0.9, 1.1), "report", b)
            elif kind == "shift":
                self.shift(ts)
            elif kind == "collect":
                self.collect(ts, *data)
            elif kind == "offline":
                b, until = data
                if b.id not in self.offline:
                    self.offline.add(b.id)
                    self.open(b.id, "Sensor offline", ts)
                    if until:
                        self.push(until, "online", b)
            elif kind == "online":
                b = data[0]
                self.offline.discard(b.id)
                self.close(b.id, "Sensor offline", ts)
        low = self.bins[22]
        self.open(low.id, "Low battery", now - 3.2 * 86400)
        self.finish()

    def finish(self):
        now = self.now
        for b in self.bins:
            b.physical = round(self.level(b, now), 3)
            b.fill = round(self.known[b.id], 3)
            b.last = self.last[b.id]
            b.collected = self.collected.get(b.id)
            b.online = b.id not in self.offline
            b.temp = temperature(local_hour(now), self.rng)
            b.last_seq = self.state.seq
        for a in self.alerts:
            if a["ack_at"] is not None:
                limit = a["resolved_at"] if a["resolved_at"] is not None else now
                if a["ack_at"] < limit:
                    a["ack_by"] = self.dispatcher
                    if a["active"]:
                        a["status"] = "acknowledged"
                else:
                    a["ack_at"] = None
        self.db.flush()
        for model, rows in (
            (Message, self.messages),
            (Reading, self.readings),
            (Stop, self.stops),
            (Collection, self.collections),
            (Alert, self.alerts),
        ):
            for i in range(0, len(rows), 5000):
                self.db.execute(insert(model), rows[i : i + 5000])

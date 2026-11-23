import json
import time

from pydantic import BaseModel, ConfigDict, Field

from simulator.network import STALE_MS, impair
from .alerts import assess, flag
from .models import Container, Message, Reading, SimState


class Sample(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False, extra="forbid")
    epoch: str
    seq: int = Field(ge=0)
    device: str
    ts: float
    fill: float
    battery: float = Field(ge=0, le=100)
    temp: float


def generate(db, state, b, fill, battery, temp, now=None):
    """Queue one sensor report in the outbox after applying the active link profile."""
    now = time.time() if now is None else now
    state.seq += 1
    seq = state.seq
    payload = Sample(
        epoch=state.epoch,
        seq=seq,
        device=b.id,
        ts=now,
        fill=round(fill, 3),
        battery=round(battery, 4),
        temp=temp,
    ).model_dump()
    size = len(json.dumps(payload, separators=(",", ":")).encode())
    delay, drop, free = impair(
        state.profiles[state.profile],
        state.seed,
        seq,
        now * 1000,
        state.link_free,
        size,
    )
    state.link_free = free
    row = Message(
        seq=seq,
        device=b.id,
        epoch=state.epoch,
        profile=state.profile,
        generated=now,
        due=now + delay / 1000,
        delay=delay,
        status="dropped" if drop else "pending",
        payload=payload,
        alert=fill >= 98 or fill < 0 or temp > 55 or battery < 20,
    )
    db.add(row)
    return row


def ingest(db, payload, received=None):
    entered = time.time()
    start = time.perf_counter()
    msg = Sample.model_validate(payload)
    state = db.get(SimState, 1)
    if not state or msg.epoch != state.epoch:
        return False
    row = db.get(Message, msg.seq)
    if (
        not row
        or row.status != "pending"
        or row.device != msg.device
        or row.payload != payload
    ):
        return False
    b = db.get(Container, msg.device)
    if not b:
        return False
    valid = 0 <= msg.fill <= 100 and -30 <= msg.temp <= 55
    db.add(
        Reading(
            device=b.id,
            ts=msg.ts,
            fill=msg.fill,
            battery=msg.battery,
            temp=msg.temp,
            valid=valid,
        )
    )
    arrived = time.time() if received is None else received
    transit = max(0, (arrived - row.generated) * 1000)
    old = msg.seq < b.floor_seq or msg.seq <= b.last_seq
    row.stale = old or transit > STALE_MS
    opened = False
    if not old and b.status != "retired":
        b.last_seq = msg.seq
        opened |= flag(db, b.id, "Delayed telemetry", row.stale, msg.ts)
        opened |= flag(db, b.id, "Abnormal reading", not valid, msg.ts)
        if valid:
            b.fill, b.battery, b.temp, b.last = msg.fill, msg.battery, msg.temp, msg.ts
            opened |= assess(db, b, msg.ts)
    row.status = "delivered"
    db.flush()
    row.processing = (time.perf_counter() - start) * 1000
    row.e2e = max(0, (entered - row.generated) * 1000) + row.processing
    row.alert_delay = row.e2e if opened else None
    return True

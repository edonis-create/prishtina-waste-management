"""Persistent application model. Distances are metres, volumes litres, times Unix seconds (UTC)."""

from sqlalchemy import (
    Boolean,
    Column,
    Float,
    ForeignKey,
    Index,
    Integer,
    JSON,
    String,
    Text,
)
from sqlalchemy.orm import DeclarativeBase


class Base(DeclarativeBase):
    pass


ROLES = ("admin", "dispatcher", "driver", "viewer")


class Meta(Base):
    __tablename__ = "app_meta"
    key = Column(String(64), primary_key=True)
    value = Column(String(255), nullable=False)


class User(Base):
    __tablename__ = "users"
    id = Column(Integer, primary_key=True)
    email = Column(String(254), nullable=False, unique=True)
    name = Column(String(120), nullable=False)
    role = Column(String(16), nullable=False)
    phone = Column(String(40), nullable=True)
    password_hash = Column(String(255), nullable=False)
    active = Column(Boolean, nullable=False, default=True)
    language = Column(String(5), nullable=False, default="en")
    must_change_password = Column(Boolean, nullable=False, default=False)
    failed_logins = Column(Integer, nullable=False, default=0)
    locked_until = Column(Float, nullable=True)
    created_at = Column(Float, nullable=False)
    last_login = Column(Float, nullable=True)


class AuthSession(Base):
    __tablename__ = "auth_sessions"
    id = Column(String(64), primary_key=True)  # SHA-256 of the bearer token
    user_id = Column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    csrf = Column(String(64), nullable=False)
    created_at = Column(Float, nullable=False)
    expires_at = Column(Float, nullable=False)
    last_seen = Column(Float, nullable=False)
    ip = Column(String(64), nullable=True)
    user_agent = Column(String(255), nullable=True)


class AuditLog(Base):
    __tablename__ = "audit_log"
    id = Column(Integer, primary_key=True)
    ts = Column(Float, nullable=False, index=True)
    user_id = Column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    actor = Column(String(254), nullable=True)
    action = Column(String(64), nullable=False, index=True)
    target = Column(String(120), nullable=True)
    details = Column(JSON, nullable=True)
    ip = Column(String(64), nullable=True)


class SimState(Base):
    __tablename__ = "simulation_state"
    id = Column(Integer, primary_key=True)
    epoch = Column(String(32), nullable=False)
    seed = Column(Integer, nullable=False, default=2026)
    seq = Column(Integer, nullable=False, default=0)
    clock = Column(Float, nullable=False)
    last_tick = Column(Float, nullable=True)
    running = Column(Boolean, nullable=False, default=True)
    acceleration = Column(Float, nullable=False, default=10)
    report_interval = Column(Float, nullable=False, default=60)
    profile = Column(String(32), nullable=False)
    profiles = Column(JSON, nullable=False)
    link_free = Column(Float, nullable=False, default=0)
    comparison = Column(JSON, nullable=True)
    plan = Column(JSON, nullable=True)
    seeded_at = Column(Float, nullable=False)
    pruned_at = Column(Float, nullable=True)


class Container(Base):
    __tablename__ = "containers"
    id = Column(String(16), primary_key=True)
    address = Column(String(160), nullable=False)
    area = Column(String(64), nullable=False, index=True)
    lat = Column(Float, nullable=False)
    lon = Column(Float, nullable=False)
    capacity = Column(Integer, nullable=False)
    waste_type = Column(String(24), nullable=False, default="mixed")
    status = Column(String(16), nullable=False, default="active")
    installed_at = Column(Float, nullable=False)
    fill_rate = Column(Float, nullable=False, default=1.2)  # % per hour at 1x
    fill = Column(Float, nullable=False)  # last valid reported fill
    physical = Column(Float, nullable=False)  # ground-truth simulated fill
    battery = Column(Float, nullable=False)
    temp = Column(Float, nullable=False)
    online = Column(Boolean, nullable=False, default=True)
    reconnect = Column(Float, nullable=True)
    last = Column(Float, nullable=False)
    next_report = Column(Float, nullable=False, default=0)
    last_seq = Column(Integer, nullable=False, default=-1)
    floor_seq = Column(Integer, nullable=False, default=0)
    collected = Column(Float, nullable=True)


class Reading(Base):
    __tablename__ = "sensor_readings"
    id = Column(Integer, primary_key=True)
    device = Column(String(16), ForeignKey("containers.id"), nullable=False)
    ts = Column(Float, nullable=False, index=True)
    fill = Column(Float, nullable=False)
    battery = Column(Float)
    temp = Column(Float)
    valid = Column(Boolean, default=True)
    __table_args__ = (Index("ix_readings_device_time", "device", "ts"),)


class Vehicle(Base):
    __tablename__ = "vehicles"
    id = Column(String(16), primary_key=True)
    plate = Column(String(16), nullable=False, unique=True)
    model = Column(String(80), nullable=False, default="")
    capacity = Column(Integer, nullable=False, default=7500)
    driver_id = Column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    service_status = Column(String(16), nullable=False, default="active")
    lat = Column(Float, nullable=False)
    lon = Column(Float, nullable=False)
    load = Column(Integer, nullable=False, default=0)
    status = Column(String(16), nullable=False, default="available")
    completed = Column(Integer, nullable=False, default=0)
    travelled = Column(Float, nullable=False, default=0)


class Route(Base):
    __tablename__ = "routes"
    id = Column(Integer, primary_key=True)
    vehicle = Column(String(16), ForeignKey("vehicles.id"), nullable=False, index=True)
    status = Column(String(16), nullable=False, default="active", index=True)
    created_at = Column(Float, nullable=False, index=True)
    created_by = Column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    started_at = Column(Float, nullable=True)
    completed_at = Column(Float, nullable=True)
    distance = Column(Float, nullable=False)
    remaining = Column(Float, nullable=False)
    travelled = Column(Float, nullable=False, default=0)
    litres = Column(Integer, nullable=False, default=0)
    leg = Column(Integer, nullable=False, default=0)
    along = Column(Float, nullable=False, default=0)
    service = Column(Float, nullable=False, default=0)
    geometry = Column(JSON, nullable=False)
    lengths = Column(JSON, nullable=False)
    model = Column(String(80), nullable=False)


class Stop(Base):
    __tablename__ = "route_stops"
    id = Column(Integer, primary_key=True)
    route = Column(Integer, ForeignKey("routes.id"), index=True, nullable=False)
    device = Column(String(16), ForeignKey("containers.id"), nullable=False)
    position = Column(Integer, nullable=False)
    demand = Column(Integer, nullable=False)
    status = Column(String(16), nullable=False, default="pending")
    litres = Column(Integer, nullable=True)
    completed_at = Column(Float, nullable=True)
    note = Column(String(255), nullable=True)


class Collection(Base):
    __tablename__ = "collection_events"
    id = Column(Integer, primary_key=True)
    device = Column(String(16), ForeignKey("containers.id"), nullable=False, index=True)
    vehicle = Column(String(16), ForeignKey("vehicles.id"), nullable=False)
    route = Column(Integer, ForeignKey("routes.id"), nullable=True)
    ts = Column(Float, nullable=False, index=True)
    litres = Column(Integer, nullable=False)


class Alert(Base):
    __tablename__ = "alerts"
    id = Column(Integer, primary_key=True)
    device = Column(String(16), ForeignKey("containers.id"), nullable=False, index=True)
    category = Column(String(40), nullable=False)
    severity = Column(String(16), nullable=False)
    source = Column(String(16), nullable=False, default="system")
    ts = Column(Float, nullable=False, index=True)
    status = Column(String(16), nullable=False, default="open", index=True)
    active = Column(Boolean, nullable=False, default=True)
    note = Column(Text, nullable=True)
    created_by = Column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    ack_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    ack_at = Column(Float, nullable=True)
    resolved_by = Column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    resolved_at = Column(Float, nullable=True)


class Message(Base):
    __tablename__ = "network_telemetry_events"
    seq = Column(Integer, primary_key=True, autoincrement=False)
    device = Column(String(16), ForeignKey("containers.id"), nullable=False)
    epoch = Column(String(32), nullable=False)
    profile = Column(String(32), nullable=False, index=True)
    generated = Column(Float, nullable=False, index=True)
    due = Column(Float, nullable=False)
    delay = Column(Float, nullable=False)
    status = Column(String(16), nullable=False, index=True)
    stale = Column(Boolean, default=False)
    alert = Column(Boolean, default=False)
    processing = Column(Float)
    e2e = Column(Float)
    alert_delay = Column(Float)
    payload = Column(JSON, nullable=False)

"""Persisted digital-twin state. Distances are metres and volumes are litres."""

from sqlalchemy import Boolean, Column, Float, ForeignKey, Index, Integer, JSON, String
from sqlalchemy.orm import DeclarativeBase


class Base(DeclarativeBase):
    pass


class SessionState(Base):
    __tablename__ = "simulation_sessions"
    id = Column(Integer, primary_key=True)
    epoch = Column(String, nullable=False)
    seed = Column(Integer, default=2026)
    tick = Column(Integer, default=0)
    clock = Column(Float, nullable=False)
    running = Column(Boolean, default=True)
    speed = Column(Float, default=4)
    profile = Column(String, default="5G-like")
    profiles = Column(JSON, nullable=False)
    link_free = Column(Float, default=0)
    comparison = Column(JSON, nullable=True)
    plan = Column(JSON, nullable=True)
    demo = Column(JSON, nullable=True)


class Container(Base):
    __tablename__ = "containers"
    id = Column(String, primary_key=True)
    area = Column(String, nullable=False, index=True)
    lat = Column(Float, nullable=False)
    lon = Column(Float, nullable=False)
    capacity = Column(Integer, nullable=False)
    fill = Column(Float, nullable=False)
    physical = Column(Float, nullable=False)
    battery = Column(Float, nullable=False)
    temp = Column(Float, nullable=False)
    online = Column(Boolean, default=True)
    reconnect = Column(Integer, default=0)
    last = Column(Float, nullable=False)
    physical_at = Column(Float, nullable=False)
    last_seq = Column(Integer, default=-1)
    floor_seq = Column(Integer, default=0)
    collected = Column(Float, nullable=True)


class Reading(Base):
    __tablename__ = "sensor_readings"
    id = Column(Integer, primary_key=True)
    device = Column(String, ForeignKey("containers.id"), nullable=False)
    ts = Column(Float, nullable=False)
    fill = Column(Float, nullable=False)
    battery = Column(Float)
    temp = Column(Float)
    valid = Column(Boolean, default=True)
    __table_args__ = (Index("ix_readings_device_time", "device", "ts"),)


class Vehicle(Base):
    __tablename__ = "vehicles"
    id = Column(String, primary_key=True)
    lat = Column(Float, nullable=False)
    lon = Column(Float, nullable=False)
    capacity = Column(Integer, default=7500)
    load = Column(Integer, default=0)
    status = Column(String, default="Ready")
    completed = Column(Integer, default=0)
    travelled = Column(Float, default=0)


class Route(Base):
    __tablename__ = "routes"
    id = Column(Integer, primary_key=True)
    vehicle = Column(String, ForeignKey("vehicles.id"), unique=True)
    distance = Column(Float, nullable=False)
    remaining = Column(Float, nullable=False)
    leg = Column(Integer, default=0)
    along = Column(Float, default=0)
    service = Column(Float, default=0)
    geometry = Column(JSON, nullable=False)
    lengths = Column(JSON, nullable=False)
    model = Column(String, nullable=False)


class Stop(Base):
    __tablename__ = "route_stops"
    id = Column(Integer, primary_key=True)
    route = Column(Integer, ForeignKey("routes.id"), index=True)
    device = Column(String, ForeignKey("containers.id"))
    position = Column(Integer, nullable=False)
    demand = Column(Integer, nullable=False)
    done = Column(Boolean, default=False)


class Collection(Base):
    __tablename__ = "collection_events"
    id = Column(Integer, primary_key=True)
    device = Column(String, ForeignKey("containers.id"), nullable=False)
    vehicle = Column(String, ForeignKey("vehicles.id"), nullable=False)
    ts = Column(Float, nullable=False, index=True)
    litres = Column(Integer, nullable=False)


class Alert(Base):
    __tablename__ = "alerts"
    id = Column(Integer, primary_key=True)
    device = Column(String, ForeignKey("containers.id"), nullable=False)
    category = Column(String, nullable=False)
    severity = Column(String, nullable=False)
    ts = Column(Float, nullable=False, index=True)
    status = Column(String, default="Open")
    active = Column(Boolean, default=True)


class Message(Base):
    __tablename__ = "network_telemetry_events"
    seq = Column(Integer, primary_key=True, autoincrement=False)
    device = Column(String, ForeignKey("containers.id"), nullable=False)
    session = Column(Integer, ForeignKey("simulation_sessions.id"), default=1)
    epoch = Column(String, nullable=False)
    profile = Column(String, nullable=False, index=True)
    generated = Column(Float, nullable=False)
    due = Column(Float, nullable=False)
    delay = Column(Float, nullable=False)
    status = Column(String, nullable=False, index=True)
    stale = Column(Boolean, default=False)
    alert = Column(Boolean, default=False)
    processing = Column(Float)
    e2e = Column(Float)
    alert_delay = Column(Float)
    payload = Column(JSON, nullable=False)

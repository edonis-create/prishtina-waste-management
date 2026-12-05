import logging
import os
import re
from contextlib import contextmanager

from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.orm import sessionmaker

from .models import Base, Meta

log = logging.getLogger(__name__)

SCHEMA_VERSION = "2"
# Tables from the 1.x classroom release and this release, children before parents.
KNOWN_TABLES = [
    "network_telemetry_events",
    "alerts",
    "collection_events",
    "route_stops",
    "routes",
    "sensor_readings",
    "vehicles",
    "containers",
    "simulation_sessions",
    "simulation_state",
    "audit_log",
    "auth_sessions",
    "users",
    "app_meta",
]

url = os.getenv("DATABASE_URL", "sqlite:///./prishtina.db")
# Hosted Postgres (e.g. Render) hands out postgres:// URLs; use the installed psycopg 3 driver.
url = re.sub(r"^postgres(?:ql)?://", "postgresql+psycopg://", url)
engine = create_engine(
    url,
    pool_pre_ping=True,
    **(
        {"connect_args": {"check_same_thread": False}}
        if url.startswith("sqlite")
        else {}
    ),
)
Session = sessionmaker(engine, expire_on_commit=False)


if url.startswith("sqlite"):

    @event.listens_for(engine, "connect")
    def enable_foreign_keys(connection, _):
        connection.execute("PRAGMA foreign_keys=ON")
        connection.execute("PRAGMA journal_mode=WAL")


@contextmanager
def transaction():
    with Session.begin() as db:
        yield db


def dialect(db):
    return db.get_bind().dialect.name


def initialize():
    """Create the schema. An older or unknown schema is replaced, since all operational data is simulated."""
    with engine.begin() as conn:
        tables = set(inspect(conn).get_table_names())
        version = None
        if "app_meta" in tables:
            version = conn.execute(
                text("SELECT value FROM app_meta WHERE key = 'schema_version'")
            ).scalar()
        if tables & set(KNOWN_TABLES) and version != SCHEMA_VERSION:
            log.warning(
                "Database schema %s differs from %s; recreating application tables.",
                version or "1.x",
                SCHEMA_VERSION,
            )
            cascade = " CASCADE" if engine.dialect.name == "postgresql" else ""
            for name in KNOWN_TABLES:
                if name in tables:
                    conn.execute(text(f'DROP TABLE IF EXISTS "{name}"{cascade}'))
        if engine.dialect.name == "postgresql":
            conn.execute(text("CREATE EXTENSION IF NOT EXISTS postgis"))
        Base.metadata.create_all(conn)
        if engine.dialect.name == "postgresql":
            conn.execute(
                text("""CREATE INDEX IF NOT EXISTS ix_container_location ON containers
                USING gist ((ST_SetSRID(ST_MakePoint(lon, lat),4326)::geography))""")
            )
    with transaction() as db:
        meta = db.get(Meta, "schema_version")
        if meta:
            meta.value = SCHEMA_VERSION
        else:
            db.add(Meta(key="schema_version", value=SCHEMA_VERSION))

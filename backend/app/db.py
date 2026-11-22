import os
from contextlib import contextmanager

from sqlalchemy import create_engine, event, text
from sqlalchemy.orm import sessionmaker

from .models import Base

url = os.getenv("DATABASE_URL", "sqlite:///./prishtina.db")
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


def initialize():
    with engine.begin() as conn:
        if engine.dialect.name == "postgresql":
            conn.execute(text("CREATE EXTENSION IF NOT EXISTS postgis"))
        Base.metadata.create_all(conn)
        if engine.dialect.name == "postgresql":
            conn.execute(
                text("""CREATE INDEX IF NOT EXISTS ix_container_location ON containers
                USING gist ((ST_SetSRID(ST_MakePoint(lon, lat),4326)::geography))""")
            )

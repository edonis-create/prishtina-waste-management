import asyncio
import logging
import time
from contextlib import asynccontextmanager, suppress
from typing import Literal

from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from fastapi.openapi.docs import get_swagger_ui_html
from swagger_ui_bundle import swagger_ui_path
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select

from simulator.network import replay
from . import demo, fleet
from .analytics import row, snapshot
from .db import initialize, transaction
from .link import Broker
from .models import Alert, Container, Reading, SessionState
from .routing import optimize
from .seed import reset
from .simulation import sensor_action, step

log = logging.getLogger(__name__)
broker = Broker()
clients = set()


async def engine_loop():
    while True:
        await asyncio.sleep(1)
        try:
            with transaction() as db:
                state = db.get(SessionState, 1)
                if state.running:
                    step(db, state)
                    demo.advance(db, state, 1)
            if clients:
                with transaction() as db:
                    current = snapshot(db, broker.connected)
                for queue in clients.copy():
                    if queue.full():
                        queue.get_nowait()
                    queue.put_nowait(current)
        except Exception:
            log.exception("Simulation tick failed")


@asynccontextmanager
async def lifespan(app):
    initialize()
    with transaction() as db:
        if not db.get(SessionState, 1):
            reset(db)
    broker.queue = asyncio.Queue()
    broker.start()
    tasks = [
        asyncio.create_task(fn())
        for fn in [broker.dispatch, broker.consume, engine_loop]
    ]
    yield
    for task in tasks:
        task.cancel()
    for task in tasks:
        with suppress(asyncio.CancelledError):
            await task
    broker.stop()


app = FastAPI(
    docs_url=None,
    redoc_url=None,
    title="Prishtina Smart Waste",
    version="1.0.0",
    description="Local synthetic urban waste digital twin. All measurements are simulated.",
    lifespan=lifespan,
)


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class SimulationInput(Input):
    action: Literal["start", "pause", "reset", "speed"]
    speed: float | None = Field(default=None, ge=1, le=360)


class SensorInput(Input):
    action: Literal["emergency", "disconnect", "restore", "anomaly", "override"]
    value: float | None = Field(default=None, ge=0, le=100)


class Profile(Input):
    latency: float = Field(ge=0, le=5000)
    jitter: float = Field(ge=0, le=3000)
    loss: float = Field(ge=0, le=100)
    throughput: float = Field(ge=0.001, le=10000)


class ProfileInput(Input):
    name: Literal["4G-like", "5G-like"]
    settings: Profile | None = None


class ReplayInput(Input):
    count: int = Field(default=600, ge=1, le=6000)
    burst: int = Field(default=12, ge=1, le=600)
    seed: int = Field(default=2026, ge=0, le=99999999)


class RouteInput(Input):
    threshold: float = Field(default=80, ge=0, le=100)
    approximate: bool = False


class VehicleInput(Input):
    action: Literal["assign", "start", "pause", "resume", "reset"]


class DemoInput(Input):
    action: Literal["start", "pause", "resume", "end"]


@app.exception_handler(ValueError)
async def bad_command(request: Request, exc: ValueError):
    return JSONResponse(status_code=409, content={"detail": str(exc)})


def operator(db):
    s = db.get(SessionState, 1)
    if s.demo and not s.demo["finished"]:
        raise ValueError("End the classroom demo to use manual controls.")
    return s


@app.get("/api/health")
async def health():
    with transaction() as db:
        state = db.get(SessionState, 1)
        return {"database": bool(state), "mqtt": broker.connected, "time": time.time()}


@app.get("/api/state")
async def get_state():
    with transaction() as db:
        return snapshot(db, broker.connected)


@app.get("/api/containers/{device}/history")
async def history(device: str):
    with transaction() as db:
        if not db.get(Container, device):
            raise HTTPException(404, "Unknown container")
        return [
            row(r, "ts fill temp battery valid")
            for r in db.scalars(
                select(Reading)
                .where(Reading.device == device)
                .order_by(Reading.id.desc())
                .limit(150)
            )
        ]


@app.post("/api/simulation")
async def simulation(cmd: SimulationInput):
    with transaction() as db:
        s = operator(db)
        if cmd.action == "reset":
            reset(db, s.seed)
        elif cmd.action == "speed":
            if cmd.speed is None:
                raise ValueError("Choose a simulation speed.")
            s.speed = cmd.speed
        else:
            s.running = cmd.action == "start"
    return {"ok": True}


@app.post("/api/containers/{device}/control")
async def sensor(device: str, cmd: SensorInput):
    with transaction() as db:
        sensor_action(db, operator(db), device, cmd.action, cmd.value)
    return {"ok": True}


@app.post("/api/routes/optimize")
async def plan(cmd: RouteInput):
    with transaction() as db:
        return optimize(db, operator(db), cmd.threshold, cmd.approximate)


@app.post("/api/vehicles/{vehicle}/control")
async def vehicle_command(vehicle: str, cmd: VehicleInput):
    with transaction() as db:
        fleet.command(db, operator(db), vehicle, cmd.action)
    return {"ok": True}


@app.post("/api/network/profile")
async def profile(cmd: ProfileInput):
    with transaction() as db:
        s = operator(db)
        s.profile = cmd.name
        if cmd.settings:
            s.profiles = {**s.profiles, cmd.name: cmd.settings.model_dump()}
    return {"ok": True}


@app.post("/api/network/compare")
async def compare(cmd: ReplayInput):
    with transaction() as db:
        s = operator(db)
        s.comparison = replay(s.profiles, cmd.seed, cmd.count, cmd.burst)
        return s.comparison


@app.post("/api/alerts/{id}/acknowledge")
async def acknowledge(id: int):
    with transaction() as db:
        a = db.get(Alert, id)
        if not a:
            raise HTTPException(404, "Unknown alert")
        if a.status == "Open":
            a.status = "Acknowledged"
    return {"ok": True}


@app.post("/api/demo")
async def presentation(cmd: DemoInput):
    with transaction() as db:
        s = db.get(SessionState, 1)
        if cmd.action == "start":
            demo.start(db)
        elif cmd.action == "end":
            s.demo = None
        elif s.demo and not s.demo["finished"]:
            s.running = cmd.action == "resume"
            s.demo = {**s.demo, "paused": not s.running}
        else:
            raise ValueError("Start a classroom presentation first.")
    return {"ok": True}


@app.websocket("/ws")
async def websocket(ws: WebSocket):
    await ws.accept()
    queue = asyncio.Queue(maxsize=1)
    clients.add(queue)
    try:
        with transaction() as db:
            current = snapshot(db, broker.connected)
        await ws.send_json(current)
        while True:
            await ws.send_json(await queue.get())
    except (WebSocketDisconnect, RuntimeError, OSError):
        pass
    finally:
        clients.discard(queue)


app.mount("/api-assets", StaticFiles(directory=swagger_ui_path), name="openapi-assets")


@app.get("/docs", include_in_schema=False)
async def docs():
    return get_swagger_ui_html(
        openapi_url="/openapi.json",
        title="Prishtina API",
        swagger_js_url="/api-assets/swagger-ui-bundle.js",
        swagger_css_url="/api-assets/swagger-ui.css",
        swagger_favicon_url="/api-assets/favicon-32x32.png",
    )

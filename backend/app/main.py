import asyncio
import logging
import time
from contextlib import asynccontextmanager, suppress

from fastapi import Depends, FastAPI, Request, WebSocket, WebSocketDisconnect
from fastapi.exceptions import RequestValidationError
from fastapi.openapi.docs import get_swagger_ui_html
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import delete
from swagger_ui_bundle import swagger_ui_path

from . import config
from .api import admin, assets, auth, driver, operations, reports, users
from .db import initialize, transaction
from .live import snapshot
from .models import AuthSession, Message, Reading, SimState
from .runtime import broker, clients
from .security import EVERYONE, Principal, require, resolve
from .seed import ensure_users, reset
from .simulation import stagger_reports, step

log = logging.getLogger(__name__)
logging.basicConfig(
    level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s"
)


def prune(db, state, now):
    """Hourly retention of high-volume telemetry tables."""
    if state.pruned_at and now - state.pruned_at < 3600:
        return
    state.pruned_at = now
    db.execute(
        delete(Message).where(
            Message.generated < now - config.TELEMETRY_RETENTION_DAYS * 86400,
            Message.status != "pending",
        )
    )
    db.execute(
        delete(Reading).where(Reading.ts < now - config.READING_RETENTION_DAYS * 86400)
    )
    db.execute(delete(AuthSession).where(AuthSession.expires_at < now))


async def engine_loop():
    while True:
        await asyncio.sleep(1)
        try:
            now = time.time()
            with transaction() as db:
                state = db.get(SimState, 1)
                step(db, state, now)
                prune(db, state, now)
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
        if ensure_users(db):
            log.info("Created initial user accounts.")
        state = db.get(SimState, 1)
        if not state:
            log.info("Seeding %s days of operational history…", config.HISTORY_DAYS)
            state = reset(db)
        state.last_tick = None
        stagger_reports(db, state)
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
    title=config.APP_NAME,
    version=config.VERSION,
    description="Municipal waste-collection operations for Prishtina. Sensor, fleet and 5G network data are simulated.",
    lifespan=lifespan,
)


@app.exception_handler(ValueError)
async def conflict(request: Request, exc: ValueError):
    return JSONResponse(status_code=409, content={"detail": str(exc)})


@app.exception_handler(RequestValidationError)
async def invalid(request: Request, exc: RequestValidationError):
    errors = exc.errors()
    first = errors[0] if errors else {}
    field = ".".join(str(x) for x in first.get("loc", [])[1:])
    message = first.get("msg", "Invalid request.")
    return JSONResponse(
        status_code=422,
        content={
            "detail": f"{field}: {message}" if field else message,
            "errors": errors,
        },
    )


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "same-origin")
    if request.url.path.startswith("/api/"):
        response.headers.setdefault("Cache-Control", "no-store")
    return response


for module in (auth, users, assets, operations, driver, admin, reports):
    app.include_router(module.router)


@app.get("/api/health", tags=["System"])
async def health():
    with transaction() as db:
        state = db.get(SimState, 1)
        return {
            "status": "ok",
            "version": config.VERSION,
            "database": bool(state),
            "mqtt": broker.connected,
            "time": time.time(),
        }


@app.get("/api/live", tags=["System"])
async def live_state(_: Principal = Depends(require(*EVERYONE))):
    with transaction() as db:
        return snapshot(db, broker.connected)


@app.websocket("/ws")
async def websocket(ws: WebSocket):
    origin = ws.headers.get("origin")
    if origin and origin.split("://", 1)[-1] != ws.headers.get("host"):
        await ws.close(code=4403)
        return
    with transaction() as db:
        user = resolve(db, ws.cookies.get(config.COOKIE_NAME))
    if not user:
        await ws.close(code=4401)
        return
    await ws.accept()
    queue = asyncio.Queue(maxsize=1)
    clients.add(queue)
    try:
        with transaction() as db:
            current = snapshot(db, broker.connected)
        await ws.send_json(current)
        while True:
            data = await queue.get()
            # Re-validate periodically so revoked sessions are disconnected.
            if int(data["time"]) % 30 == 0:
                with transaction() as db:
                    if not resolve(db, ws.cookies.get(config.COOKIE_NAME)):
                        await ws.close(code=4401)
                        return
            await ws.send_json(data)
    except (WebSocketDisconnect, RuntimeError, OSError):
        pass
    finally:
        clients.discard(queue)


app.mount("/api-assets", StaticFiles(directory=swagger_ui_path), name="openapi-assets")


@app.get("/docs", include_in_schema=False)
async def docs():
    return get_swagger_ui_html(
        openapi_url="/openapi.json",
        title="Prishtina Smart Waste API",
        swagger_js_url="/api-assets/swagger-ui-bundle.js",
        swagger_css_url="/api-assets/swagger-ui.css",
        swagger_favicon_url="/api-assets/favicon-32x32.png",
    )

"""Serve the built frontend and the API on one origin (native launch without Docker)."""

from pathlib import Path

from fastapi import HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.main import app

dist = Path(__file__).resolve().parents[1] / "frontend" / "dist"
app.mount("/assets", StaticFiles(directory=dist / "assets"), name="assets")
app.mount("/map", StaticFiles(directory=dist / "map"), name="map")


@app.get("/{path:path}", include_in_schema=False)
async def spa(path: str):
    if path.startswith("api/"):
        raise HTTPException(404, "Not found")
    file = dist / path
    if path and file.is_file() and dist in file.resolve().parents:
        return FileResponse(file)
    return FileResponse(dist / "index.html")

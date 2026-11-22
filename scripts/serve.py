"""Serve the built frontend and API on one origin for native classroom setups."""

from pathlib import Path

from fastapi.staticfiles import StaticFiles
from app.main import app

dist = Path(__file__).resolve().parents[1] / "frontend" / "dist"
app.mount("/", StaticFiles(directory=dist, html=True), name="dashboard")

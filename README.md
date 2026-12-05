# Prishtina Smart Waste

**Zhvillimi i një aplikacioni për rrjetat 5G për të ndihmuar me shërbimin e pastrimit të Prishtinës**
Development of a 5G-enabled application for improving waste collection services in Prishtina

A role-based operations platform for municipal waste collection. Dispatchers monitor smart containers in real time, plan capacity-constrained routes on the Prishtina street network, dispatch vehicles and handle alerts. Drivers work their route from a phone-friendly view. Managers follow performance in reports and export the data. Administrators manage users, assets and the simulation environment, and every action is recorded in an audit log.

The application runs entirely on your machine. **The 5G radio link, the sensors and the vehicle movement are simulated**; everything above them (MQTT messaging, ingestion, database, routing, APIs and UI) is real software. Timestamps follow the real clock, and the database is seeded with 14 days of realistic history so reports and charts have data from the first start.

## Quick start

Requirements: Docker Desktop (macOS/Windows) or Docker Engine with Compose v2 (Linux). The first build needs internet access; afterwards the stack runs offline.

```bash
cp .env.example .env    # optional: adjust ports, passwords and simulation settings
docker compose up --build
```

| Service | Address |
| --- | --- |
| Web application | http://localhost:8080 |
| API health | http://localhost:8000/api/health |
| Interactive API reference | http://localhost:8000/docs |

First start creates the accounts below, generates the history (a few seconds) and starts the simulation. An existing database from the 1.x classroom release is detected and replaced automatically.

### Local test accounts

All accounts use the password set in `SEED_USER_PASSWORD` (see `.env.example` for the default). The administrator's email and password can be overridden with `ADMIN_EMAIL` and `ADMIN_PASSWORD`. Set `SEED_TEST_USERS=0` to create only the administrator.

| Role | Email | Name | What they can do |
| --- | --- | --- | --- |
| Administrator | `admin@prishtina.local` | Arben Gashi | Everything, including users, assets, simulation console and audit log |
| Dispatcher | `dispatcher@prishtina.local` | Drita Berisha | Plan and assign routes, start/pause/cancel vehicles, acknowledge and resolve alerts |
| Driver | `driver1@prishtina.local` … `driver3@…` | Blerim Hoxha, Valon Kelmendi, Fatlind Morina | Work their own assigned route (TRK-01…03), skip stops, report field issues |
| Viewer | `viewer@prishtina.local` | Teuta Shala | Read-only access to operations, network and reports |

These are local test credentials. Change them (or set `SEED_TEST_USERS=0` before the first start) for anything beyond a local machine.

## What's in the app

| Area | Highlights |
| --- | --- |
| **Dashboard** | KPIs (containers online, collection demand, average fill, vehicles on route, open alerts, volume collected today), live map, collection priority queue, fleet status, latest alerts, 5G link health, 7-day trend. |
| **Live map** | Offline OpenStreetMap-based map of Prishtina with every container, vehicle and active route; filter by neighborhood and condition. |
| **Containers** | Searchable, sortable register with fill, battery, condition and alert counts. Detail drawer with fill history (24 h/48 h/7 d), recent alerts and collections. Admins add, edit, move to maintenance, retire containers and replace batteries. CSV export. |
| **Fleet** | Vehicle cards with driver, load, route progress and weekly distance; dispatcher controls (start, pause, resume, cancel). Admins add vehicles and assign drivers. |
| **Route planning** | OR-Tools capacitated vehicle routing on the street graph versus a nearest-neighbor baseline; choose threshold, distance model and vehicles; assign one or all routes. Route history with per-stop outcomes. |
| **Alerts** | Overflow, nearly full, offline, low battery, abnormal reading, delayed telemetry and driver field reports. Filter, search, bulk-acknowledge, resolve with notes; automatic resolution when the condition clears. |
| **5G network** | Rolling 15-minute KPIs (delivery success, radio latency, end-to-end and P95 latency, late reports, message rate), per-minute chart and recent telemetry. |
| **Reports** | 24 h / 7 d / 30 d / custom periods: collections and volume, fill levels overall and per neighborhood, network delivery and latency, alerts by category, response times, per-area and per-vehicle tables. CSV exports for collections, routes, readings, alerts, network telemetry, containers, vehicles and (admins) the audit log. |
| **My route (driver)** | Phone-first view of the assigned route: next stop, progress, ETA, start/pause/resume, skip a stop with a reason, report an issue. |
| **Users (admin)** | Create users with a temporary password, change roles, disable accounts, reset passwords, unlock, sign out everywhere. |
| **Simulation console (admin)** | Pause/resume, process acceleration (1×–360×), sensor reporting interval, edit and switch 5G/4G/NB-IoT link profiles, run a seeded profile benchmark, inject sensor faults (fill override, overflow, invalid reading, disconnect/restore), regenerate the dataset. |
| **Audit log (admin)** | Every sign-in, failed sign-in, lockout and change with actor, target, details and client address. |
| **Account** | Profile, language (English/Shqip), password change and active sessions. |

The interface is available in **English and Albanian**; each user's choice is stored on their account.

## What is simulated

| Real | Simulated |
| --- | --- |
| MQTT broker (Mosquitto) and two MQTT clients, QoS 1, outbox with retry and deduplication | Sensor fill, temperature and battery readings (diurnal deposition model per container) |
| FastAPI backend, PostgreSQL + PostGIS, WebSocket live updates | The radio link: latency, jitter, loss and a shared uplink queue per profile (not a 3GPP stack) |
| OR-Tools route optimization on an OpenStreetMap street graph | Vehicle GPS positions moving along planned routes; random sensor outages |
| Authentication, roles, audit, reports and exports | The seeded 14-day history and the 60 container / 3 vehicle asset base |

`SIM_ACCELERATION` (default 10×) speeds up waste deposition, battery drain and vehicle movement so that a working session shows activity within minutes; timestamps are always real. Set it to 1 in the simulation console for real-time behaviour.

## Configuration

Copy `.env.example` to `.env`. The most relevant variables:

| Variable | Default | Purpose |
| --- | --- | --- |
| `WEB_PORT`, `API_PORT` | 8080, 8000 | Ports bound on 127.0.0.1 |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | `admin@prishtina.local`, seed password | First administrator |
| `SEED_TEST_USERS`, `SEED_USER_PASSWORD` | 1, see `.env.example` | Create the dispatcher/driver/viewer test accounts |
| `SEED_HISTORY_DAYS` | 14 | Days of history generated on first start |
| `SIM_ACCELERATION`, `SIM_REPORT_INTERVAL` | 10, 60 s | Simulation speed-up and sensor reporting interval |
| `SESSION_HOURS`, `COOKIE_SECURE` | 12, 0 | Session lifetime; set `COOKIE_SECURE=1` behind HTTPS |
| `DB_PASSWORD` | `classroom` | Internal database password (applied when the volume is first created) |

Retention: network telemetry older than 30 days and sensor readings older than 60 days are pruned hourly (`TELEMETRY_RETENTION_DAYS`, `READING_RETENTION_DAYS`).

## Security model

- Passwords are hashed with scrypt; policy: at least 10 characters with letters and digits. New and reset accounts must choose a new password.
- Server-side sessions in an `HttpOnly`, `SameSite=Strict` cookie; revocable per device; password changes sign out other sessions.
- CSRF protection: every state-changing request needs the per-session token header and a same-origin `Origin`.
- Brute-force protection: per-account lockout after 5 failures (15 minutes) and a per-address sign-in throttle.
- Role checks on every API endpoint and on the WebSocket; the UI hides what a role cannot use.
- The ports bind to 127.0.0.1. For a shared deployment put the stack behind HTTPS, set `COOKIE_SECURE=1`, change all default passwords and disable the test accounts.

## Deploy on Render

[`render.yaml`](render.yaml) is a Render Blueprint: one Docker web service built from [`render/Dockerfile`](render/Dockerfile) (web app, API and an MQTT broker on localhost in one container) and a Render Postgres database, both on the free plan in Frankfurt.

1. In the Render Dashboard choose **New → Blueprint** and connect this repository.
2. Enter `ADMIN_PASSWORD` and `SEED_USER_PASSWORD` when asked: private passwords of at least 10 characters with letters and digits. The service refuses to start with the documented default password. They are applied only when the database is first created.
3. Apply. The first deploy builds the image and seeds the history; the app is then at `https://<service-name>.onrender.com`.

Free-plan limits: the web service sleeps after 15 minutes without traffic (the simulation pauses and the next visit takes about a minute to wake it), and a free database expires 30 days after creation. Choose paid instance types in `render.yaml` or the Dashboard for an always-on deployment. Telemetry retention is shortened to 7 and 14 days there to stay within the free 1 GB database.

## Architecture

React 18 + TypeScript + Vite (React Router, Zustand, Leaflet, Recharts, Lucide) · FastAPI + Pydantic + SQLAlchemy · PostgreSQL 17 / PostGIS · Mosquitto 2 · OR-Tools · Nginx. See [architecture and data model](docs/architecture.md), [5G network model](docs/network-simulation.md) and [map provenance and licensing](docs/map.md).

```
backend/app/        API routers (api/), auth & security, simulation, routing, fleet, seeding, reports
simulator/          link emulator (5G/4G/NB-IoT profiles) and sensor physics
frontend/src/       pages/, components/, lib/ (API client, auth, live stream), i18n/ (en, sq)
infrastructure/     Mosquitto config and the bundled OSM street graph
```

## Development

Backend (Python 3.12+):

```bash
python3.12 -m venv .venv && . .venv/bin/activate
pip install -r backend/requirements-dev.txt
pytest -q
ruff check backend simulator scripts
```

Frontend (Node 22+), with the Docker stack (or a native backend) running on port 8000:

```bash
cd frontend
npm ci
npm run dev          # http://localhost:5173, proxies /api and /ws to :8000
npm test
npm run lint
npm run build
```

End-to-end smoke test against a running stack:

```bash
cd frontend && npx playwright install chromium && npm run test:e2e
```

### Native launch without Docker

Run Mosquitto on 127.0.0.1:1883, build the frontend, then from the repository root:

```bash
PYTHONPATH=.:backend python -m uvicorn scripts.serve:app --host 127.0.0.1 --port 8000
```

Without `DATABASE_URL` the backend uses a local SQLite file. The web app and API are then both on http://localhost:8000.

## Troubleshooting

| Symptom | Action |
| --- | --- |
| Port already in use | Change `WEB_PORT` / `API_PORT` in `.env`. |
| "Broker reconnecting" | `docker compose logs mqtt backend`. Reports stay in the outbox and are delivered when the broker returns. |
| Locked out after failed sign-ins | Wait 15 minutes or have an administrator unlock the account under Users. |
| Forgot the admin password | `docker compose down -v` recreates everything from `.env` (all data is lost). |
| No containers qualify for a plan | Lower the fill threshold, or wait: bins fill continuously at the configured acceleration. |
| Want a clean dataset | Simulation console → Regenerate test data (users and the audit log are kept). |

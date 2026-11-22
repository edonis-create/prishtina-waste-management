# Prishtina Smart Waste

**Zhvillimi i një aplikacioni për rrjetat 5G për të ndihmuar me shërbimin e pastrimit të Prishtinës**
Development of a 5G-Enabled Application for Improving Waste Collection Services in Prishtina

A local, interactive digital twin for a university course in 5G Mobile Networks. Sixty software sensors in eight Prishtina neighborhoods send synthetic telemetry through a configurable link emulator and a real Mosquitto broker. Three collection vehicles follow capacity-constrained routes on an offline street network. Every operational measurement, asset location and profile assumption is simulated. The street geography comes from OpenStreetMap.

## Run the demonstration

Install Docker Desktop with Linux containers (Windows/macOS) or Docker Engine and Compose v2 (Linux). The first build needs internet for the base images, Python wheels, npm packages and image layers. Use a laptop with a recent browser and enough free storage for Docker images and the database. The ready-to-use map, routable street graph, fonts and Swagger UI are local at runtime. No account, API key, physical modem or external routing service is required.

Extract the entire project and open a terminal in the directory containing `docker-compose.yml`.

```bash
docker compose up --build
```

| Service | Local address |
| --- | --- |
| Dashboard | http://localhost:8080 |
| API health and broker status | http://localhost:8000/api/health |
| Interactive API reference | http://localhost:8000/docs |
| OpenAPI schema | http://localhost:8000/openapi.json |

Wait for **MQTT connected**. Click **Start Classroom Demo**, then **Start guided demo**. Starting the demo replaces the current scenario. The guided run lasts approximately five minutes, with pause, resume and restart controls. The presenter notes include a short Albanian speaking script for each stage. [Classroom guide](docs/classroom-demo.md)

### Rehearse offline

Run the initial build on the presentation laptop. Then stop the stack with `docker compose down`, disconnect external internet and start the same images locally.

```bash
docker compose up --no-build --pull never
```

The PostgreSQL named volume retains readings, network outcomes, dispatch plans, demo progress and vehicle positions across restarts. **Sensor simulator → Reset scenario → Confirm reset** replaces the active data with seed 2026. A new database seeds automatically on first boot. The simulator begins running at 4×. Closed application windows do not pause the backend. Stop the stack at the end of the class.

### Configuration

Copy `.env.example` to `.env` to change the localhost ports before starting. The local classroom password is a default for the internal database. If changing it before first boot, use URL-safe characters. The broker and database stay inside the Compose network. The API and dashboard bind to loopback. The application assumes one trusted presenter and a single backend worker.

## Operator controls

| Screen | What to do |
| --- | --- |
| Overview | Read current collection demand, fill, fleet activity and network status. Click a queued container to inspect it. Operational insights use stored readings and collection events. |
| City map | Filter by neighborhood, minimum fill and connectivity. Open a circle or inventory ID for coordinates, fill, battery, temperature, timestamp and recent history. Use the location control to fit the filtered bins. |
| Sensor simulator | Pause or resume the municipal clock, change speed, override a sensor, fill it to capacity, disconnect it, restore it or inject an invalid reading. An invalid reading enters history and opens an alert while preserving the last valid value. |
| Route planner | Choose a threshold and distance model, then **Optimize routes**. Compare the feasible nearest-neighbor baseline and the OR-Tools result. Assign individual vehicle routes. |
| Fleet management | Start, pause or resume an assigned vehicle. Each vehicle interpolates along the road geometry, transfers waste at a stop, spends 45 scenario seconds servicing it, then heads to the next stop. Returning to the depot unloads the vehicle. Reset explicitly returns a truck and releases its route. |
| Network lab | Edit a profile and press **Apply live profile** to affect future sensor transmissions. **Run paired comparison** executes both profiles against the same seeded workload. Read the modelled, processing, end-to-end and alert timings separately. |
| Alerts | Review open, acknowledged or resolved records. Acknowledge a specific warning. Acknowledgement silences the outstanding notification while preserving its history. |

The colors use green for fill below 55%, amber for 55–79.99%, coral for at least 80%, and gray for disconnected devices. An overflow alert begins at 98%, while **Emergency fill** injects 100%. The latest received fill stays visible for disconnected devices. Routing excludes them.

## Architecture and technologies

React, TypeScript, Vite, Tailwind, shadcn-style local Button with Radix Slot, Lucide, Zustand, Leaflet and Recharts implement the dashboard. FastAPI, Pydantic and SQLAlchemy own commands, validation and persistence. Python simulates devices, MQTT distributes reports, OR-Tools optimizes routes and WebSockets stream consistent snapshots. PostgreSQL enables PostGIS and builds a spatial index on device positions. Dijkstra shortest paths on a bundled directed OSM graph supply both route distances and the geometry used for vehicle movement.

The project contains `frontend/`, `backend/app/`, `backend/tests/`, `simulator/`, `infrastructure/`, `scripts/` and `docs/`. For implementation details see [architecture and data model](docs/architecture.md), [network experiment](docs/network-simulation.md), and [map provenance, licensing and road assumptions](docs/map.md).

## Development and tests

Use Python 3.12+ and Node 22+. From the repository root on macOS/Linux:

```bash
python -m venv .venv
. .venv/bin/activate
python -m pip install -r backend/requirements-dev.txt
pytest -q
ruff check backend simulator scripts
cd frontend
npm ci
npm test
npm run lint
npm run build
```

On Windows PowerShell, activate with `.\.venv\Scripts\Activate.ps1`. Frontend development uses `npm run dev` with an API and broker already running. Vite proxies API requests and WebSocket upgrades to port 8000.

### Native launch without Docker

Install and start Mosquitto 2 locally on its default loopback port 1883. Install the Python and frontend dependencies above, build the frontend, then return to the repository root. Without `DATABASE_URL`, the native launch persists the same model in a local SQLite database.

```bash
PYTHONPATH=.:backend python -m uvicorn scripts.serve:app --host 127.0.0.1 --port 8000
```

In PowerShell set `$env:PYTHONPATH=".;backend"` first, then run the same `python -m uvicorn` command. Both the built dashboard and API are now on port 8000. To use native PostgreSQL, create a UTF-8 database, install PostGIS and provide `DATABASE_URL=postgresql+psycopg://USER:PASSWORD@127.0.0.1:5432/DATABASE`. The database role must be able to create the extension or the administrator must enable it first.

### Full classroom acceptance

Run these on a disposable scenario. Each acceptance test starts a new seeded session. Keep the stack running. The browser test uses the complete five-minute sequence and checks route feasibility, overflow, movement, collection, profile comparison, restart and offline resource use.

```bash
# From frontend/, with the Compose dashboard on port 8080
npx playwright install chromium
npm run test:e2e
```

Use `BASE_URL` to select another dashboard origin or `CHROMIUM_PATH` to select an installed Chromium. The first browser install needs internet. A separate integration verifier runs directly against the API and its WebSocket stream with the real MQTT and database services:

```bash
python scripts/verify_classroom.py --base http://127.0.0.1:8000
```

## Troubleshooting

| Symptom | Action |
| --- | --- |
| Port already in use | Change `WEB_PORT` or `API_PORT` in `.env`, then rerun Compose and open that localhost port. |
| Waiting for the API | Run `docker compose ps` and `docker compose logs backend postgres`. Check database readiness, available disk and extension initialization. |
| Broker reconnecting | Check `docker compose logs mqtt backend`. Due reports remain pending during a broker outage. A restored link drains pending records and can create delayed-telemetry alerts. |
| No feasible routes | Lower the fill threshold, restore eligible devices or release a vehicle. The planner excludes offline bins and reserved stops. |
| Truck stationary | Assign a route, start collection and resume the scenario clock. The service interval also produces a stationary vehicle at each stop. |
| Empty metrics | Start the simulation and allow several reports through. A dash means there are no qualifying observations yet. |
| Road graph missing | The planner uses the labeled approximate model. The UI also lets you select this fallback intentionally. Rebuild the backend image to restore the bundled streets. |
| Demo interrupted | Refresh to rejoin the current stage. Use **Restart** to begin again or **End demo** to return to manual controls. |


## Delivery verification

The packaged project includes a prebuilt frontend for the native launcher. The recorded rehearsal and the exact verified and unverified checks are in [delivery verification](docs/verification.md).

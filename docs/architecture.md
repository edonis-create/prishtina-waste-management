# Architecture and data model

## Runtime

```
Browser ──HTTPS/HTTP──► Nginx ──/api, /ws──► FastAPI (single process)
                          │                   ├─ API routers (auth, users, assets, operations, driver, admin, reports)
                          └─ static SPA       ├─ engine loop (1 s): simulation tick, retention, live snapshot broadcast
                                              ├─ MQTT publisher ──► Mosquitto ──► MQTT subscriber ─► ingestion
                                              └─ PostgreSQL + PostGIS (SQLite for native development)
```

One FastAPI process owns the simulation clock, the MQTT outbox dispatcher, the ingestion consumer and the API. Endpoints are `async` and share the event loop with the simulation tick, so writes are serialized without distributed locking. Running several backend replicas would require leasing the simulation and dispatcher roles.

## A sensor report end to end

1. Every second the engine adds waste to each active container (`fill_rate` %/h × diurnal factor × acceleration) and drains batteries.
2. Sensors whose `next_report` is due generate a report. The link emulator of the active profile computes delay and loss; the report is written to the `network_telemetry_events` outbox in the same transaction.
3. The publisher sends due outbox rows on `prishtina/containers/{id}/telemetry` with QoS 1; a separate subscriber receives them.
4. Ingestion validates epoch, sequence, device and payload, deduplicates, stores the reading, updates the container, opens or resolves alerts and records processing and end-to-end time.
5. Every signed-in browser receives a fresh snapshot over the WebSocket each second; pages fetch detail and history over REST.

## Authentication and authorization

| Piece | Implementation |
| --- | --- |
| Passwords | scrypt (N=2¹⁴, r=8, p=1, 16-byte salt) in `users.password_hash` |
| Sessions | Random 256-bit token in an `HttpOnly`, `SameSite=Strict` cookie; only its SHA-256 is stored in `auth_sessions` with expiry, last-seen, IP and user agent |
| CSRF | Per-session token returned by `/api/auth/me` and required in `X-CSRF-Token` for non-GET requests, plus an `Origin`/`Host` match |
| Lockout | `users.failed_logins` / `locked_until` and an in-memory per-address throttle |
| Roles | `admin`, `dispatcher`, `driver`, `viewer`, enforced by FastAPI dependencies on every route and on the WebSocket |
| Audit | `audit_log` rows for sign-ins, failures, lockouts and every state change, with JSON details |

## Data model

| Table | Purpose |
| --- | --- |
| `users`, `auth_sessions`, `audit_log` | Accounts, active sessions, audit trail. Survive dataset regeneration. |
| `simulation_state` | Epoch, message sequence, acceleration, report interval, active and edited link profiles, last benchmark, current draft route plan. |
| `containers` | Asset data (address, area, location, capacity, waste stream, status, install date) and sensor state (reported and physical fill, battery, temperature, connectivity, schedule). |
| `sensor_readings` | Valid and invalid readings per container (index on device + time). |
| `vehicles` | Plate, model, capacity, assigned driver, service status, position, load, operational status. |
| `routes`, `route_stops` | Route lifecycle (`active` → `completed`/`cancelled`) with creator, timestamps, geometry, progress, distance and volume; stops `pending` → `collected`/`skipped`/`cancelled`. |
| `collection_events` | Volume collected per stop, linked to vehicle and route. |
| `alerts` | System and field alerts with `open` → `acknowledged` → `resolved` lifecycle, who and when. |
| `network_telemetry_events` | MQTT outbox and outcomes: profile, modelled delay, status, stale flag, processing, end-to-end and alert delay. |
| `app_meta` | Schema version. A database with another version is replaced on start-up (all operational data is synthetic). |

## Dispatch model

Eligible containers are active, online, at or above the fill threshold and not reserved by an active route. They are packed by estimated volume into the selected available vehicles; containers that do not fit are reported as deferred. A nearest-neighbor baseline is built on that packing and OR-Tools improves it (capacitated VRP, guided by the baseline, 2-second limit) on the same distance matrix. Distances use Dijkstra shortest paths on the bundled directed OSM street graph, or direct distance × 1.25 when the approximate model is selected.

Assigning a route reserves its stops. Vehicles drive along the route geometry at 7 m/s × acceleration, spend 45 s × (1/acceleration) at each stop, transfer up to the planned volume and finally unload at the depot. Drivers can skip pending stops with a reason; dispatchers can cancel a route, which releases pending stops and returns the vehicle to the depot.

## Seeded history

On first start (and on regeneration) the seeder creates 60 containers in eight neighborhoods, three vehicles with drivers, and replays the chosen number of days in event order: hourly sensor reports through the 5G link model, random sensor outages and glitches, and a daily 07:00 collection shift that plans routes on the last reported fill. Alerts open, get acknowledged by the dispatcher during working hours and resolve when the condition clears, so response-time statistics are meaningful.

## Operational boundaries

- Single backend process; see above for scaling.
- Clock-time display uses Europe/Belgrade; durations in the network views use milliseconds.
- History older than the retention periods is pruned hourly.

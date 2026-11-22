# System architecture

## A sensor report from generation to display

1. A single FastAPI process owns the simulation clock. Every tick selects four devices round-robin. Sample production uses device-specific deposition rates, a diurnal multiplier, elapsed simulated time and seeded random draws. Charge decreases with elapsed time and transmissions. The seeded history represents six prior scenario hours. New observations continue from the seeded state.
2. Generation updates the physical bin state and creates a network-event outbox record in the same database transaction. The record contains the session epoch, sequence, payload, profile, modelled delay and wall-clock transmission deadline. Dropped reports remain visible as counted outcomes.
3. Two independent Paho clients connect to Mosquitto. The publisher sends eligible reports on `prishtina/containers/{device}/telemetry`. The subscriber transfers incoming bytes and the callback timestamp onto the application event loop. QoS 1 and the outbox permit redelivery after a disconnect.
4. Ingestion validates the envelope and rejects duplicates and old epochs. It retains invalid and superseded observations for inspection. An older report cannot refill a container just serviced by a truck. Current valid observations update the displayed bin, resolve cleared alarms or open a new condition.
5. A bounded latest-snapshot queue per WebSocket client prevents a slow tab from accumulating stale frames. REST commands and simulation ticks use database transactions. A refreshed tab reads current state and automatically reconnects its stream.

## Database and services

| Table | Purpose and relationships |
| --- | --- |
| simulation_sessions | Active seed, epoch, counters, virtual time, network settings, comparison, dispatch plan and presentation stage. |
| containers | Device identifier, neighborhood, physical and observed fill, geographic position, capacity, battery, temperature, connectivity, last sample and last collection. |
| sensor_readings | Valid and anomalous observations by container and scenario timestamp. |
| network_telemetry_events | Persistent outbox and outcomes, linked to device and active session. Source time, due time, processing time and end-to-end observations use host time. |
| vehicles | Position, capacity, load, completed stops, status and cumulative distance. |
| routes / route_stops | One active assignment per truck, geometry per leg, progress, capacity reservations and ordered stops. |
| collection_events | Volume actually transferred at each serviced stop, linked to its truck and container. |
| alerts | Device, condition, severity, scenario timestamp, operator status and active-condition flag. |

Schema initialization uses SQLAlchemy metadata, foreign keys and indexes. PostgreSQL also builds a PostGIS geography index. Restart reuses the current database and pending outbox. Reset clears dependents in foreign-key order, creates a new epoch and reseeds in one transaction. This initial-release schema supports repeatable startup with the delivered version. A changed database schema will require a versioned migration.

The `simulator/` package runs inside the backend process to provide a single clock and deterministic source ordering. Its publisher and subscriber communicate across a real broker TCP connection. The default Compose system has four services. It needs no external MQTT endpoint, geocoder, tiles or routing API.

## Dispatch model

Select eligible, online, unreserved bins in descending observed fill order. Estimate pickup volume as the ceiling of capacity times observed fill fraction. Pack the candidate set within the currently available vehicle capacities. Report capacity-deferred bins. Construct a nearest-neighbor baseline on that packing. Build an OR-Tools capacitated vehicle-routing problem with the same selected bins, starts, depot endpoints, capacity limits and distance matrix. Warm-start it with the baseline and run local search under a two-second solver limit. The result is a feasible heuristic solution. Distance savings can be zero.

The shared street matrix uses a nearest-vertex connector at each endpoint and directed shortest paths on bundled OSM edges. The fallback multiplies direct metric distance by 1.25 and draws straight segments. Each route includes its return to the depot. Time estimates sum travel at 7 m/s plus 45 seconds per serviced stop across vehicles. They represent fleet work time. Parallel trucks may finish sooner on the scenario clock. The operator must assign a proposed route before starting movement.

Trucks advance by a physical distance budget each tick and interpolate along the corresponding geometry. At a stop the transaction records the volume transferred, updates route progress and loads the truck. A pickup is bounded by physical bin contents, planned demand and remaining capacity. Later deposits or manual fill overrides can leave residual waste. Scenario reset and vehicle reset are explicit operator actions.

## Operational boundaries

This implementation targets a trusted, single-machine classroom. It runs one scheduler and one ingestion worker. Multiple backend replicas would need distributed leasing and coordination. History accumulates until scenario reset. On-screen event lists show recent records. Clock times in the dashboard use Europe/Belgrade; durations in the network experiment use milliseconds. MQTT communication and local processing are observable, while municipal changes and mobile-network impairments are simulated.

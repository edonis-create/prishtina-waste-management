# Delivery verification

## Executed checks

| Check | Outcome |
| --- | --- |
| Python 3.12 tests | 14 passed. The API tests use an isolated SQLite database. Tests exercise validation, resets, stale and invalid readings, alerts, both routing modes, capacities, fleet motion and completed stops. Four upstream deprecation warnings were emitted. |
| Frontend tests | 5 passed under Vitest and jsdom. They exercise paired comparison submission, alert acknowledgement, emergency fill, reset cancellation and the dashboard with actual Leaflet marker objects, filters, a detail drawer and simulated WebSocket frames. jsdom provides no pixel-layout verification. |
| Static checks | ESLint, Ruff, TypeScript checking, Vite production build and Docker Compose configuration validation passed. Vite reports a bundle-size advisory for the chart vendor chunk. |
| Native integration | FastAPI connected to PostgreSQL 17 with PostGIS 3.5 and two MQTT clients connected to Mosquitto 2.0.21. Nginx served the built frontend, local assets, API and WebSocket using the production proxy layout. |
| Classroom acceptance | A fresh live session visited all seven stages in 308 seconds, excluding a deliberate test pause. The verifier observed overflow, moving vehicles, completed collections, a computed network comparison, a successful restart and a return to manual control. |
| Live link impairments | At 100% loss the generated test report was dropped. At 0% loss and a 400 ms base delay the next report remained pending initially, then reached ingestion after about 428 ms including local overhead. |
| Playwright and visual inspection | The five-minute Chromium test is included. Its runner discovered the test, but the execution sandbox denied Chromium's required local socket at browser launch. The cloud-browser preview was also unavailable. No full-browser pass or screenshot-level review is claimed. |
| Docker execution | Docker Compose parsed the supplied configuration. A Docker daemon was unavailable. Service execution used native processes in the workspace. The container image builds and a disconnected Docker restart remain to be verified on the presentation laptop. |

## A recorded rehearsal

The solver planned 16 containers. The constrained nearest-neighbor baseline measured 31,289 m and the OR-Tools routes measured 18,159 m. All 16 stops recorded a collection. The 42.0% distance reduction is an observation from this synthetic scenario.

At the final summary frame the live 5G-like profile had generated 1,160 reports, with 1,152 delivered, four dropped and four pending. Mean model delay was 15.78 ms and mean host-observed end-to-end time was 48.58 ms. Pending reports can finish after the final frame. Host scheduling affects these observations. The paired experiment separately replayed 600 modelled messages per profile.

## Reproduce

See the commands in the root README. The packaged ZIP contains the source, a local Git repository and a prebuilt frontend for the native launcher. It excludes virtual environments, node_modules, Docker images and the rehearsal database. First startup creates a new session.

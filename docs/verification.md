# Verification

Checks run for release 2.0.0 on macOS (Apple Silicon) with Docker Desktop 29, 23 November 2026.

## Automated

| Check | Outcome |
| --- | --- |
| Backend tests (`pytest`, Python 3.12, isolated SQLite) | 29 passed. Cover password hashing and policy, unauthenticated access, sign-in/sign-out, CSRF and cross-origin rejection, lockout and unlock, password change revoking other sessions, role permissions for all four roles, user administration and audit entries, seeded history consistency, deterministic reset, ingestion idempotency, stale/out-of-order/invalid readings, real-time simulation tick and gap capping, routing feasibility (street graph and approximate), the full vehicle lifecycle with skipped stops, route cancellation, container/vehicle management, the dispatch-to-driver flow, field reports, the simulation console, reports and every CSV export, and the authenticated WebSocket. Outbox delivery uses an in-process loopback instead of MQTT. |
| Frontend unit tests (Vitest + jsdom) | 4 passed: translation and fallback, Albanian coverage of key strings, unit formatting, role routing, localized status components. |
| Static checks | Ruff (lint + format), ESLint, TypeScript `--noEmit`, Vite production build. Vite reports a size advisory only for the charting vendor chunk. |
| Translation coverage | Every literal UI string has an Albanian entry (scripted check over `t("…")` calls). |

## Running stack

`docker compose up --build` with PostgreSQL 17 / PostGIS 3.5, Mosquitto 2.0 and Nginx. An existing 1.x database volume was detected and replaced; seeding 14 days of history (about 20,000 readings and network events, 150+ collections, 450+ alerts) took a few seconds.

Exercised in the in-app browser at 1440×900 and 375×812:

- Sign-in page, failed and successful sign-in, sign-out, role-based landing (driver → My route).
- Dashboard KPIs, live map, priority queue, fleet status, latest alerts, 5G health, 7-day trend.
- Route planning with the OSM street graph: 21 stops, 23.7 km optimized versus 45.2 km baseline; assign all three routes.
- Driver view in Albanian: start route, the vehicle drives the street geometry and stops are collected in order with volumes and times.
- Alert center with acknowledged/resolved history, reports for 7 days, simulation console including a four-profile benchmark, container detail drawer, users and audit log (every action above was recorded).

## Not verified

- The Playwright smoke test (`frontend/tests/e2e/smoke.spec.cjs`) was written but not executed in this session.
- HTTPS deployment (`COOKIE_SECURE=1`) and multi-user concurrency beyond a few sessions.

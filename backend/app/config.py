"""Runtime configuration from environment variables. See .env.example."""

import os


def _flag(name, default):
    return os.getenv(name, default).strip().lower() in ("1", "true", "yes", "on")


def _num(name, default):
    return float(os.getenv(name, str(default)))


APP_NAME = "Prishtina Smart Waste"
VERSION = "2.0.0"
TIMEZONE = os.getenv("APP_TIMEZONE", "Europe/Belgrade")

# Authentication
COOKIE_NAME = "psw_session"
COOKIE_SECURE = _flag("COOKIE_SECURE", "0")
SESSION_HOURS = _num("SESSION_HOURS", 12)
REMEMBER_DAYS = _num("REMEMBER_DAYS", 30)
MAX_FAILED_LOGINS = int(_num("MAX_FAILED_LOGINS", 5))
LOCKOUT_MINUTES = _num("LOCKOUT_MINUTES", 15)

# Seed data (local test environment only)
SEED_TEST_USERS = _flag("SEED_TEST_USERS", "1")
SEED_PASSWORD = os.getenv("SEED_USER_PASSWORD", "Prishtina2026!")
ADMIN_EMAIL = os.getenv("ADMIN_EMAIL", "admin@prishtina.local").strip().lower()
ADMIN_PASSWORD = os.getenv("ADMIN_PASSWORD", "") or SEED_PASSWORD
HISTORY_DAYS = int(_num("SEED_HISTORY_DAYS", 14))

# Simulation
SIM_ACCELERATION = _num("SIM_ACCELERATION", 10)
SIM_REPORT_INTERVAL = _num("SIM_REPORT_INTERVAL", 60)

# Data retention
READING_RETENTION_DAYS = _num("READING_RETENTION_DAYS", 60)
TELEMETRY_RETENTION_DAYS = _num("TELEMETRY_RETENTION_DAYS", 30)

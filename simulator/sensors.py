"""Synthetic smart-bin physics: waste deposition, temperature and battery drain."""

import math


def local_hour(ts, offset=3600):
    """Hour of day in Prishtina (CET) as a float."""
    return ((ts + offset) % 86400) / 3600


def diurnal(hour):
    """Deposition peaks around midday and is lowest overnight."""
    return 1 + 0.35 * math.sin(2 * math.pi * (hour / 24 - 0.25))


def deposit(rate, hour, seconds, rng):
    """Percentage points added in `seconds` of simulated time for a bin filling at `rate` %/h."""
    return rate * diurnal(hour) * rng.uniform(0.75, 1.25) * seconds / 3600


def temperature(hour, rng):
    return round(
        17 + 5 * math.sin(2 * math.pi * (hour / 24 - 0.32)) + rng.uniform(-1, 1), 1
    )


def drain(battery, seconds, transmissions=0):
    """About 0.06 points per simulated day plus a small cost per transmission."""
    return max(0.0, battery - seconds / 86400 * 0.06 - transmissions * 0.00005)

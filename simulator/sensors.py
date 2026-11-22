import math
import random


def sample(seed, seq, device, fill, battery, elapsed, clock):
    """A diurnal, device-specific deposition rate in percentage points per hour."""
    rng = random.Random(f"{seed}/{seq}/{device}")
    rate = 0.8 + (int(device[-3:]) % 7) * 0.26
    day = 1 + 0.35 * math.sin(2 * math.pi * ((clock % 86400) / 86400 - 0.25))
    updated = min(100, fill + rate * day * rng.uniform(0.75, 1.25) * elapsed / 3600)
    charge = max(0, battery - elapsed / 86400 * 0.06 - 0.00005)
    temp = (
        17
        + 5 * math.sin(2 * math.pi * ((clock % 86400) / 86400 - 0.32))
        + rng.uniform(-1, 1)
    )
    return updated, charge, round(temp, 1)

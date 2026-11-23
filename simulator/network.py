"""Radio access link emulator: shared uplink, bounded uniform jitter, application-message loss.

The profiles are illustrative parameter sets, not a 3GPP radio stack.
"""

import math
import random
from statistics import mean

PROFILES = {
    "5G SA": {"latency": 16.0, "jitter": 5.0, "loss": 0.5, "throughput": 20.0},
    "5G URLLC": {"latency": 4.0, "jitter": 1.0, "loss": 0.01, "throughput": 10.0},
    "4G LTE": {"latency": 42.0, "jitter": 12.0, "loss": 1.0, "throughput": 5.0},
    "NB-IoT": {"latency": 1600.0, "jitter": 400.0, "loss": 1.5, "throughput": 0.06},
}
DEFAULT_PROFILE = "5G SA"
STALE_MS = 250.0


def impair(profile, seed, seq, generated_ms, free_ms, size):
    """Return (delay ms, dropped, uplink free time ms) for one message."""
    rng = random.Random(f"{seed}/network/{seq}")
    variation, fate = rng.uniform(-1, 1), rng.random()
    finish = max(generated_ms, free_ms) + size * 8 / (1000 * profile["throughput"])
    propagation = max(0, profile["latency"] + variation * profile["jitter"])
    return finish + propagation - generated_ms, fate < profile["loss"] / 100, finish


def replay(profiles, seed, count=600, burst=12):
    """Run an identical seeded workload through every profile."""
    result = {}
    for name, profile in profiles.items():
        free = 0
        times, alerts, series = [], [], []
        missed = 0
        for i in range(count):
            t = (i // burst) * 1000
            delay, dropped, free = impair(profile, seed, i, t, free, 320)
            if i % 17 == 0 and dropped:
                missed += 1
            if not dropped:
                times.append(delay)
                if i % 17 == 0:
                    alerts.append(delay)
            series.append({"index": i + 1, "ms": None if dropped else round(delay, 2)})
        ordered = sorted(times)
        result[name] = {
            "generated": count,
            "delivered": len(times),
            "dropped": count - len(times),
            "success": 100 * len(times) / count,
            "latency": mean(times) if times else None,
            "p95": ordered[math.ceil(0.95 * len(times)) - 1] if times else None,
            "stale": sum(t > STALE_MS for t in times),
            "alertDelay": mean(alerts) if alerts else None,
            "missedAlerts": missed,
            "series": series[:120],
        }
    return {
        "seed": seed,
        "count": count,
        "burst": burst,
        "bytes": 320,
        "profiles": profiles,
        "results": result,
    }

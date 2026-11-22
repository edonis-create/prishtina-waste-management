"""Single shared uplink, bounded uniform jitter, application-message loss."""

import math
import random
from statistics import mean

PROFILES = {
    "4G-like": {"latency": 42.0, "jitter": 12.0, "loss": 1.0, "throughput": 5.0},
    "5G-like": {"latency": 16.0, "jitter": 5.0, "loss": 0.5, "throughput": 20.0},
}
STALE_MS = 250.0


def impair(profile, seed, seq, generated_ms, free_ms, size):
    rng = random.Random(f"{seed}/network/{seq}")
    variation, fate = rng.uniform(-1, 1), rng.random()
    finish = max(generated_ms, free_ms) + size * 8 / (1000 * profile["throughput"])
    propagation = max(0, profile["latency"] + variation * profile["jitter"])
    return finish + propagation - generated_ms, fate < profile["loss"] / 100, finish


def replay(profiles, seed, count=600, burst=12):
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
            "series": series[:72],
        }
    return {
        "seed": seed,
        "count": count,
        "burst": burst,
        "bytes": 320,
        "profiles": profiles,
        "results": result,
    }

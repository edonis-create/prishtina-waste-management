import random

import pytest

from simulator.network import DEFAULT_PROFILE, PROFILES, impair, replay
from simulator.sensors import deposit, diurnal, drain, local_hour, temperature


def test_sensor_physics_is_bounded():
    rng = random.Random(1)
    assert 0.6 < diurnal(0) < 0.7 and 1.3 < diurnal(12) < 1.4
    added = deposit(2.0, 12, 3600, rng)
    assert 2.0 * 1.35 * 0.75 <= added <= 2.0 * 1.35 * 1.25
    assert 5 < temperature(14, rng) < 25
    assert drain(10, 86400) == pytest.approx(9.94)
    assert drain(0.00001, 86400, 5) == 0
    assert 0 <= local_hour(1800000000) < 24


def test_default_profile_is_5g():
    assert DEFAULT_PROFILE == "5G SA" and DEFAULT_PROFILE in PROFILES
    assert (
        PROFILES["5G URLLC"]["latency"]
        < PROFILES["5G SA"]["latency"]
        < PROFILES["4G LTE"]["latency"]
    )


def test_fifo_serialization_and_jitter():
    profile = {"latency": 10, "jitter": 0, "loss": 0, "throughput": 1}
    a, drop, free = impair(profile, 42, 1, 0, 0, 1000)
    b, _, _ = impair(profile, 42, 2, 0, free, 1000)
    assert (a, b, free, drop) == (18, 26, 8, False)
    for i in range(30):
        latency, _, _ = impair({**profile, "jitter": 4}, 42, i, 0, 0, 1000)
        assert 14 <= latency <= 22


@pytest.mark.parametrize("loss,expected", [(0, 600), (100, 0)])
def test_loss_extremes(loss, expected):
    p = {**PROFILES["4G LTE"], "loss": loss}
    r = replay({"a": p, "b": p}, 2026)
    assert r["results"]["a"] == r["results"]["b"]
    assert r["results"]["a"]["delivered"] == expected
    if not expected:
        assert r["results"]["a"]["latency"] is None
        assert r["results"]["a"]["missedAlerts"] == 36


def test_same_trace_replays_with_stale_bursts():
    profiles = {"a": {"latency": 10, "jitter": 0, "loss": 0, "throughput": 0.01}}
    r = replay(profiles, 23)
    assert replay(profiles, 23) == r and r["results"]["a"]["stale"] > 0

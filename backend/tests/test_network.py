import pytest
from simulator.network import PROFILES, impair, replay
from simulator.sensors import sample


def test_sensors_are_repeatable_bounded_and_consume_battery():
    args = (2026, 12, "PR-009", 65, 90, 3600, 1800000000)
    a = sample(*args)
    assert a == sample(*args)
    assert 65 < a[0] < 70 and a[1] < 90 and 5 < a[2] < 35
    assert sample(1, 2, "PR-001", 99.99, 0, 86400, 1800000000)[:2] == (100, 0)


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
    p = {**PROFILES["4G-like"], "loss": loss}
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

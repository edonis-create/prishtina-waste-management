"""Directed shortest paths on bundled OSM streets, with off-street access links."""

import gzip
import heapq
import json
import math
import os
from functools import lru_cache
from pathlib import Path


def metres(a, b):
    lat = math.radians((a[0] + b[0]) / 2)
    return 111195 * math.hypot(a[0] - b[0], (a[1] - b[1]) * math.cos(lat))


@lru_cache(maxsize=1)
def graph():
    path = Path(
        os.environ.get(
            "ROAD_GRAPH",
            Path(__file__).resolve().parents[2]
            / "infrastructure/routing/prishtina-roads.json.gz",
        )
    )
    if not path.exists():
        return None
    with gzip.open(path, "rt") as f:
        data = json.load(f)
    nodes = data["nodes"]
    adj = [[] for _ in nodes]
    for a, b, length in data["edges"]:
        adj[a].append((b, length))
    return nodes, adj


@lru_cache(maxsize=512)
def snap(point):
    nodes, _ = graph()
    return min(range(len(nodes)), key=lambda i: metres(point, nodes[i]))


@lru_cache(maxsize=90)
def tree(source):
    nodes, adj = graph()
    costs, prev = [math.inf] * len(nodes), [-1] * len(nodes)
    costs[source] = 0
    queue = [(0, source)]
    while queue:
        cost, a = heapq.heappop(queue)
        if cost != costs[a]:
            continue
        for b, d in adj[a]:
            total = cost + d
            if total < costs[b]:
                costs[b], prev[b] = total, a
                heapq.heappush(queue, (total, b))
    return costs, prev


class DistanceModel:
    def __init__(self, points, force_approx=False):
        self.points = points
        self.roads = None if force_approx else graph()
        self.name = (
            "Local OSM road network"
            if self.roads
            else "Approximate · direct distance × 1.25"
        )
        self.snaps = [snap(tuple(p)) for p in points] if self.roads else []

    def distance(self, i, j):
        a, b = self.points[i], self.points[j]
        if i == j:
            return 0
        if not self.roads:
            return round(metres(a, b) * 1.25)
        nodes, _ = self.roads
        s, t = self.snaps[i], self.snaps[j]
        return round(metres(a, nodes[s]) + tree(s)[0][t] + metres(nodes[t], b))

    def leg(self, i, j):
        if not self.roads:
            return [self.points[i], self.points[j]]
        nodes, _ = self.roads
        s, t = self.snaps[i], self.snaps[j]
        prev = tree(s)[1]
        path = [t]
        while path[-1] != s:
            path.append(prev[path[-1]])
        return [self.points[i], *(nodes[n] for n in reversed(path)), self.points[j]]

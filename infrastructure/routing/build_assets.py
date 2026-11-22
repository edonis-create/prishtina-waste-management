"""Rebuild the offline illustration and directed road graph from a Geofabrik OSM PBF.

Developer-only dependencies: osmium and shapely. See docs/map.md.
"""

import argparse
import gzip
import json
import math
from collections import defaultdict
from pathlib import Path
from xml.sax.saxutils import escape

import osmium
from shapely import LineString, Polygon, box

SOUTH, WEST, NORTH, EAST = 42.622, 21.105, 42.692, 21.223
WIDTH = 1600
EARTH_RADIUS_M = 6_371_009
ROOT = Path(__file__).resolve().parents[2]
GREEN = {
    "forest",
    "wood",
    "grass",
    "grassland",
    "meadow",
    "recreation_ground",
    "orchard",
    "park",
    "garden",
    "cemetery",
    "pitch",
    "village_green",
    "scrub",
}
MAJOR = {"motorway", "trunk", "primary", "secondary", "tertiary"}
DRIVABLE = (
    MAJOR
    | {r + "_link" for r in MAJOR}
    | {"residential", "unclassified", "living_street", "service", "road"}
)


def mercator(latitude):
    return math.degrees(math.asinh(math.tan(math.radians(latitude))))


HEIGHT = WIDTH * (mercator(NORTH) - mercator(SOUTH)) / (EAST - WEST)
VIEW = box(-4, -4, WIDTH + 4, HEIGHT + 4)


def project(lon, lat):
    return (lon - WEST) * WIDTH / (EAST - WEST), (
        mercator(NORTH) - mercator(lat)
    ) * WIDTH / (EAST - WEST)


def inside(lon, lat):
    return WEST <= lon <= EAST and SOUTH <= lat <= NORTH


def segment_distance(a, b):
    lat_a, lon_a, lat_b, lon_b = map(math.radians, (*a, *b))
    hav = (
        math.sin((lat_b - lat_a) / 2) ** 2
        + math.cos(lat_a) * math.cos(lat_b) * math.sin((lon_b - lon_a) / 2) ** 2
    )
    return 2 * EARTH_RADIUS_M * math.asin(math.sqrt(hav))


def depot_component(nodes, edges):
    """Most actual vertices can reach the depot in both directions."""
    forward, reverse = defaultdict(list), defaultdict(list)
    for start, end in edges:
        forward[start].append(end)
        reverse[end].append(start)

    depot = min(nodes, key=lambda n: segment_distance(nodes[n], (42.653, 21.150)))

    def visit(graph):
        pending, visited = [depot], {depot}
        while pending:
            for neighbor in graph[pending.pop()]:
                if neighbor not in visited:
                    visited.add(neighbor)
                    pending.append(neighbor)
        return visited

    return sorted(visit(forward) & visit(reverse))


def accessible(tags):
    if tags.get("highway") not in DRIVABLE or tags.get("area") == "yes":
        return False
    if tags.get("service") in {
        "driveway",
        "parking_aisle",
        "drive-through",
        "emergency_access",
    }:
        return False
    for access in ("hgv", "motor_vehicle", "vehicle", "access"):
        if tags.get(access):
            return tags[access] not in {"no", "private", "agricultural", "forestry"}
    return True


def symbol(tags):
    highway = tags.get("highway", "").removesuffix("_link")
    if highway in {"motorway", "trunk", "primary"}:
        return "primary"
    if highway in {"secondary", "tertiary"}:
        return "secondary"
    if highway in {
        "residential",
        "unclassified",
        "living_street",
        "pedestrian",
        "road",
    }:
        return "street"
    if highway in {"service", "footway", "track", "path", "cycleway", "steps"}:
        return "lane"
    if tags.get("waterway") in {"river", "stream"}:
        return "stream"
    if tags.get("railway") == "rail":
        return "rail"
    if tags.get("natural") == "water" or tags.get("water"):
        return "water"
    if "building" in tags:
        return "building"
    if (
        tags.get("natural") in GREEN
        or tags.get("landuse") in GREEN
        or tags.get("leisure") in GREEN
    ):
        if tags.get("natural") in {"wood", "scrub"} or tags.get("landuse") == "forest":
            return "wood"
        return "green"
    if tags.get("landuse") in {"residential", "retail", "commercial", "industrial"}:
        return "built"
    return None


def svg_path(points, closed=False):
    coords = [(round(x, 1), round(y, 1)) for x, y in points]
    if closed and coords[-1] == coords[0]:
        coords.pop()
    if len(coords) < 2:
        return ""
    path = "M" + " ".join(f"{x:g},{y:g}" for x, y in coords)
    return path + ("z" if closed else "")


def feature_path(points, layer):
    polygon = layer in {"building", "built", "green", "wood", "water"}
    if polygon and len(points) < 4:
        return ""
    geom = Polygon(points) if polygon else LineString(points)
    if polygon and geom.area < (5.5 if layer == "building" else 2):
        return ""
    if not geom.is_valid:
        geom = geom.buffer(0)
    geom = geom.intersection(VIEW).simplify(0.32)
    parts = geom.geoms if hasattr(geom, "geoms") else [geom]
    path = []
    for part in parts:
        if part.is_empty:
            continue
        if part.geom_type == "Polygon":
            path.append(svg_path(part.exterior.coords, True))
        elif part.geom_type == "LineString":
            path.append(svg_path(part.coords))
    return "".join(path)


class Extract(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.layers = defaultdict(list)
        self.streets = {}
        self.nodes = {}
        self.edges = {}

    def way(self, way):
        tags = dict(way.tags)
        layer = symbol(tags)
        if not layer or len(way.nodes) < 2:
            return
        first = way.nodes[0].location
        # A generous collar retains long segments that enter the map at its edge.
        if not first.valid() or not (
            WEST - 0.06 < first.lon < EAST + 0.06
            and SOUTH - 0.05 < first.lat < NORTH + 0.05
        ):
            return
        coords = [(n.lon, n.lat) for n in way.nodes if n.location.valid()]
        if len(coords) != len(way.nodes) or not any(inside(*point) for point in coords):
            return
        path = feature_path([project(*p) for p in coords], layer)
        if path:
            self.layers[layer].append(path)
        if (
            layer in {"primary", "secondary"}
            and "name" in tags
            and "roundabout" != tags.get("junction")
        ):
            line = LineString([project(*p) for p in coords])
            name = tags["name"]
            if line.length > self.streets.get(name, (0,))[0]:
                self.streets[name] = line.length, line

        if not accessible(tags):
            return
        direction = tags.get(
            "oneway",
            "yes"
            if tags.get("junction") == "roundabout" or tags.get("highway") == "motorway"
            else "no",
        )
        for a, b in zip(way.nodes, list(way.nodes)[1:]):
            if not inside(a.lon, a.lat) or not inside(b.lon, b.lat) or a.ref == b.ref:
                continue
            start, end = (a.lat, a.lon), (b.lat, b.lon)
            self.nodes[a.ref], self.nodes[b.ref] = start, end
            distance = max(1, round(segment_distance(start, end)))
            if direction not in {"-1", "reverse"}:
                self.edges[a.ref, b.ref] = distance
            if direction not in {"yes", "1", "true"}:
                self.edges[b.ref, a.ref] = distance

    def graph(self, snapshot):
        component = depot_component(self.nodes, self.edges)
        index = {node: i for i, node in enumerate(component)}
        graph = {
            "source": "OpenStreetMap contributors, ODbL 1.0",
            "snapshot": snapshot,
            "bounds": [SOUTH, WEST, NORTH, EAST],
            "nodes": [[round(k, 7) for k in self.nodes[i]] for i in component],
            "edges": sorted(
                [index[a], index[b], m]
                for (a, b), m in self.edges.items()
                if a in index and b in index
            ),
        }
        data = json.dumps(graph, ensure_ascii=False, separators=(",", ":")).encode(
            "utf-8"
        )
        print(
            f"{len(graph['nodes'])} road vertices; {len(graph['edges'])} directed edges"
        )
        return gzip.compress(data, compresslevel=9, mtime=0)


FILL = {
    "built": "#e1e7e4",
    "green": "#cfdfc9",
    "wood": "#c5d9c0",
    "water": "#b8d8dd",
    "building": "#d4dcda",
}
ROAD = {
    "stream": ("#b9d9dc", 1.5),
    "lane": ("#f3f5f1", 1.5),
    "rail": ("#aeb9b6", 1.6),
    "street": ("#fdfdf9", 2.7),
    "secondary": ("#fffefa", 4.0),
    "primary": ("#fff7dd", 5.2),
}

# Sparse labels keep device and route layers legible above the illustration.
LABELS = [
    ("PRISHTINA", 21.1631, 42.66265, 24),
    ("Qendra", 21.1606, 42.6601, 14),
    ("Arbëria", 21.1485, 42.6629, 15),
    ("Tophane", 21.1598, 42.6691, 15),
    ("Lakrishte", 21.1495, 42.6554, 15),
    ("Ulpiana", 21.1617, 42.6508, 15),
    ("Dardania", 21.1525, 42.6513, 15),
    ("Kalabria", 21.1445, 42.6425, 15),
    ("Bregu i Diellit", 21.1703, 42.6491, 15),
    ("Velania", 21.1755, 42.6623, 14),
    ("Vëllusha", 21.1729, 42.6665, 14),
    ("Sofali", 21.1941, 42.6677, 14),
    ("Mati 1", 21.1805, 42.6466, 15),
    ("Matiqan", 21.1904, 42.64345, 15),
    ("Prishtina e Re", 21.1667, 42.6371, 14),
    ("Kodra e Trimave", 21.1661, 42.6801, 14),
    ("Zona Industriale", 21.1216, 42.6473, 14),
    ("Veternik", 21.1537, 42.6317, 14),
    ("Gërmia", 21.2018, 42.6742, 17),
]


def render_svg(data):
    output = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{WIDTH}" height="{HEIGHT:.3f}" viewBox="0 0 {WIDTH} {HEIGHT:.3f}">',
        "<title>Prishtina offline street map</title>",
        "<desc>Cartography based on OpenStreetMap contributors. https://www.openstreetmap.org/copyright</desc>",
        '<rect width="100%" height="100%" fill="#e8ede8"/>',
    ]
    for layer, color in FILL.items():
        paths = "".join(data.layers[layer])
        output.append(f'<path d="{paths}" fill="{color}" stroke="none"/>')
    for layer, (color, width) in ROAD.items():
        paths = "".join(data.layers[layer])
        if layer in {"street", "primary", "secondary"}:
            edge = "#d4cdb7" if layer == "primary" else "#d1d9d5"
            output.append(
                f'<path d="{paths}" stroke="{edge}" stroke-width="{width + 1.2}" stroke-linejoin="round" fill="none"/>'
            )
        extra = ' stroke-dasharray="5 3"' if layer == "rail" else ""
        output.append(
            f'<path d="{paths}" stroke="{color}" stroke-width="{width}" stroke-linecap="round" stroke-linejoin="round" fill="none"{extra}/>'
        )
    occupied = []
    labels = []
    for name, lon, lat, size in LABELS:
        x, y = project(lon, lat)
        occupied.append(
            box(
                x - len(name) * size * 0.32,
                y - size,
                x + len(name) * size * 0.32,
                y + 6,
            )
        )
        city = name == "PRISHTINA"
        letterspace = 3 if city else 1.1
        text = name if city else name.upper()
        color = "#626f70" if city else "#708078"
        labels.append(
            f'<text x="{x:.1f}" y="{y:.1f}" font-size="{size}" letter-spacing="{letterspace}" font-weight="{650 if city else 600}" fill="{color}">{escape(text)}</text>'
        )
    output.append(
        '<g font-family="Arial, sans-serif" text-anchor="middle" paint-order="stroke" stroke="#f5f7f1" stroke-width="2.6" stroke-linejoin="round">'
    )
    for name, (length, line) in sorted(
        data.streets.items(), key=lambda row: -row[1][0]
    ):
        if length < max(125, len(name) * 8):
            continue
        center = line.interpolate(0.5, normalized=True)
        x, y = center.x, center.y
        bound = box(
            x - max(55, len(name) * 3.5), y - 22, x + max(55, len(name) * 3.5), y + 22
        )
        if any(bound.intersects(previous) for previous in occupied):
            continue
        a = line.interpolate(0.43, normalized=True)
        b = line.interpolate(0.57, normalized=True)
        angle = (math.degrees(math.atan2(b.y - a.y, b.x - a.x)) + 90) % 180 - 90
        if abs(angle) > 70:
            continue
        occupied.append(bound)
        output.append(
            f'<text transform="translate({x:.1f},{y:.1f}) rotate({angle:.1f})" font-size="10" fill="#84928a">{escape(name)}</text>'
        )
    output.extend(labels)
    output.append("</g></svg>")
    return "\n".join(output)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pbf", type=Path)
    args = parser.parse_args()
    with osmium.io.Reader(str(args.pbf)) as reader:
        timestamp = reader.header().get("osmosis_replication_timestamp")
    data = Extract()
    data.apply_file(str(args.pbf), locations=True)
    (ROOT / "infrastructure/routing/prishtina-roads.json.gz").write_bytes(
        data.graph(timestamp)
    )
    (ROOT / "frontend/public/map/prishtina.svg").write_text(
        render_svg(data), encoding="utf8"
    )
    print({name: len(features) for name, features in data.layers.items()})


if __name__ == "__main__":
    main()

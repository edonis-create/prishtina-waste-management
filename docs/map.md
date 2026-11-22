# Prishtina offline map and street graph

The map combines real street geography with synthetic sensor and vehicle locations. The illustration, labels, database and routing extract ship with the application. Normal startup downloads no tiles. No device position represents a surveyed municipal asset.

## Origin and attribution

Map data © OpenStreetMap contributors, distributed under the [Open Database License 1.0](https://www.openstreetmap.org/copyright). The source was the [Geofabrik Kosovo extract](https://download.geofabrik.de/europe/kosovo.html), snapshot 2026-11-21 21:20:51 UTC, SHA-256 `5b739a2285a4ffe563c96b03715ab24edd141b25b4ad37312e46c8b49a11f32e`. The local street graph is distributed under the same license. The full license text is bundled in `infrastructure/routing/ODbL-1.0.txt`. Preserve the visible map attribution and the database attribution when redistributing these assets.

## Cartography

`frontend/public/map/prishtina.svg` is a georeferenced street illustration. Its Web Mercator coordinates align with Leaflet's standard map CRS. The extent is 42.622°–42.692° N and 21.105°–21.223° E. Leaflet bounds, in southwest/northeast order, are `[[42.622, 21.105], [42.692, 21.223]]`. The map shows a selected set of street classes, buildings, green areas, streams and neighborhood names appropriate to city operations. Widths, labels and polygon simplification are cartographic design choices.

## Road distances

`infrastructure/routing/prishtina-roads.json.gz` stores directed and metrically weighted street segments. The graph covers the connected area reachable from and able to return to a central depot, so every included node has a path to every other node. Adjacency includes one-way streets, roundabouts and a sample of access rules. It excludes service driveways, parking aisles, paths and ways tagged private or prohibited for the modeled vehicle. Segment lengths are great-circle distances rounded to the nearest metre. Path geometry follows the individual OpenStreetMap road vertices.

After gzip decompression, the JSON has `nodes` (zero-indexed pairs of latitude and longitude), `edges` (source index, target index and metres), `bounds`, `snapshot` and `source`. The supplied extract has **34,979 vertices and 67,297 directed edges**.

Street-centreline distance is an estimate. The graph omits turn restrictions, bridge limits, conditional restrictions, closures, parking manoeuvres, access-point survey data and time-dependent traffic. Synthetic asset locations may sit away from a road and require snapping. A snap to a nearby road may cross a physical barrier. These limitations matter if interpreting distance or travel time. This extract is designed for simulation and does not provide operational driver navigation.

## Rebuild the assets (optional)

The tracked artifacts are sufficient for running the classroom application. To rebuild from a new snapshot, use a development machine with internet access and Python 3.12+.

```bash
python -m venv .map-env
. .map-env/bin/activate
pip install osmium==4.3.2 shapely==2.2.0
curl -L https://download.geofabrik.de/europe/kosovo-latest.osm.pbf -o /tmp/kosovo.osm.pbf
python infrastructure/routing/build_assets.py /tmp/kosovo.osm.pbf
```

On Windows, activate the virtual environment with `.map-env\Scripts\activate` and substitute a local path for the PBF. Update the snapshot, hash and counts in this document after refreshing. The changing “latest” URL will usually return a different dataset.

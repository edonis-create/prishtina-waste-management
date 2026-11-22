import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import {
  LocateFixed,
  Minus,
  Plus,
  Maximize2,
  Truck,
  MapPin,
} from "lucide-react";
import { renderToStaticMarkup } from "react-dom/server";
import { useTwin } from "../store";
import { colors, fillStatus } from "../types";
import type { Bin, State } from "../types";
import "leaflet/dist/leaflet.css";

const bounds: L.LatLngBoundsExpression = [
  [42.622, 21.105],
  [42.692, 21.223],
];
const truckSvg = renderToStaticMarkup(<Truck size={15} strokeWidth={2.4} />);
const palette = ["#087e74", "#8264b2", "#4079ba"];

export function CityMap({
  s,
  bins = s.bins,
  large = false,
  showRoutes = false,
  previewRoutes = false,
  title = "City operations map",
}: {
  s: State;
  bins?: Bin[];
  large?: boolean;
  showRoutes?: boolean;
  previewRoutes?: boolean;
  title?: string;
}) {
  const host = useRef<HTMLDivElement>(null),
    map = useRef<L.Map | null>(null),
    layer = useRef<L.LayerGroup | null>(null);
  const markerRefs = useRef(new Map<string, L.CircleMarker>()),
    vehicleRefs = useRef(new Map<string, L.Marker>());
  const select = useTwin((x) => x.select),
    navigate = useTwin((x) => x.navigate),
    selected = useTwin((x) => x.selected);
  const [ready, setReady] = useState(false);
  function center() {
    if (!map.current) return;
    const points: L.LatLngTuple[] = bins.map((b) => [b.lat, b.lon]);
    if (points.length > 1)
      map.current.fitBounds(L.latLngBounds(points), {
        padding: [30, 28],
        maxZoom: 15.5,
        animate: false,
      });
    else map.current.setView(points[0] ?? [42.656, 21.158], 15);
  }
  useEffect(() => {
    if (!host.current) return;
    const m = L.map(host.current, {
      zoomControl: false,
      attributionControl: true,
      zoomSnap: 0.1,
      minZoom: 13.3,
      maxZoom: 18,
      maxBounds: bounds,
      maxBoundsViscosity: 1,
      scrollWheelZoom: large,
      preferCanvas: false,
    });
    map.current = m;
    m.attributionControl.setPrefix(false);
    L.imageOverlay("/map/prishtina.svg", bounds, {
      attribution:
        '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>',
    }).addTo(m);
    layer.current = L.layerGroup().addTo(m);
    center();
    const observer = new ResizeObserver(() => {
      m.invalidateSize();
      if (!m.getContainer().dataset.settled) {
        center();
        m.getContainer().dataset.settled = "1";
      }
    });
    observer.observe(host.current);
    setReady(true);
    return () => {
      observer.disconnect();
      m.remove();
      map.current = null;
      markerRefs.current.clear();
      vehicleRefs.current.clear();
    };
    // The viewport is controlled by the operator after mounting.
  }, []);
  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    const ids = new Set(bins.map((b) => b.id));
    markerRefs.current.forEach((v, id) => {
      if (!ids.has(id)) {
        v.remove();
        markerRefs.current.delete(id);
      }
    });
    bins.forEach((b) => {
      const color = colors[fillStatus(b)];
      let marker = markerRefs.current.get(b.id);
      if (!marker) {
        marker = L.circleMarker([b.lat, b.lon], {
          radius: 5.5,
          weight: 2,
          color: "#fff",
          fillOpacity: 1,
          fillColor: color,
          className: "bin-marker",
        }).addTo(m);
        marker.on("click", () => select(b.id));
        markerRefs.current.set(b.id, marker);
        marker.bindTooltip(b.id, { direction: "top" });
      }
      marker.setStyle({
        fillColor: color,
        weight: b.id === selected ? 4 : 2,
        color: b.id === selected ? "#18383b" : "#fff",
      });
      marker.setRadius(b.id === selected ? 8 : 5.5);
    });
    s.vehicles.forEach((v, i) => {
      let marker = vehicleRefs.current.get(v.id);
      if (!marker) {
        marker = L.marker([v.lat, v.lon], {
          title: v.id,
          zIndexOffset: 400,
          icon: L.divIcon({
            className: "truck-pin",
            html: truckSvg,
            iconSize: [26, 25],
            iconAnchor: [13, 13],
          }),
        }).addTo(m);
        marker.on("click", () => navigate("Fleet management"));
        vehicleRefs.current.set(v.id, marker);
      }
      marker.setLatLng([v.lat, v.lon]);
      marker.getElement()?.style.setProperty("--truck", palette[i]);
      marker.unbindTooltip().bindTooltip(v.id + " · " + v.status);
    });
  }, [bins, s.vehicles, ready, select, navigate, selected]);
  const paths = JSON.stringify(
    showRoutes
      ? s.vehicles.map(
          (v) =>
            (previewRoutes
              ? s.plan?.routes.find((r) => r.vehicle === v.id)?.legs
              : undefined) ??
            v.route?.legs ??
            [],
        )
      : [],
  );
  useEffect(() => {
    if (!layer.current || !ready) return;
    layer.current.clearLayers();
    const routes: L.LatLngTuple[][][] = JSON.parse(paths);
    routes.forEach((legs, i) =>
      legs.forEach((leg) =>
        L.polyline(leg, {
          color: palette[i % 3],
          weight: 3.5,
          opacity: 0.85,
          interactive: false,
        }).addTo(layer.current!),
      ),
    );
  }, [paths, ready]);
  return (
    <section className={"card map-card " + (large ? "large" : "")}>
      <div className="card-head">
        <div className="card-name">
          <span className="dot live-dot" />
          <h2>{title}</h2>
        </div>
        {!large && (
          <button className="text-btn" onClick={() => navigate("City map")}>
            Expand map <Maximize2 size={14} />
          </button>
        )}
      </div>
      <div className="map-shell">
        <div
          className="leaflet-host"
          ref={host}
          aria-label="Interactive Prishtina container and fleet map"
        />
        <div className="map-local">
          <MapPin size={13} /> Prishtina, Kosovo
        </div>
        <div className="map-tools">
          <button aria-label="Zoom in" onClick={() => map.current?.zoomIn()}>
            <Plus />
          </button>
          <button aria-label="Zoom out" onClick={() => map.current?.zoomOut()}>
            <Minus />
          </button>
          <button aria-label="Fit visible containers" onClick={center}>
            <LocateFixed />
          </button>
        </div>
      </div>
      <div className="map-legend">
        {Object.entries(colors)
          .reverse()
          .map(([k, c]) => (
            <span key={k}>
              <i style={{ background: c }} />
              {k}
            </span>
          ))}
        <span>
          <Truck size={14} />
          Vehicle
        </span>
      </div>
    </section>
  );
}

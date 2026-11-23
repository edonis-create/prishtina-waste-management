import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import { LocateFixed, Minus, Plus, Truck, Warehouse } from "lucide-react";
import { renderToStaticMarkup } from "react-dom/server";
import { useT } from "../i18n";
import { BAND_COLOR, BAND_LABEL, PALETTE, band } from "../lib/format";
import type { Bin, LiveVehicle, Pt } from "../lib/types";
import "leaflet/dist/leaflet.css";

const BOUNDS: L.LatLngBoundsExpression = [
  [42.622, 21.105],
  [42.692, 21.223],
];
const truckSvg = renderToStaticMarkup(<Truck size={14} strokeWidth={2.4} />);
const depotSvg = renderToStaticMarkup(<Warehouse size={14} strokeWidth={2.2} />);

export interface MapRoute {
  key: string;
  legs: Pt[][];
  color: string;
  done?: number;
}

export function CityMap({
  bins,
  vehicles = [],
  routes = [],
  depot,
  selected,
  onSelect,
  height = 420,
  legend = true,
  fitKey,
  focus,
  wheel = false,
}: {
  bins: Bin[];
  vehicles?: LiveVehicle[];
  routes?: MapRoute[];
  depot?: Pt;
  selected?: string | null;
  onSelect?: (id: string) => void;
  height?: number | string;
  legend?: boolean;
  fitKey?: string;
  focus?: Pt[];
  /** Zoom with the mouse wheel; off for maps embedded in scrolling pages. */
  wheel?: boolean;
}) {
  const t = useT();
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const routeLayer = useRef<L.LayerGroup | null>(null);
  const markers = useRef(new Map<string, L.CircleMarker>());
  const trucks = useRef(new Map<string, L.Marker>());
  const select = useRef(onSelect);
  select.current = onSelect;
  const [ready, setReady] = useState(false);
  const pointsRef = useRef<Pt[]>([]);
  pointsRef.current = focus ?? bins.map((b) => [b.lat, b.lon] as Pt);

  function fit() {
    const m = map.current;
    if (!m) return;
    const pts = pointsRef.current;
    if (pts.length > 1)
      m.fitBounds(L.latLngBounds(pts), { padding: [28, 28], maxZoom: 16, animate: false });
    else m.setView(pts[0] ?? [42.656, 21.158], 15);
  }

  useEffect(() => {
    if (!host.current) return;
    const m = L.map(host.current, {
      zoomControl: false,
      zoomSnap: 0.25,
      minZoom: 13,
      maxZoom: 18,
      maxBounds: BOUNDS,
      maxBoundsViscosity: 1,
      scrollWheelZoom: wheel,
    });
    map.current = m;
    m.attributionControl.setPrefix(false);
    L.imageOverlay("/map/prishtina.svg", BOUNDS, {
      attribution:
        '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>',
    }).addTo(m);
    routeLayer.current = L.layerGroup().addTo(m);
    const ro = new ResizeObserver(() => m.invalidateSize());
    ro.observe(host.current);
    fit();
    setReady(true);
    const markerMap = markers.current;
    const truckMap = trucks.current;
    return () => {
      ro.disconnect();
      m.remove();
      map.current = null;
      markerMap.clear();
      truckMap.clear();
    };
  }, []);

  useEffect(() => {
    if (ready) fit();
  }, [fitKey, ready]);

  useEffect(() => {
    const m = map.current;
    if (!m || !ready || !depot) return;
    const marker = L.marker(depot, {
      interactive: false,
      icon: L.divIcon({ className: "depot-pin", html: depotSvg, iconSize: [24, 24], iconAnchor: [12, 12] }),
    }).addTo(m);
    return () => {
      marker.remove();
    };
  }, [ready, depot]);

  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    const ids = new Set(bins.map((b) => b.id));
    markers.current.forEach((mk, id) => {
      if (!ids.has(id)) {
        mk.remove();
        markers.current.delete(id);
      }
    });
    for (const b of bins) {
      const color = BAND_COLOR[band(b)];
      let mk = markers.current.get(b.id);
      if (!mk) {
        mk = L.circleMarker([b.lat, b.lon], { radius: 6, weight: 2, color: "#fff", fillOpacity: 1 }).addTo(m);
        mk.on("click", () => select.current?.(b.id));
        markers.current.set(b.id, mk);
      }
      const on = b.id === selected;
      mk.setLatLng([b.lat, b.lon]);
      mk.setStyle({ fillColor: color, weight: on ? 4 : 2, color: on ? "#0b2a2f" : "#fff" });
      mk.setRadius(on ? 9 : 6);
      mk.unbindTooltip().bindTooltip(
        `<b>${b.id}</b> · ${Math.round(b.fill)}%<br/>${escapeHtml(b.address)}`,
        { direction: "top", offset: [0, -4] },
      );
      if (on) mk.bringToFront();
    }
  }, [bins, ready, selected]);

  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    const ids = new Set(vehicles.map((v) => v.id));
    trucks.current.forEach((mk, id) => {
      if (!ids.has(id)) {
        mk.remove();
        trucks.current.delete(id);
      }
    });
    vehicles.forEach((v, i) => {
      let mk = trucks.current.get(v.id);
      if (!mk) {
        mk = L.marker([v.lat, v.lon], {
          zIndexOffset: 500,
          icon: L.divIcon({ className: "truck-pin", html: truckSvg, iconSize: [28, 28], iconAnchor: [14, 14] }),
        }).addTo(m);
        trucks.current.set(v.id, mk);
      }
      mk.setLatLng([v.lat, v.lon]);
      mk.getElement()?.style.setProperty("--truck", PALETTE[i % PALETTE.length]!);
      mk.unbindTooltip().bindTooltip(`<b>${v.plate}</b> · ${v.id}<br/>${t(cap(v.status))}`, {
        direction: "top",
        offset: [0, -10],
      });
    });
  }, [vehicles, ready, t]);

  const routeSig = JSON.stringify(routes.map((r) => [r.key, r.color, r.done, r.legs.length]));
  const routeRef = useRef(routes);
  routeRef.current = routes;
  useEffect(() => {
    const layer = routeLayer.current;
    if (!layer || !ready) return;
    layer.clearLayers();
    for (const r of routeRef.current)
      r.legs.forEach((leg, i) =>
        L.polyline(leg, {
          color: r.color,
          weight: 4,
          opacity: r.done !== undefined && i < r.done ? 0.3 : 0.9,
          dashArray: r.done !== undefined && i < r.done ? "4 6" : undefined,
          interactive: false,
        }).addTo(layer),
      );
  }, [routeSig, ready]);

  return (
    <div className="map-wrap" style={{ height }}>
      <div ref={host} className="map-host" aria-label={t("Map of containers and vehicles in Prishtina")} />
      <div className="map-tools">
        <button aria-label={t("Zoom in")} onClick={() => map.current?.zoomIn()}>
          <Plus size={16} />
        </button>
        <button aria-label={t("Zoom out")} onClick={() => map.current?.zoomOut()}>
          <Minus size={16} />
        </button>
        <button aria-label={t("Fit to containers")} onClick={fit}>
          <LocateFixed size={16} />
        </button>
      </div>
      {legend && (
        <div className="map-legend">
          {(["ok", "approaching", "due", "offline", "maintenance"] as const).map((k) => (
            <span key={k}>
              <i style={{ background: BAND_COLOR[k] }} />
              {t(BAND_LABEL[k])}
            </span>
          ))}
          <span>
            <Truck size={13} /> {t("Vehicle")}
          </span>
        </div>
      )}
    </div>
  );
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export function liveRoutes(vehicles: LiveVehicle[]): MapRoute[] {
  return vehicles
    .map((v, i) => ({ v, i }))
    .filter(({ v }) => v.route && v.route.legs.length)
    .map(({ v, i }) => ({
      key: v.id + v.route!.id,
      legs: v.route!.legs,
      color: PALETTE[i % PALETTE.length]!,
      done: v.route!.leg,
    }));
}

import { useEffect, useState } from "react";
import { X, SlidersHorizontal, MapPin, Trash2 } from "lucide-react";
import { useTwin } from "../store";
import { clock, colors, fillStatus, fmt } from "../types";
import type { Bin, State } from "../types";
import { CityMap } from "./Map";
import { Button } from "./ui/button";

export function City({ s }: { s: State }) {
  const [area, setArea] = useState("All neighborhoods"),
    [fill, setFill] = useState(0),
    [link, setLink] = useState("All sensors");
  const bins = s.bins.filter(
    (b) =>
      (area === "All neighborhoods" || b.area === area) &&
      b.fill >= fill &&
      (link === "All sensors" || b.online === (link === "Online")),
  );
  return (
    <>
      <div className="filters">
        <SlidersHorizontal size={17} />
        <label>
          Neighborhood
          <select value={area} onChange={(e) => setArea(e.target.value)}>
            {["All neighborhoods", ...s.areas].map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
        </label>
        <label>
          Minimum fill
          <select value={fill} onChange={(e) => setFill(+e.target.value)}>
            {[0, 25, 55, 80, 95, 100].map((n) => (
              <option key={n} value={n}>
                {n}%
              </option>
            ))}
          </select>
        </label>
        <label>
          Connectivity
          <select value={link} onChange={(e) => setLink(e.target.value)}>
            {["All sensors", "Online", "Offline"].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <span>
          {bins.length} of {s.bins.length} containers
        </span>
      </div>
      <CityMap s={s} bins={bins} large showRoutes />
      <BinTable bins={bins} />
    </>
  );
}

export function BinTable({ bins }: { bins: Bin[] }) {
  const select = useTwin((x) => x.select);
  return (
    <section className="card">
      <div className="card-head">
        <h2>Container inventory</h2>
        <span className="count-pill">{bins.length}</span>
      </div>
      <div className="table-wrap inventory">
        <table>
          <thead>
            <tr>
              <th>Container</th>
              <th>Neighborhood</th>
              <th>Fill level</th>
              <th>Battery</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {bins.map((b) => (
              <tr key={b.id}>
                <td>
                  <button className="text-btn" onClick={() => select(b.id)}>
                    {b.id}
                  </button>
                </td>
                <td>{b.area}</td>
                <td>{fmt(b.fill)}%</td>
                <td>{fmt(b.battery, 0)}%</td>
                <td>
                  <i
                    className="swatch"
                    style={{ background: colors[fillStatus(b)] }}
                  />
                  {fillStatus(b)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!bins.length && (
          <p className="empty">No containers match these filters.</p>
        )}
      </div>
    </section>
  );
}

export function Detail({ s, id }: { s: State; id: string }) {
  const select = useTwin((x) => x.select);
  const b = s.bins.find((b) => b.id === id);
  const [history, setHistory] = useState<
    { ts: number; fill: number; valid: boolean }[]
  >([]);
  useEffect(() => {
    const ctrl = new AbortController();
    fetch("/api/containers/" + id + "/history", { signal: ctrl.signal })
      .then((r) => r.json())
      .then(setHistory)
      .catch(() => {});
    return () => ctrl.abort();
  }, [id, b?.last, s.session.epoch]);
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") select(null);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [select]);
  if (!b) return null;
  return (
    <div className="scrim" onClick={() => select(null)}>
      <section
        role="dialog"
        aria-modal="true"
        aria-label={"Details for " + id}
        className="drawer"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="drawer-head">
          <span className="big-icon">
            <Trash2 />
          </span>
          <Button
            autoFocus
            variant="ghost"
            size="icon"
            aria-label="Close container details"
            onClick={() => select(null)}
          >
            <X />
          </Button>
        </div>
        <h2>{id}</h2>
        <p>
          <MapPin size={15} />
          {b.area} · Synthetic location
        </p>
        <div className="readout">
          <small>Current fill level</small>
          <strong>{fmt(b.fill)}%</strong>
          <div className="track">
            <i
              style={{ width: b.fill + "%", background: colors[fillStatus(b)] }}
            />
          </div>
        </div>
        {[
          ["Collection status", fillStatus(b)],
          ["Capacity", b.capacity + " L"],
          ["Battery", fmt(b.battery) + "%"],
          ["Temperature", fmt(b.temp) + " °C"],
          ["Connectivity", b.online ? "Online" : "Offline"],
          ["Last telemetry", clock(b.last) + " scenario time"],
          [
            "Last collection",
            b.collected ? clock(b.collected) : "No collection yet",
          ],
          ["Coordinates", b.lat.toFixed(5) + ", " + b.lon.toFixed(5)],
        ].map(([k, v]) => (
          <div className="metric-line" key={k}>
            <span>{k}</span>
            <strong>{v}</strong>
          </div>
        ))}
        <h3>Recent readings</h3>
        {history.slice(0, 5).map((h, i) => (
          <div key={i} className="metric-line">
            <span>{clock(h.ts)}</span>
            <strong>
              {fmt(h.fill)}% {!h.valid && "· flagged"}
            </strong>
          </div>
        ))}
      </section>
    </div>
  );
}

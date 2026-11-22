import { useState } from "react";
import { Route, Truck } from "lucide-react";
import { action, useTwin } from "../store";
import { fmt, km } from "../types";
import type { State } from "../types";
import { CityMap } from "./Map";
import { Button } from "./ui/button";

export function Planner({ s }: { s: State }) {
  const [threshold, setThreshold] = useState(80),
    [approx, setApprox] = useState(false);
  const p = s.plan,
    busy = useTwin((x) => x.busy) || !!s.session.demo,
    nav = useTwin((x) => x.navigate);
  return (
    <>
      <section className="card manual-controls">
        <div className="card-head">
          <h2>Collection strategy</h2>
          <span className="tag">OR-Tools CVRP</span>
        </div>
        <div className="card-pad filters">
          <label>
            Minimum fill %
            <input
              type="number"
              min="0"
              max="100"
              value={threshold}
              onChange={(e) => setThreshold(+e.target.value)}
            />
          </label>
          <label>
            Distance model
            <select
              value={String(approx)}
              onChange={(e) => setApprox(e.target.value === "true")}
            >
              <option value="false">Offline street network</option>
              <option value="true">Approximate distance</option>
            </select>
          </label>
          <Button
            disabled={busy || threshold < 0 || threshold > 100}
            onClick={() =>
              action("routes/optimize", { threshold, approximate: approx })
            }
          >
            <Route />
            {busy ? "Working…" : "Optimize routes"}
          </Button>
        </div>
      </section>
      {p ? (
        <>
          <div className="result-grid">
            {[
              ["Baseline distance", km(p.baseline)],
              ["Optimized distance", km(p.optimized)],
              ["Distance saved", fmt(p.improvement) + "%"],
              ["Planned stops", String(p.count)],
            ].map(([k, v]) => (
              <div className="card result" key={k}>
                <small>{k}</small>
                <strong>{v}</strong>
              </div>
            ))}
          </div>
          <section className="card">
            <div className="card-head">
              <h2>Route assignments</h2>
              <span className="muted">{p.model}</span>
            </div>
            <div className="card-pad">
              <p className="muted">
                Fleet work time including service and depot returns ·{" "}
                {fmt(p.baselineMinutes)} min baseline / {fmt(p.minutes)} min
                optimized. Capacity-deferred stops · {p.skipped.length}.
              </p>
              {p.routes.map((r) => (
                <div key={r.vehicle} className="route-row">
                  <Truck size={19} />
                  <strong>{r.vehicle}</strong>
                  <span>
                    {r.stops.length} stops · {km(r.distance)} ·{" "}
                    {r.demands.reduce((a, b) => a + b, 0).toLocaleString()} L
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={
                      busy ||
                      !["Ready", "Complete"].includes(
                        s.vehicles.find((v) => v.id === r.vehicle)!.status,
                      )
                    }
                    onClick={() =>
                      action("vehicles/" + r.vehicle + "/control", {
                        action: "assign",
                      })
                    }
                  >
                    Assign route
                  </Button>
                </div>
              ))}
              <button
                className="text-btn"
                onClick={() => nav("Fleet management")}
              >
                Manage fleet
              </button>
            </div>
          </section>
        </>
      ) : (
        <div className="info-line">
          <Route />
          Generate a plan to compare a capacity-feasible nearest-neighbor
          baseline with OR-Tools using the same stops and fleet.
        </div>
      )}
      <CityMap s={s} large showRoutes previewRoutes title="Collection routes" />
    </>
  );
}

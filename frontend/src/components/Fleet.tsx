import { Pause, Play, RotateCcw, Truck, Check } from "lucide-react";
import { action, useTwin } from "../store";
import { clock, km } from "../types";
import type { State } from "../types";
import { CityMap } from "./Map";
import { Button } from "./ui/button";

export function Fleet({ s }: { s: State }) {
  const busy = useTwin((x) => x.busy) || !!s.session.demo,
    nav = useTwin((x) => x.navigate);
  return (
    <>
      {s.session.demo && (
        <CityMap s={s} large showRoutes title="Fleet positions" />
      )}
      <div className="fleet-grid">
        {s.vehicles.map((v) => {
          const assigned = s.plan?.routes.find((r) => r.vehicle === v.id);
          const cmd = (a: string) =>
            action("vehicles/" + v.id + "/control", { action: a });
          return (
            <section className="card" key={v.id}>
              <div className="card-head">
                <div className="card-name">
                  <Truck size={19} />
                  <h2>{v.id}</h2>
                </div>
                <span className="status green">{v.status}</span>
              </div>
              <div className="card-pad">
                <div className="metric-line">
                  <span>Vehicle load</span>
                  <strong>
                    {v.load.toLocaleString()} / {v.capacity.toLocaleString()} L
                  </strong>
                </div>
                <div className="track">
                  <i style={{ width: (v.load / v.capacity) * 100 + "%" }} />
                </div>
                <div className="metric-line">
                  <span>Completed stops</span>
                  <strong>{v.completed}</strong>
                </div>
                <div className="metric-line">
                  <span>Remaining distance</span>
                  <strong>{km(v.remaining)}</strong>
                </div>
                <p className="muted route-stops">
                  {v.route?.stops.join(" → ") || "Awaiting route assignment"}
                </p>
                <div className="actions">
                  {["Ready", "Complete"].includes(v.status) ? (
                    <Button
                      disabled={busy}
                      onClick={() =>
                        assigned ? cmd("assign") : nav("Route planner")
                      }
                    >
                      {assigned ? "Assign route" : "Plan a route"}
                    </Button>
                  ) : (
                    <Button
                      disabled={busy}
                      onClick={() =>
                        cmd(
                          v.status === "Collecting"
                            ? "pause"
                            : v.status === "Paused"
                              ? "resume"
                              : "start",
                        )
                      }
                    >
                      {v.status === "Collecting" ? <Pause /> : <Play />}
                      {v.status === "Collecting"
                        ? "Pause collection"
                        : v.status === "Paused"
                          ? "Resume collection"
                          : "Start collection"}
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() => cmd("reset")}
                    title="Reset position and unload"
                  >
                    <RotateCcw />
                    Reset
                  </Button>
                </div>
              </div>
            </section>
          );
        })}
      </div>
      {!s.session.demo && (
        <CityMap s={s} large showRoutes title="Fleet positions" />
      )}
      {s.collections.length > 0 && (
        <section className="card">
          <div className="card-head">
            <h2>Latest collections</h2>
          </div>
          {s.collections.slice(0, 8).map((c) => (
            <div className="list-row" key={c.id}>
              <Check size={16} />
              <strong>{c.vehicle}</strong>collected {c.litres} L from {c.device}
              <span>{clock(c.ts)}</span>
            </div>
          ))}
        </section>
      )}
    </>
  );
}

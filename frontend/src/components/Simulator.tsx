import { useState } from "react";
import {
  Battery,
  FlaskConical,
  Pause,
  Play,
  RotateCcw,
  Radio,
  Trash2,
  AlertTriangle,
} from "lucide-react";
import { action, useTwin } from "../store";
import { clock, fmt } from "../types";
import type { State } from "../types";
import { Button } from "./ui/button";
import { BinTable } from "./Inventory";

export function Simulator({ s }: { s: State }) {
  const [id, setId] = useState(s.bins[0].id),
    [value, setValue] = useState(90),
    [reset, setReset] = useState(false);
  const b = s.bins.find((b) => b.id === id)!,
    busy = useTwin((x) => x.busy);
  const sensor = (a: string) =>
    action("containers/" + id + "/control", {
      action: a,
      ...(a === "override" ? { value } : {}),
    });
  return (
    <>
      <div className="two-grid">
        <section className="card">
          <div className="card-head">
            <h2>Simulation clock</h2>
            <FlaskConical size={19} />
          </div>
          <div className="card-pad form-stack">
            <div className="readout">
              <small>Scenario time · Prishtina</small>
              <strong>{clock(s.session.clock)}</strong>
              <span>
                {s.session.running ? "Running" : "Paused"} · {s.session.speed}×
                speed
              </span>
            </div>
            <label>
              Simulation speed
              <select
                value={s.session.speed}
                onChange={(e) =>
                  action("simulation", {
                    action: "speed",
                    speed: +e.target.value,
                  })
                }
              >
                {Array.from(
                  new Set([1, 4, 8, 24, 60, 180, 360, s.session.speed]),
                )
                  .sort((a, b) => a - b)
                  .map((n) => (
                    <option key={n} value={n}>
                      {n}× real time
                    </option>
                  ))}
              </select>
            </label>
            <div className="actions">
              <Button
                disabled={busy}
                onClick={() =>
                  action("simulation", {
                    action: s.session.running ? "pause" : "start",
                  })
                }
              >
                {s.session.running ? <Pause /> : <Play />}
                {s.session.running ? "Pause simulation" : "Start simulation"}
              </Button>
              <Button variant="outline" onClick={() => setReset(true)}>
                <RotateCcw />
                Reset scenario
              </Button>
            </div>
            {reset && (
              <div className="confirm">
                Reset readings, routes, alerts and collections to the seeded
                scenario?
                <div className="actions">
                  <Button
                    variant="danger"
                    onClick={async () => {
                      await action("simulation", { action: "reset" });
                      setReset(false);
                    }}
                  >
                    Confirm reset
                  </Button>
                  <Button variant="ghost" onClick={() => setReset(false)}>
                    Cancel
                  </Button>
                </div>
              </div>
            )}
          </div>
        </section>
        <section className="card">
          <div className="card-head">
            <h2>Sensor controls</h2>
            <Radio size={19} />
          </div>
          <div className="card-pad form-stack">
            <label>
              Container
              <select value={id} onChange={(e) => setId(e.target.value)}>
                {s.bins.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.id} · {b.area}
                  </option>
                ))}
              </select>
            </label>
            <div className="inline-read">
              <span>
                <Trash2 />
                {fmt(b.fill)}%
              </span>
              <span>
                <Battery />
                {fmt(b.battery)}%
              </span>
              <span className={"status " + (b.online ? "green" : "amber")}>
                {b.online ? "Online" : "Offline"}
              </span>
            </div>
            <label>
              Manual fill override · {value}%
              <input
                type="range"
                min="0"
                max="100"
                value={value}
                onChange={(e) => setValue(+e.target.value)}
              />
            </label>
            <div className="actions">
              <Button
                variant="outline"
                disabled={!b.online || busy}
                onClick={() => sensor("override")}
              >
                Apply fill
              </Button>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => sensor(b.online ? "disconnect" : "restore")}
              >
                {b.online ? "Disconnect sensor" : "Restore connectivity"}
              </Button>
            </div>
            <div className="actions">
              <Button
                variant="danger"
                disabled={!b.online || busy}
                onClick={() => sensor("emergency")}
              >
                <AlertTriangle />
                Emergency fill
              </Button>
              <Button
                variant="outline"
                disabled={!b.online || busy}
                onClick={() => sensor("anomaly")}
              >
                Inject anomaly
              </Button>
            </div>
          </div>
        </section>
      </div>
      <BinTable bins={s.bins} />
    </>
  );
}

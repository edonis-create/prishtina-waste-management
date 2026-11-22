import { useEffect, useState } from "react";
import {
  FlaskConical,
  RadioTower,
  Play,
  SlidersHorizontal,
  Activity,
} from "lucide-react";
import { action, useTwin } from "../store";
import { fmt } from "../types";
import type { Profile, State } from "../types";
import { Button } from "./ui/button";
import { LatencyChart } from "./Charts";
export function NetworkLab({ s }: { s: State }) {
  const [name, setName] = useState(s.session.profile),
    [conf, setConf] = useState<Profile>(s.session.profiles[name]);
  const [count, setCount] = useState(600),
    [burst, setBurst] = useState(12),
    [seed, setSeed] = useState(2026);
  const busy = useTwin((x) => x.busy);
  const signature = JSON.stringify(s.session.profiles[name]);
  useEffect(() => {
    setConf(JSON.parse(signature));
  }, [name, signature]);
  const labels: [keyof Profile, string, number, number, number][] = [
    ["latency", "Base latency (ms)", 0, 5000, 1],
    ["jitter", "Jitter ± (ms)", 0, 3000, 1],
    ["loss", "Message loss (%)", 0, 100, 0.1],
    ["throughput", "Uplink (Mbps)", 0.001, 10000, 0.001],
  ];
  const comp = s.comparison,
    net = s.network[s.session.profile];
  const data = comp
    ? comp.results["4G-like"].series.map((x, i) => ({
        index: x.index,
        "4G-like": x.ms,
        "5G-like": comp.results["5G-like"].series[i].ms,
      }))
    : [];
  const live = [...s.events]
    .reverse()
    .map((e) => ({ index: e.seq, [e.profile]: e.e2e }));
  return (
    <>
      <div className="two-grid manual-controls">
        <section className="card">
          <div className="card-head">
            <h2>Live network profile</h2>
            <SlidersHorizontal size={18} />
          </div>
          <form
            className="card-pad form-stack"
            onSubmit={(e) => {
              e.preventDefault();
              action("network/profile", { name, settings: conf });
            }}
          >
            <label>
              Profile to edit
              <select value={name} onChange={(e) => setName(e.target.value)}>
                <option>4G-like</option>
                <option>5G-like</option>
              </select>
            </label>
            <div className="form-grid">
              {labels.map(([key, label, min, max, step]) => (
                <label key={key}>
                  {label}
                  <input
                    required
                    type="number"
                    min={min}
                    max={max}
                    step={step}
                    value={conf[key]}
                    onChange={(e) =>
                      setConf({ ...conf, [key]: +e.target.value })
                    }
                  />
                </label>
              ))}
            </div>
            <Button disabled={busy}>
              <RadioTower />
              Apply live profile
            </Button>
          </form>
        </section>
        <section className="card">
          <div className="card-head">
            <h2>Paired comparison</h2>
            <FlaskConical size={18} />
          </div>
          <form
            className="card-pad form-stack"
            onSubmit={(e) => {
              e.preventDefault();
              action("network/compare", { count, burst, seed });
            }}
          >
            <p>
              Replay the same messages and random draws under both profiles.
              Each report carries 320 bytes.
            </p>
            <div className="form-grid">
              <label>
                Messages
                <input
                  required
                  type="number"
                  min="1"
                  max="6000"
                  value={count}
                  onChange={(e) => setCount(+e.target.value)}
                />
              </label>
              <label>
                Reports per burst
                <input
                  required
                  type="number"
                  min="1"
                  max="600"
                  value={burst}
                  onChange={(e) => setBurst(+e.target.value)}
                />
              </label>
              <label>
                Random seed
                <input
                  required
                  type="number"
                  min="0"
                  max="99999999"
                  value={seed}
                  onChange={(e) => setSeed(+e.target.value)}
                />
              </label>
            </div>
            <Button disabled={busy}>
              <Play />
              Run paired comparison
            </Button>
          </form>
        </section>
      </div>
      {comp && (
        <section className="card">
          <div className="card-head">
            <h2>Comparison results</h2>
            <span className="tag">Model replay · seed {comp.seed}</span>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  {[
                    "Profile",
                    "Delivered / sent",
                    "Dropped",
                    "Success",
                    "Mean delay",
                    "P95",
                    "Stale",
                    "Alert delay",
                    "Missed alerts",
                  ].map((x) => (
                    <th key={x}>{x}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {Object.entries(comp.results).map(([k, r]) => (
                  <tr key={k}>
                    <td>
                      <strong>{k}</strong>
                    </td>
                    <td>
                      {r.delivered} / {r.generated}
                    </td>
                    <td>{r.dropped}</td>
                    <td>{fmt(r.success)}%</td>
                    <td>{fmt(r.latency)} ms</td>
                    <td>{fmt(r.p95)} ms</td>
                    <td>{r.stale}</td>
                    <td>{fmt(r.alertDelay)} ms</td>
                    <td>{r.missedAlerts}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="chart-label">
            <strong>Modeled delivery latency</strong>
            <span>
              <i className="swatch" style={{ background: "#7c70b3" }} />
              4G-like　
              <i className="swatch" style={{ background: "#17896d" }} />
              5G-like
            </span>
          </div>
          <LatencyChart data={data} />
          <p className="chart-note">
            First {data.length} reports · gaps indicate drops · {comp.burst}{" "}
            reports per burst. Results retain the profile settings used at run
            time.
          </p>
        </section>
      )}
      <section className="card">
        <div className="card-head">
          <h2>Live delivery measurements</h2>
          <span className="tag">
            <Activity size={13} />
            {s.session.profile}
          </span>
        </div>
        <div className="metric-tiles">
          {Object.entries({
            Generated: net.generated,
            Delivered: net.delivered,
            Dropped: net.dropped,
            Pending: net.pending,
            "Success %": net.success,
            "Stale events": net.stale,
            "Model delay (ms)": net.latency,
            "Backend (ms)": net.processing,
            "End to end (ms)": net.e2e,
            "Alert delay (ms)": net.alertDelay,
          }).map(([k, v]) => (
            <div key={k}>
              <small>{k}</small>
              <strong>{fmt(v, 2)}</strong>
            </div>
          ))}
        </div>
        <div className="chart-label">
          <strong>Recent end-to-end delivery time</strong>
          <span>Milliseconds</span>
        </div>
        <LatencyChart data={live} />
      </section>
      <section className="card">
        <div className="card-head">
          <h2>How to interpret this experiment</h2>
        </div>
        <div className="card-pad prose">
          <p>
            Each profile applies delay, bounded jitter, FIFO serialization and
            probabilistic message loss before publication. MQTT runs at the
            application layer. The local broker receives the surviving reports;
            the simulator does not implement the 3GPP 5G NR radio stack.
          </p>
          <p>
            These defaults are illustrative. Sparse smart-bin telemetry can work
            well over 4G. Differences depend on density, mobility, available
            uplink capacity and service deadlines. A reading that arrives after
            250 ms counts as late under this classroom rule. Local scheduling
            and database work also affect observed end-to-end time.
          </p>
        </div>
      </section>
    </>
  );
}

import {
  RadioTower,
  Trash2,
  Truck,
  ChartNoAxesColumn,
  Layers3,
  ChevronRight,
  MapPinned,
  Route,
  CheckCheck,
  Activity,
  Radio,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useTwin } from "../store";
import type { State } from "../types";
import { fmt, km } from "../types";
import { CityMap } from "./Map";
import { Analytics, LatencyChart } from "./Charts";

function Stat({
  label,
  value,
  unit,
  icon: Icon,
  foot,
  tone,
  children,
}: {
  label: string;
  value: string;
  unit?: string;
  icon: LucideIcon;
  foot: string;
  tone: string;
  children?: React.ReactNode;
}) {
  return (
    <div className={"stat " + tone}>
      <div className="stat-top">
        <span>{label}</span>
        <i>
          <Icon size={18} />
        </i>
      </div>
      <div className="stat-value">
        {value}
        <small>{unit}</small>
      </div>
      <div className="stat-foot">
        {children}
        {foot}
      </div>
    </div>
  );
}
export function Overview({ s }: { s: State }) {
  const select = useTwin((x) => x.select),
    navigate = useTwin((x) => x.navigate);
  const due = s.bins
    .filter((b) => b.online && b.fill >= 80)
    .sort((a, b) => b.fill - a.fill);
  const avg = s.bins.reduce((n, b) => n + b.fill, 0) / s.bins.length;
  const active = s.vehicles.filter((v) => v.status === "Collecting").length,
    online = s.bins.filter((b) => b.online).length;
  const net = s.network[s.session.profile];
  return (
    <>
      <div className="stats">
        <Stat
          label="Monitored containers"
          value={String(s.bins.length)}
          icon={Layers3}
          tone="forest"
          foot={"Across " + s.areas.length + " neighborhoods"}
        >
          <MapPinned size={13} />
        </Stat>
        <Stat
          label="Collection required"
          value={String(due.length)}
          icon={Trash2}
          tone="orange"
          foot="Online bins at 80% or above"
        >
          <i className="dot" />
        </Stat>
        <Stat
          label="Average fill level"
          value={fmt(avg)}
          unit="%"
          icon={ChartNoAxesColumn}
          tone="teal"
          foot="Across all monitored bins"
        >
          <span className="mini-bar">
            <i style={{ width: avg + "%" }} />
          </span>
        </Stat>
        <Stat
          label="Active vehicles"
          value={String(active)}
          unit={" / " + s.vehicles.length}
          icon={Truck}
          tone="blue"
          foot={
            s.vehicles.filter(
              (v) => v.status === "Ready" || v.status === "Complete",
            ).length + " available for dispatch"
          }
        >
          <i className="dot" />
        </Stat>
      </div>
      <div className="main-grid">
        <CityMap s={s} />
        <aside className="card dispatch">
          <div className="card-head">
            <h2>Dispatch queue</h2>
            <span className="count-pill">{due.length}</span>
          </div>
          <div className="queue-caption">Highest fill levels first</div>
          <div className="queue-list">
            {due.slice(0, 5).map((b, i) => (
              <button
                key={b.id}
                onClick={() => select(b.id)}
                className="queue-row"
              >
                <span className={"bin-icon " + (i === 0 ? "hot" : "")}>
                  <Trash2 size={17} />
                </span>
                <span className="queue-id">
                  <strong>{b.id}</strong>
                  <small>{b.area}</small>
                </span>
                <span className="fill-tag">{fmt(b.fill, 0)}%</span>
              </button>
            ))}
            {!due.length && (
              <p className="empty">No bins currently need dispatch.</p>
            )}
          </div>
          <button
            className="queue-link"
            onClick={() => navigate("Route planner")}
          >
            <Route size={15} />
            Open route planner
            <ChevronRight size={15} />
          </button>
        </aside>
      </div>
      <section className="section-heading">
        <h2>Operational insights</h2>
        <span>Current simulation session</span>
      </section>
      <div className="pulse-strip">
        <div>
          <RadioTower />
          <span>
            Network profile<strong>{s.session.profile}</strong>
          </span>
        </div>
        <div>
          <Radio />
          <span>
            Connected sensors
            <strong>
              {online} / {s.bins.length}
            </strong>
          </span>
        </div>
        <div>
          <Activity />
          <span>
            Delivery success<strong>{fmt(net.success)}%</strong>
          </span>
        </div>
        <div>
          <CheckCheck />
          <span>
            Completed collections<strong>{s.totalCollections}</strong>
          </span>
        </div>
        <div>
          <Route />
          <span>
            Estimated route distance
            <strong>{s.plan ? km(s.plan.optimized) : "No plan yet"}</strong>
          </span>
        </div>
      </div>
      <Analytics s={s} />
      <section className="card">
        <div className="card-head">
          <h2>Telemetry delivery latency</h2>
          <span className="muted">Latest transmissions · milliseconds</span>
        </div>
        <div className="chart-label">
          <span>
            <i className="swatch" style={{ background: "#7c70b3" }} />
            Modelled delay　
            <i className="swatch" style={{ background: "#17896d" }} />
            End to end
          </span>
        </div>
        <LatencyChart
          a="Modelled"
          b="End to end"
          data={[...s.events]
            .reverse()
            .map((e) => ({
              index: e.seq,
              Modelled: e.status === "delivered" ? e.delay : null,
              "End to end": e.e2e,
            }))}
        />
      </section>
      <Events s={s} />
    </>
  );
}
export function Events({ s }: { s: State }) {
  return (
    <section className="card">
      <div className="card-head">
        <h2>Recent IoT events</h2>
        <span className="tag">
          <Radio size={13} /> MQTT telemetry
        </span>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Message</th>
              <th>Container</th>
              <th>Profile</th>
              <th>Outcome</th>
              <th>Model delay</th>
              <th>End to end</th>
            </tr>
          </thead>
          <tbody>
            {s.events.slice(0, 7).map((e) => (
              <tr key={e.seq}>
                <td className="mono">#{e.seq}</td>
                <td>{e.device}</td>
                <td>{e.profile}</td>
                <td>
                  <span
                    className={
                      "status " + (e.status === "delivered" ? "green" : "amber")
                    }
                  >
                    {e.status}
                  </span>
                </td>
                <td>{fmt(e.delay)} ms</td>
                <td>{fmt(e.e2e)} ms</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!s.events.length && (
          <p className="empty">Waiting for the first sensor transmission.</p>
        )}
      </div>
    </section>
  );
}

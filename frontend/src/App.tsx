import { useEffect, useState } from "react";
import {
  LayoutDashboard,
  Map,
  Truck,
  Route,
  RadioTower,
  FlaskConical,
  Bell,
  Play,
  Pause,
  RotateCcw,
  X,
  Menu,
  ChevronRight,
  PanelLeft,
  MapPin,
  Clock3,
  TriangleAlert,
  CheckCheck,
  Presentation,
  Layers3,
  Signal,
  Check,
  Network,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { action, connect, useTwin } from "./store";
import type { Page, State } from "./types";
import { clock, fmt, km } from "./types";
import { Button } from "./components/ui/button";
import { Overview } from "./components/Overview";
import {
  City,
  Fleet,
  Planner,
  Simulator,
  Alerts,
  Detail,
} from "./components/Operations";
import { NetworkLab } from "./components/Network";

const groups: { name: string; items: [Page, LucideIcon][] }[] = [
  {
    name: "Operations",
    items: [
      ["Overview", LayoutDashboard],
      ["City map", Map],
      ["Fleet management", Truck],
      ["Route planner", Route],
    ],
  },
  {
    name: "Simulation",
    items: [
      ["Sensor simulator", FlaskConical],
      ["Network lab", RadioTower],
      ["Alerts", Bell],
    ],
  },
];
const titles: Record<Page, [string, string]> = {
  Overview: [
    "Operations overview",
    "Live container telemetry and collection activity across Prishtina.",
  ],
  "City map": [
    "City map",
    "Explore container conditions and fleet positions on the offline city map.",
  ],
  "Fleet management": [
    "Fleet management",
    "Assign routes, follow collection progress and manage vehicle capacity.",
  ],
  "Route planner": [
    "Route planner",
    "Compare collection strategies using the same containers and fleet.",
  ],
  "Sensor simulator": [
    "Sensor simulator",
    "Control the scenario clock and inject reproducible sensor events.",
  ],
  "Network lab": [
    "Network lab",
    "Explore how network conditions affect message delivery and alerts.",
  ],
  Alerts: [
    "Alert center",
    "Review and acknowledge events from the current simulation.",
  ],
};
const stages: [Page, string, string, number][] = [
  [
    "Overview",
    "Meet the municipal digital twin",
    "The dashboard combines synthetic bin readings, a three-truck fleet and a local MQTT link.",
    30,
  ],
  [
    "City map",
    "Watch Prishtina’s containers fill",
    "The scenario clock now runs at 180×. Select a marker to inspect its fill, battery and latest reading.",
    40,
  ],
  [
    "Alerts",
    "Follow an overflow alert",
    "PR-001 receives an emergency fill. Its update travels through the network emulator and the MQTT broker.",
    35,
  ],
  [
    "Route planner",
    "Compare two dispatch strategies",
    "Both algorithms serve the same eligible containers. Inspect the computed distances and capacity-constrained assignments.",
    45,
  ],
  [
    "Fleet management",
    "Follow the collection vehicles",
    "Trucks follow their assigned paths. Servicing a container transfers waste to the truck and records a collection.",
    75,
  ],
  [
    "Network lab",
    "Compare 4G-like and 5G-like profiles",
    "Both profiles replay identical messages and random draws. Compare delay, delivery and missed alerts.",
    50,
  ],
  [
    "Overview",
    "Review the classroom results",
    "The figures below come from this run. Use them to explain when a faster uplink changes collection visibility.",
    25,
  ],
];
function PresentationBar({ s }: { s: State }) {
  const d = s.session.demo!,
    entry = stages[d.stage],
    busy = useTwin((x) => x.busy);
  return (
    <section className="presentation-bar">
      <div className="stage-meta">
        <Presentation size={17} />
        Classroom demo <span>Step {d.stage + 1} of 7</span>
      </div>
      <div className="demo-body">
        <div>
          <h2>{d.finished ? "Classroom demo complete" : entry[1]}</h2>
          <p>{entry[2]}</p>
        </div>
        <div className="actions">
          {!d.finished && (
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() =>
                action("demo", { action: d.paused ? "resume" : "pause" })
              }
            >
              {d.paused ? <Play /> : <Pause />}
              {d.paused ? "Resume" : "Pause"}
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => action("demo", { action: "start" })}
          >
            <RotateCcw />
            Restart
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => action("demo", { action: "end" })}
          >
            End demo
          </Button>
        </div>
      </div>
      {d.stage === 6 && (
        <div className="summary-values">
          <span>
            <CheckCheck />
            {s.totalCollections} collections
          </span>
          <span>
            <Route />
            {km(s.vehicles.reduce((a, v) => a + v.travelled, 0))} travelled
          </span>
          <span>
            <Network />
            {s.comparison?.count ?? 0} reports per profile
          </span>
        </div>
      )}
      <div className="stage-progress">
        {stages.map((_, i) => (
          <i
            key={i}
            style={{
              background:
                i < d.stage || d.finished
                  ? "#b7ef8d"
                  : i === d.stage
                    ? "linear-gradient(to right,#b7ef8d " +
                      (100 * d.elapsed) / entry[3] +
                      "%,#57817b 0%)"
                    : "#57817b",
            }}
          />
        ))}
      </div>
    </section>
  );
}
export default function App() {
  const {
    data: s,
    page,
    navigate,
    selected,
    error,
    clear,
    live,
    busy,
  } = useTwin();
  const [mobile, setMobile] = useState(false),
    [confirm, setConfirm] = useState(false);
  useEffect(() => connect(), []);
  const stage = s?.session.demo?.stage,
    epoch = s?.session.epoch;
  useEffect(() => {
    if (stage !== undefined) {
      navigate(stages[stage][0]);
      window.scrollTo(0, 0);
    }
  }, [stage, epoch, navigate]);
  function go(p: Page) {
    navigate(p);
    setMobile(false);
    window.scrollTo(0, 0);
  }
  const active = s?.session.running;
  return (
    <div className="shell">
      {mobile && (
        <div className="mobile-shade" onClick={() => setMobile(false)} />
      )}
      <aside className={"sidebar " + (mobile ? "open" : "")}>
        <div className="brand">
          <img src="/mark.svg" alt="" />
          <div>
            <strong>Prishtina</strong>
            <span>Smart Waste</span>
          </div>
        </div>
        <div className="side-rule" />
        <nav aria-label="Main navigation">
          {groups.map((g) => (
            <div className="nav-group" key={g.name}>
              <div className="nav-label">{g.name}</div>
              {g.items.map(([p, Icon]) => (
                <button
                  key={p}
                  className={"nav-item " + (page === p ? "active" : "")}
                  onClick={() => go(p)}
                  aria-current={page === p ? "page" : undefined}
                >
                  <Icon size={18} />
                  <span>{p}</span>
                  {p === "Alerts" && !!s?.openAlerts && <i>{s.openAlerts}</i>}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="side-bottom">
          <div className="lab-icon">
            <RadioTower size={19} />
          </div>
          <div>
            <strong>Local simulation</strong>
            <small>5G networks lab</small>
          </div>
          <i className={"side-dot " + (s?.broker ? "on" : "")} />
        </div>
      </aside>
      <main>
        <header className="topbar">
          <div className="crumb">
            <button
              className="mobile-toggle"
              aria-label="Open navigation"
              onClick={() => setMobile(true)}
            >
              <Menu />
            </button>
            <PanelLeft size={16} className="desktop-crumb" />
            <span>Workspace</span>
            <ChevronRight size={13} />
            <b>{page}</b>
          </div>
          <div className="top-status">
            <span className="sim-tag">
              <FlaskConical size={13} />
              Simulated data
            </span>
            <i />
            <button
              aria-label="Open notifications"
              onClick={() => go("Alerts")}
            >
              <Bell size={18} />
              {!!s?.openAlerts && <em />}
            </button>
          </div>
        </header>
        <div className="content">
          <div className="context-line">
            <MapPin size={14} />
            <span>Prishtina, Kosovo</span>
            <i />
            5G-Enabled Urban Waste Management
          </div>
          <div className="page-head">
            <div>
              <h1>{titles[page][0]}</h1>
              <p>{titles[page][1]}</p>
            </div>
            {s && !s.session.demo && (
              <Button onClick={() => setConfirm(true)} className="demo-btn">
                <Play size={16} fill="currentColor" />
                Start Classroom Demo
              </Button>
            )}
          </div>
          {error && (
            <div className="error" role="alert">
              <TriangleAlert size={17} />
              {error}
              <button onClick={clear} aria-label="Dismiss error">
                <X size={16} />
              </button>
            </div>
          )}
          {!s ? (
            <div className="card empty">
              Connecting to the local simulation…
            </div>
          ) : (
            <>
              {s.session.demo && <PresentationBar s={s} />}
              <div className="session-row">
                <span>
                  <i className={"dot " + (active ? "green-dot" : "")} />
                  {active ? "Simulation running" : "Simulation paused"}
                </span>
                <span>
                  <Clock3 size={13} />
                  {clock(s.session.clock)} scenario time
                </span>
                <span className="session-speed">
                  {fmt(s.session.speed, 0)}× speed
                </span>
                <span className="connection">
                  <Signal size={15} />
                  {live
                    ? s.broker
                      ? "MQTT connected"
                      : "Broker reconnecting"
                    : "Reconnecting stream"}
                </span>
              </div>
              <div
                className={
                  "modules " +
                  (s.session.demo && !s.session.demo.finished
                    ? "demo-active"
                    : "")
                }
              >
                {page === "Overview" && <Overview s={s} />}{" "}
                {page === "City map" && <City s={s} />}{" "}
                {page === "Fleet management" && <Fleet s={s} />}{" "}
                {page === "Route planner" && <Planner s={s} />}{" "}
                {page === "Sensor simulator" && <Simulator s={s} />}{" "}
                {page === "Network lab" && <NetworkLab s={s} />}{" "}
                {page === "Alerts" && <Alerts s={s} />}
              </div>
              <footer>
                <span>
                  <Layers3 size={13} />
                  Prishtina Smart Waste
                </span>
                <span>
                  University digital twin · All operational data simulated
                </span>
              </footer>
            </>
          )}
        </div>
      </main>
      {s && selected && <Detail s={s} id={selected} />}
      {confirm && (
        <div className="scrim modal-align">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="demo-start"
            className="modal"
          >
            <span className="big-icon">
              <Presentation />
            </span>
            <h2 id="demo-start">Start the classroom demo?</h2>
            <p>
              This starts a fresh seeded session and clears the current
              scenario. Seven guided stages take about five minutes. You can
              pause at any stage.
            </p>
            <div className="actions">
              <Button
                autoFocus
                disabled={busy}
                onClick={async () => {
                  if (await action("demo", { action: "start" }))
                    setConfirm(false);
                }}
              >
                <Check />
                Start guided demo
              </Button>
              <Button variant="outline" onClick={() => setConfirm(false)}>
                Cancel
              </Button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

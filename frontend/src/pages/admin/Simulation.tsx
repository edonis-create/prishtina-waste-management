import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Cpu,
  Database,
  FlaskConical,
  Pause,
  Play,
  PlugZap,
  RadioTower,
  RotateCcw,
  Unplug,
  Zap,
} from "lucide-react";
import { useT } from "../../i18n";
import { api } from "../../lib/api";
import { useLive } from "../../lib/live";
import { PALETTE, dateTime, ms, num, pct } from "../../lib/format";
import type { Profile } from "../../lib/types";
import { LineSeries } from "../../components/charts";
import {
  Badge,
  Button,
  Card,
  Confirm,
  ErrorNote,
  Field,
  FillBar,
  Note,
  PageHeader,
  Segmented,
  Spinner,
  toast,
  useAction,
  useFetch,
} from "../../components/ui";

interface Result {
  generated: number;
  delivered: number;
  dropped: number;
  success: number;
  latency: number | null;
  p95: number | null;
  stale: number;
  alertDelay: number | null;
  missedAlerts: number;
  series: { index: number; ms: number | null }[];
}
interface Status {
  running: boolean;
  acceleration: number;
  reportInterval: number;
  profile: string;
  profiles: Record<string, Profile>;
  defaults: Record<string, Profile>;
  seed: number;
  seededAt: number;
  seq: number;
  broker: boolean;
  comparison: { seed: number; count: number; burst: number; ts: number; results: Record<string, Result> } | null;
  counts: Record<string, number>;
}

const SPEEDS = [1, 5, 10, 30, 60, 120, 360];
const INTERVALS = [15, 30, 60, 120, 300, 900];

export default function Simulation() {
  const t = useT();
  const status = useFetch((signal) => api<Status>("admin/simulation", { signal }), []);
  const { run, busy } = useAction();
  const [resetOpen, setResetOpen] = useState(false);
  const [days, setDays] = useState(14);
  const s = status.data;
  const patch = (body: object, msg: string) =>
    run("sim", async () => status.setData(await api<Status>("admin/simulation", { method: "PATCH", body })), msg);
  return (
    <>
      <PageHeader
        title={t("Simulation console")}
        subtitle={t("Controls for the simulated sensors, fleet and 5G link. Only administrators can see this page.")}
        actions={<Badge tone="amber"><FlaskConical size={12} /> {t("Test environment")}</Badge>}
      />
      <ErrorNote error={status.error} onRetry={status.reload} />
      {!s ? (
        <Spinner />
      ) : (
        <>
          <div className="grid-2">
            <Card title={t("Simulation engine")} icon={Cpu} actions={s.running ? <Badge tone="green" dot>{t("Running")}</Badge> : <Badge tone="amber" dot>{t("Paused")}</Badge>}>
              <div className="stack">
                <p className="muted-text">
                  {t("Timestamps always follow the real clock. Acceleration speeds up waste deposition, battery drain and vehicle movement.")}
                </p>
                <Field label={t("Process acceleration")}>
                  <Segmented value={s.acceleration} onChange={(v) => patch({ acceleration: v }, t("Acceleration set to {n}×", { n: v }))} options={Array.from(new Set([...SPEEDS, s.acceleration])).sort((a, b) => a - b).map((n) => ({ value: n, label: n + "×" }))} />
                </Field>
                <Field label={t("Sensor report interval")} hint={t("Real seconds between two reports of the same sensor")}>
                  <select value={s.reportInterval} onChange={(e) => patch({ report_interval: Number(e.target.value) }, t("Report interval updated"))}>
                    {Array.from(new Set([...INTERVALS, s.reportInterval])).sort((a, b) => a - b).map((n) => (
                      <option key={n} value={n}>
                        {n < 60 ? n + " s" : n / 60 + " min"}
                      </option>
                    ))}
                  </select>
                </Field>
                <div className="row gap-s">
                  <Button loading={busy === "sim"} variant={s.running ? "secondary" : "default"} onClick={() => patch({ running: !s.running }, s.running ? t("Simulation paused") : t("Simulation running"))}>
                    {s.running ? <Pause /> : <Play />} {s.running ? t("Pause simulation") : t("Resume simulation")}
                  </Button>
                </div>
              </div>
            </Card>
            <Card title={t("Dataset")} icon={Database}>
              <dl className="facts">
                <div>
                  <dt>{t("Seeded")}</dt>
                  <dd>{dateTime(s.seededAt)}</dd>
                </div>
                <div>
                  <dt>{t("Random seed")}</dt>
                  <dd className="mono">{s.seed}</dd>
                </div>
                {Object.entries(s.counts).map(([k, v]) => (
                  <div key={k}>
                    <dt>{t(k.charAt(0).toUpperCase() + k.slice(1))}</dt>
                    <dd>{num(v, 0)}</dd>
                  </div>
                ))}
                <div>
                  <dt>{t("MQTT broker")}</dt>
                  <dd>{s.broker ? <Badge tone="green" dot>{t("Connected")}</Badge> : <Badge tone="red" dot>{t("Disconnected")}</Badge>}</dd>
                </div>
              </dl>
              <div className="row gap-s wrap">
                <Field label={t("History to generate")}>
                  <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
                    {[0, 1, 7, 14, 30].map((d) => (
                      <option key={d} value={d}>
                        {t("{n} days", { n: d })}
                      </option>
                    ))}
                  </select>
                </Field>
                <Button variant="danger" onClick={() => setResetOpen(true)}>
                  <RotateCcw /> {t("Regenerate test data")}
                </Button>
              </div>
            </Card>
          </div>
          <ProfileEditor status={s} onChange={status.setData} />
          <Benchmark status={s} onChange={status.reload} />
          <SensorFaults />
        </>
      )}
      {resetOpen && (
        <Confirm
          title={t("Regenerate all test data?")}
          body={t("This replaces containers, vehicles, readings, routes, alerts and network history with a freshly seeded dataset. User accounts and the audit log are kept.")}
          confirmLabel={t("Regenerate")}
          danger
          requireText="RESET"
          onClose={() => setResetOpen(false)}
          onConfirm={async () => {
            const r = await api<{ seconds: number }>("admin/dataset/reset", { body: { confirm: "RESET", history_days: days } });
            toast(t("Dataset regenerated in {n} s", { n: r.seconds }));
            status.reload();
          }}
        />
      )}
    </>
  );
}

function ProfileEditor({ status, onChange }: { status: Status; onChange: (s: Status) => void }) {
  const t = useT();
  const names = Object.keys(status.profiles);
  const [name, setName] = useState(status.profile);
  const [form, setForm] = useState<Profile>(status.profiles[status.profile]!);
  const { run, busy } = useAction();
  const sig = JSON.stringify(status.profiles[name]);
  useEffect(() => setForm(JSON.parse(sig)), [name, sig]);
  const save = (activate: boolean) =>
    run(activate ? "activate" : "save", async () => onChange(await api<Status>("admin/network/profiles/" + encodeURIComponent(name), { method: "PUT", body: { settings: form, activate } })), activate ? t("{p} is now the live link profile", { p: name }) : t("Profile saved"));
  const fields: [keyof Profile, string, number, number, number][] = [
    ["latency", "Base latency (ms)", 0, 5000, 0.1],
    ["jitter", "Jitter ± (ms)", 0, 3000, 0.1],
    ["loss", "Packet loss (%)", 0, 100, 0.01],
    ["throughput", "Uplink throughput (Mbps)", 0.001, 10000, 0.001],
  ];
  const changed = JSON.stringify(form) !== sig;
  return (
    <Card title={t("Radio link profiles")} icon={RadioTower} subtitle={t("Live profile: {p}", { p: status.profile })}>
      <div className="profile-tabs">
        {names.map((n) => (
          <button key={n} className={n === name ? "on" : ""} onClick={() => setName(n)}>
            <strong>{n}</strong>
            <small>
              {num(status.profiles[n]!.latency, 1)} ms · {num(status.profiles[n]!.loss, 2)}%
            </small>
            {n === status.profile && <Badge tone="green">{t("Live")}</Badge>}
          </button>
        ))}
      </div>
      <div className="form-grid four">
        {fields.map(([k, label, min, max, step]) => (
          <Field key={k} label={t(label)}>
            <input type="number" required min={min} max={max} step={step} value={form[k]} onChange={(e) => setForm({ ...form, [k]: Number(e.target.value) })} />
          </Field>
        ))}
      </div>
      <div className="row gap-s wrap">
        <Button variant="outline" disabled={!changed} loading={busy === "save"} onClick={() => save(false)}>
          {t("Save parameters")}
        </Button>
        <Button disabled={name === status.profile && !changed} loading={busy === "activate"} onClick={() => save(true)}>
          <Zap /> {name === status.profile ? t("Apply to live link") : t("Switch live link to {p}", { p: name })}
        </Button>
        {status.defaults[name] && (
          <Button variant="ghost" loading={busy === "restore"} onClick={() => run("restore", async () => onChange(await api<Status>("admin/network/profiles/" + encodeURIComponent(name), { method: "PUT", body: { restore_default: true } })), t("Defaults restored"))}>
            <RotateCcw /> {t("Restore defaults")}
          </Button>
        )}
      </div>
    </Card>
  );
}

function Benchmark({ status, onChange }: { status: Status; onChange: () => void }) {
  const t = useT();
  const [cfg, setCfg] = useState({ count: 600, burst: 12, seed: 2026 });
  const [chosen, setChosen] = useState<Set<string>>(new Set(Object.keys(status.profiles)));
  const { run, busy } = useAction();
  const c = status.comparison;
  const names = c ? Object.keys(c.results) : [];
  const data = c
    ? c.results[names[0]!]!.series.map((x, i) => ({ index: x.index, ...Object.fromEntries(names.map((n) => [n, c.results[n]!.series[i]?.ms ?? null])) }))
    : [];
  return (
    <Card title={t("Profile benchmark")} icon={Zap} subtitle={t("Replays an identical seeded workload through each profile")}>
      <div className="form-grid four">
        <Field label={t("Messages")}>
          <input type="number" min={1} max={6000} value={cfg.count} onChange={(e) => setCfg({ ...cfg, count: Number(e.target.value) })} />
        </Field>
        <Field label={t("Reports per burst")}>
          <input type="number" min={1} max={600} value={cfg.burst} onChange={(e) => setCfg({ ...cfg, burst: Number(e.target.value) })} />
        </Field>
        <Field label={t("Random seed")}>
          <input type="number" min={0} max={99999999} value={cfg.seed} onChange={(e) => setCfg({ ...cfg, seed: Number(e.target.value) })} />
        </Field>
        <div className="field">
          <span className="field-label">{t("Profiles")}</span>
          <div className="row gap-s wrap">
            {Object.keys(status.profiles).map((n) => (
              <label key={n} className="check">
                <input type="checkbox" checked={chosen.has(n)} onChange={(e) => { const x = new Set(chosen); if (e.target.checked) x.add(n); else x.delete(n); setChosen(x); }} />
                {n}
              </label>
            ))}
          </div>
        </div>
      </div>
      <Button disabled={!chosen.size} loading={busy === "bench"} onClick={() => run("bench", async () => { await api("admin/network/benchmark", { body: { ...cfg, profiles: [...chosen] } }); onChange(); }, t("Benchmark complete"))}>
        <Play /> {t("Run benchmark")}
      </Button>
      {c && (
        <div className="stack">
          <div className="table-wrap">
            <table className="table compact">
              <thead>
                <tr>
                  <th>{t("Profile")}</th>
                  <th>{t("Delivered")}</th>
                  <th>{t("Success")}</th>
                  <th>{t("Mean latency")}</th>
                  <th>P95</th>
                  <th>{t("Late (>250 ms)")}</th>
                  <th>{t("Alert delay")}</th>
                  <th>{t("Missed alerts")}</th>
                </tr>
              </thead>
              <tbody>
                {names.map((n, i) => {
                  const r = c.results[n]!;
                  return (
                    <tr key={n}>
                      <td>
                        <span className="row gap-s">
                          <i className="swatch" style={{ background: PALETTE[i % PALETTE.length] }} />
                          <strong>{n}</strong>
                        </span>
                      </td>
                      <td>
                        {r.delivered} / {r.generated}
                      </td>
                      <td>{pct(r.success, 2)}</td>
                      <td>{ms(r.latency)}</td>
                      <td>{ms(r.p95)}</td>
                      <td>{r.stale}</td>
                      <td>{ms(r.alertDelay)}</td>
                      <td>{r.missedAlerts}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <LineSeries data={data} series={names.map((n, i) => ({ key: n, name: n, color: PALETTE[i % PALETTE.length]! }))} />
          <small className="muted-text">
            {t("First {n} messages · seed {s} · {b} per burst · run {time}", { n: data.length, s: c.seed, b: c.burst, time: dateTime(c.ts) })}
          </small>
        </div>
      )}
    </Card>
  );
}

function SensorFaults() {
  const t = useT();
  const bins = useLive((s) => s.data?.bins ?? []);
  const [id, setId] = useState("PR-001");
  const [value, setValue] = useState(90);
  const { run, busy } = useAction();
  const b = bins.find((x) => x.id === id);
  const act = (action: string) =>
    run(action, () => api("admin/sensors/" + id, { body: { action, ...(action === "override" ? { value } : {}) } }), t("Command sent to {id}", { id }));
  return (
    <Card title={t("Sensor fault injection")} icon={AlertTriangle} subtitle={t("Send test events through the 5G link and MQTT broker")}>
      <div className="grid-2 tight">
        <div className="stack">
          <Field label={t("Container")}>
            <select value={id} onChange={(e) => setId(e.target.value)}>
              {bins.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.id} · {x.address}
                </option>
              ))}
            </select>
          </Field>
          {b && (
            <div className="stack-s">
              <FillBar value={b.fill} />
              <span className="muted-text">
                {b.online ? t("Online") : t("Offline")} · {t("Battery")} {num(b.battery, 0)}% · {num(b.temp, 1)} °C
              </span>
            </div>
          )}
        </div>
        <div className="stack">
          <Field label={t("Fill override: {n}%", { n: value })}>
            <input type="range" min={0} max={100} value={value} onChange={(e) => setValue(Number(e.target.value))} />
          </Field>
          <div className="row gap-s wrap">
            <Button variant="outline" size="sm" disabled={!b?.online} loading={busy === "override"} onClick={() => act("override")}>
              {t("Send fill reading")}
            </Button>
            <Button variant="danger" size="sm" disabled={!b?.online} loading={busy === "emergency"} onClick={() => act("emergency")}>
              <AlertTriangle /> {t("Overflow (100%)")}
            </Button>
            <Button variant="outline" size="sm" disabled={!b?.online} loading={busy === "anomaly"} onClick={() => act("anomaly")}>
              {t("Invalid reading")}
            </Button>
            {b?.online ? (
              <Button variant="outline" size="sm" loading={busy === "disconnect"} onClick={() => act("disconnect")}>
                <Unplug /> {t("Disconnect sensor")}
              </Button>
            ) : (
              <Button size="sm" loading={busy === "restore"} onClick={() => act("restore")}>
                <PlugZap /> {t("Restore sensor")}
              </Button>
            )}
          </div>
        </div>
      </div>
      <Note>{t("Commands are recorded in the audit log.")}</Note>
    </Card>
  );
}

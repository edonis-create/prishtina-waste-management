import { useMemo, useState } from "react";
import { Bell, CheckCheck, Download, FileSpreadsheet, Gauge, RadioTower, Route as RouteIcon, Timer } from "lucide-react";
import { useT } from "../i18n";
import { api, exportUrl } from "../lib/api";
import { can, useAuth } from "../lib/auth";
import { PALETTE, dateTime, dayLabel, duration, fromInputDate, km, litres, ms, num, pct, time, toInputDate } from "../lib/format";
import { HBar, TimeChart } from "../components/charts";
import { Button, Card, ErrorNote, PageHeader, Segmented, Spinner, Stat, useFetch } from "../components/ui";

interface Report {
  period: { from: number; to: number; bucket: number };
  kpis: {
    collections: number;
    litres: number;
    routes: number;
    distance: number;
    skipped: number;
    avgFill: number | null;
    alerts: number;
    resolved: number;
    mtta: number | null;
    mttr: number | null;
    messages: number;
    delivered: number;
    dropped: number;
    success: number | null;
    latency: number | null;
    e2e: number | null;
    stale: number;
  };
  series: {
    ts: number;
    collections: number;
    litres: number;
    alerts: number;
    fill: number | null;
    areas: Record<string, number>;
    messages: number;
    delivered: number;
    dropped: number;
    latency: number | null;
    e2e: number | null;
  }[];
  areas: { area: string; collections: number; litres: number; avgFill?: number }[];
  vehicles: { vehicle: string; plate: string | null; routes: number; distance: number; litres: number }[];
  categories: { category: string; severity: string; count: number }[];
}

const DATASETS: [string, string, string][] = [
  ["collections", "Collection events", "Every pickup with container, vehicle, route and volume"],
  ["routes", "Routes", "Route plans, timings, distances and stop outcomes"],
  ["readings", "Sensor readings", "Fill, battery and temperature reports (large)"],
  ["alerts", "Alerts", "Alert lifecycle with acknowledgement and resolution"],
  ["network", "Network telemetry", "Per-message 5G link outcome and latency (large)"],
  ["containers", "Container register", "Current asset list with status"],
  ["vehicles", "Fleet register", "Vehicles, drivers and odometer"],
];

export default function Reports() {
  const t = useT();
  const role = useAuth((s) => s.user?.role);
  const [now] = useState(() => Math.floor(Date.now() / 1000));
  const [preset, setPreset] = useState<string>("7d");
  const [custom, setCustom] = useState({ from: toInputDate(now - 7 * 86400), to: toInputDate(now) });
  const [view, setView] = useState<"fill" | "areas">("fill");
  const range = useMemo(() => {
    const end = Math.floor(Date.now() / 1000);
    if (preset === "custom") return { from: fromInputDate(custom.from), to: Math.min(end, fromInputDate(custom.to, true)) };
    const days = preset === "24h" ? 1 : preset === "30d" ? 30 : 7;
    return { from: end - days * 86400, to: end };
  }, [preset, custom.from, custom.to]);
  const report = useFetch(
    (signal) => api<Report>("reports/overview", { query: range, signal }),
    [range.from, range.to],
  );
  const r = report.data;
  const label = (ts: number) => (r && r.period.bucket < 86400 ? dayLabel(ts).split(" ")[0] + " " + time(ts) : dayLabel(ts));
  const series = (r?.series ?? []).map((x) => ({
    label: label(x.ts),
    collections: x.collections,
    litres: x.litres,
    alerts: x.alerts,
    avgFill: x.fill == null ? null : Math.round(x.fill * 10) / 10,
    messages: x.messages,
    dropped: x.dropped,
    latency: x.latency == null ? null : Math.round(x.latency * 100) / 100,
    e2e: x.e2e == null ? null : Math.round(x.e2e * 100) / 100,
    ...Object.fromEntries(Object.entries(x.areas).map(([k, v]) => [k, v])),
  }));
  const areaNames = r?.areas.map((a) => a.area) ?? [];
  const k = r?.kpis;
  return (
    <>
      <PageHeader
        title={t("Reports")}
        subtitle={r ? t("{from} – {to}", { from: dateTime(r.period.from), to: dateTime(r.period.to) }) : t("Operational performance over time")}
        actions={
          <div className="row gap-s wrap">
            <Segmented
              value={preset}
              onChange={setPreset}
              options={[
                { value: "24h", label: t("24 hours") },
                { value: "7d", label: t("7 days") },
                { value: "30d", label: t("30 days") },
                { value: "custom", label: t("Custom") },
              ]}
            />
            {preset === "custom" && (
              <>
                <input type="date" value={custom.from} max={custom.to} onChange={(e) => setCustom({ ...custom, from: e.target.value })} aria-label={t("From")} />
                <input type="date" value={custom.to} min={custom.from} max={toInputDate(now)} onChange={(e) => setCustom({ ...custom, to: e.target.value })} aria-label={t("To")} />
              </>
            )}
          </div>
        }
      />
      <ErrorNote error={report.error} onRetry={report.reload} />
      {!r || !k ? (
        <Spinner />
      ) : (
        <>
          <div className="stats">
            <Stat label={t("Collections")} value={num(k.collections, 0)} icon={CheckCheck} tone="green" foot={litres(k.litres) + " " + t("collected")} />
            <Stat label={t("Routes completed")} value={num(k.routes, 0)} icon={RouteIcon} tone="blue" foot={km(k.distance, 0) + " · " + t("{n} stops skipped", { n: k.skipped })} />
            <Stat label={t("Average fill")} value={num(k.avgFill, 0)} unit="%" icon={Gauge} tone="amber" foot={t("Across all valid readings")} />
            <Stat label={t("Alerts raised")} value={num(k.alerts, 0)} icon={Bell} tone="red" foot={t("{n} resolved", { n: k.resolved })} />
            <Stat label={t("Response time")} value={duration(k.mtta)} icon={Timer} tone="violet" foot={t("Mean to acknowledge · {r} to resolve", { r: duration(k.mttr) })} />
            <Stat label={t("Network delivery")} value={pct(k.success, 2)} icon={RadioTower} tone="neutral" foot={t("{n} reports · {l} mean latency", { n: num(k.messages, 0), l: ms(k.latency) })} />
          </div>
          <div className="grid-2">
            <Card title={t("Collections and volume")}>
              <TimeChart
                data={series}
                series={[
                  { key: "collections", name: t("Collections"), color: "#0f8a7e", type: "bar" },
                  { key: "litres", name: t("Litres"), color: "#2f78c4", axis: "right" },
                ]}
                height={260}
              />
            </Card>
            <Card
              title={t("Fill levels")}
              actions={<Segmented value={view} onChange={setView} options={[{ value: "fill", label: t("Overall") }, { value: "areas", label: t("By neighborhood") }]} />}
            >
              <TimeChart
                data={series}
                series={
                  view === "fill"
                    ? [{ key: "avgFill", name: t("Average fill %"), color: "#e0a526", type: "area" }]
                    : areaNames.map((a, i) => ({ key: a, name: a, color: PALETTE[i % PALETTE.length]! }))
                }
                unit="%"
                domain={[0, 100]}
                height={260}
              />
            </Card>
            <Card title={t("Network delivery and latency")}>
              <TimeChart
                data={series}
                series={[
                  { key: "messages", name: t("Reports"), color: "#cfe3df", type: "bar", axis: "right" },
                  { key: "dropped", name: t("Dropped"), color: "#d9573f", type: "bar", axis: "right" },
                  { key: "e2e", name: t("End-to-end (ms)"), color: "#7b61c4" },
                ]}
                unit=" ms"
                height={260}
              />
            </Card>
            <Card title={t("Alerts by category")}>
              <HBar data={r.categories.map((c) => ({ name: t(c.category), count: c.count }))} dataKey="count" nameKey="name" color="#d9573f" height={260} />
            </Card>
          </div>
          <div className="grid-2">
            <Card title={t("By neighborhood")} pad={false}>
              <table className="table compact">
                <thead>
                  <tr>
                    <th>{t("Neighborhood")}</th>
                    <th>{t("Collections")}</th>
                    <th>{t("Volume")}</th>
                    <th>{t("Average fill")}</th>
                  </tr>
                </thead>
                <tbody>
                  {r.areas.map((a) => (
                    <tr key={a.area}>
                      <td>{a.area}</td>
                      <td>{a.collections}</td>
                      <td>{litres(a.litres)}</td>
                      <td>{pct(a.avgFill ?? null)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
            <Card title={t("By vehicle")} pad={false}>
              <table className="table compact">
                <thead>
                  <tr>
                    <th>{t("Vehicle")}</th>
                    <th>{t("Routes")}</th>
                    <th>{t("Distance")}</th>
                    <th>{t("Volume")}</th>
                  </tr>
                </thead>
                <tbody>
                  {r.vehicles.map((v) => (
                    <tr key={v.vehicle}>
                      <td>
                        {v.plate} <small className="muted-text">{v.vehicle}</small>
                      </td>
                      <td>{v.routes}</td>
                      <td>{km(v.distance)}</td>
                      <td>{litres(v.litres)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </div>
          <Card title={t("Data exports")} icon={FileSpreadsheet} subtitle={t("CSV files for the selected period, UTF-8, times in Europe/Belgrade")}>
            <div className="exports">
              {DATASETS.map(([key, name, desc]) => (
                <div key={key} className="export-row">
                  <div>
                    <strong>{t(name)}</strong>
                    <small>{t(desc)}</small>
                  </div>
                  <Button variant="outline" size="sm" asChild>
                    <a href={exportUrl(key, range.from, range.to)} download>
                      <Download /> CSV
                    </a>
                  </Button>
                </div>
              ))}
              {can.admin(role) && (
                <div className="export-row">
                  <div>
                    <strong>{t("Audit log")}</strong>
                    <small>{t("Sign-ins and every administrative or operational action")}</small>
                  </div>
                  <Button variant="outline" size="sm" asChild>
                    <a href={exportUrl("audit", range.from, range.to)} download>
                      <Download /> CSV
                    </a>
                  </Button>
                </div>
              )}
            </div>
          </Card>
        </>
      )}
    </>
  );
}

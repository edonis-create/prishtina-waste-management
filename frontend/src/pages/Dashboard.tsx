import { useMemo } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bell,
  CheckCheck,
  Gauge,
  RadioTower,
  Trash2,
  Truck,
} from "lucide-react";
import { useT } from "../i18n";
import { api } from "../lib/api";
import { can, useAuth } from "../lib/auth";
import { useLive } from "../lib/live";
import { PALETTE, ago, dayLabel, km, litres, longDate, ms, num, pct } from "../lib/format";
import { CityMap, liveRoutes } from "../components/CityMap";
import { Sparkline, TimeChart } from "../components/charts";
import {
  Badge,
  Button,
  Card,
  Empty,
  FillBar,
  Meter,
  PageHeader,
  SeverityBadge,
  Spinner,
  Stat,
  StatusBadge,
  useFetch,
} from "../components/ui";

interface Overview {
  series: { ts: number; collections: number; litres: number; fill: number | null; alerts: number }[];
  kpis: { collections: number; litres: number; distance: number; mttr: number | null };
}

export default function Dashboard() {
  const t = useT();
  const navigate = useNavigate();
  const user = useAuth((s) => s.user)!;
  const s = useLive((x) => x.data);
  const select = useLive((x) => x.select);
  const week = useFetch(
    (signal) => api<Overview>("reports/overview", { query: { from: Date.now() / 1000 - 7 * 86400 }, signal }),
    [],
  );
  const due = useMemo(
    () => (s ? s.bins.filter((b) => b.online && b.status === "active" && b.fill >= 80).sort((a, b) => b.fill - a.fill) : []),
    [s],
  );
  if (!s) return <Spinner label={t("Connecting to live operations…")} />;
  const active = s.bins.filter((b) => b.status === "active");
  const online = active.filter((b) => b.online).length;
  const avg = active.reduce((n, b) => n + b.fill, 0) / Math.max(1, active.length);
  const moving = s.vehicles.filter((v) => v.status === "collecting").length;
  const hour = new Date().getHours();
  const greeting = hour < 12 ? t("Good morning") : hour < 18 ? t("Good afternoon") : t("Good evening");
  const net = s.network;
  const trend = (week.data?.series ?? []).map((x) => ({
    label: dayLabel(x.ts),
    collections: x.collections,
    avgFill: x.fill == null ? null : Math.round(x.fill * 10) / 10,
  }));
  return (
    <>
      <PageHeader
        title={greeting + ", " + user.name.split(" ")[0]}
        subtitle={longDate(s.time) + " · " + t("Prishtina operations overview")}
        actions={
          can.operate(user.role) && (
            <Button onClick={() => navigate("/routes")}>
              {t("Plan collection routes")} <ArrowRight />
            </Button>
          )
        }
      />
      <div className="stats">
        <Stat label={t("Containers online")} value={online} unit={" / " + active.length} icon={Trash2} tone="green" foot={t("{n} offline", { n: active.length - online })} onClick={() => navigate("/containers")} />
        <Stat label={t("Need collection")} value={due.length} icon={AlertTriangle} tone={due.length > 10 ? "red" : "amber"} foot={t("Online containers at 80% or more")} onClick={() => navigate("/routes")} />
        <Stat label={t("Average fill")} value={num(avg, 0)} unit="%" icon={Gauge} tone="blue" foot={<Meter value={avg} max={100} />} />
        <Stat label={t("Vehicles on route")} value={moving} unit={" / " + s.vehicles.length} icon={Truck} tone="violet" foot={t("{n} available", { n: s.vehicles.filter((v) => v.status === "available").length })} onClick={() => navigate("/fleet")} />
        <Stat label={t("Open alerts")} value={s.alerts.open} icon={Bell} tone={s.alerts.critical ? "red" : "neutral"} foot={t("{n} critical", { n: s.alerts.critical })} onClick={() => navigate("/alerts")} />
        <Stat label={t("Collected today")} value={litres(s.today.litres)} icon={CheckCheck} tone="green" foot={t("{n} pickups", { n: s.today.collections })} />
      </div>
      <div className="grid-main">
        <Card title={t("Live city map")} icon={Activity} pad={false} actions={<Link className="link" to="/map">{t("Open map")}</Link>}>
          <CityMap bins={s.bins} vehicles={s.vehicles} routes={liveRoutes(s.vehicles)} depot={s.depot} onSelect={select} height={430} />
        </Card>
        <Card title={t("Collection priority")} subtitle={t("Highest fill levels first")} actions={<Badge tone="red">{due.length}</Badge>} pad={false}>
          {due.length ? (
            <ul className="queue">
              {due.slice(0, 8).map((b) => (
                <li key={b.id}>
                  <button onClick={() => select(b.id)}>
                    <span className="queue-id">
                      <strong>{b.id}</strong>
                      <small>{b.address}</small>
                    </span>
                    <FillBar value={b.fill} compact />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <Empty icon={CheckCheck} title={t("All clear")}>{t("No container currently needs collection.")}</Empty>
          )}
          {due.length > 8 && <div className="card-foot">{t("+{n} more", { n: due.length - 8 })}</div>}
        </Card>
      </div>
      <div className="grid-3">
        <Card title={t("Fleet status")} icon={Truck} actions={<Link className="link" to="/fleet">{t("Manage")}</Link>}>
          <ul className="fleet-mini">
            {s.vehicles.map((v, i) => {
              const done = v.route?.stops.filter((x) => x.status !== "pending").length ?? 0;
              return (
                <li key={v.id}>
                  <i style={{ background: PALETTE[i % PALETTE.length] }} />
                  <div className="grow">
                    <div className="row between">
                      <strong>{v.plate}</strong>
                      <StatusBadge value={v.status} />
                    </div>
                    <small>
                      {v.driver?.name ?? t("No driver")}
                      {v.route && " · " + t("{a}/{b} stops", { a: done, b: v.route.stops.length }) + " · " + km(v.remaining)}
                    </small>
                    <Meter value={v.load} max={v.capacity} />
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
        <Card title={t("Latest alerts")} icon={Bell} actions={<Link className="link" to="/alerts">{t("View all")}</Link>} pad={false}>
          {s.alerts.latest.length ? (
            <ul className="list padded">
              {s.alerts.latest.slice(0, 6).map((a) => (
                <li key={a.id} className="clickable" onClick={() => select(a.device)}>
                  <SeverityBadge value={a.severity} />
                  <span className="grow">
                    <strong>{t(a.category)}</strong>
                    <small>{a.device}</small>
                  </span>
                  <small>{ago(a.ts, s.time)}</small>
                </li>
              ))}
            </ul>
          ) : (
            <Empty icon={CheckCheck} title={t("No open alerts")} />
          )}
        </Card>
        <Card title={t("5G network health")} icon={RadioTower} subtitle={s.sim.profile + " · " + t("last 15 minutes")} actions={<Link className="link" to="/network">{t("Details")}</Link>}>
          <div className="kv-grid">
            <div>
              <small>{t("Delivery success")}</small>
              <strong>{pct(net.success, 2)}</strong>
            </div>
            <div>
              <small>{t("Mean end-to-end")}</small>
              <strong>{ms(net.e2e)}</strong>
            </div>
            <div>
              <small>{t("P95 latency")}</small>
              <strong>{ms(net.p95)}</strong>
            </div>
            <div>
              <small>{t("Messages / min")}</small>
              <strong>{num(net.rate, 1)}</strong>
            </div>
          </div>
          <Sparkline data={net.series} dataKey="e2e" color="#7b61c4" />
        </Card>
      </div>
      <Card title={t("Last 7 days")} subtitle={week.data ? t("{n} collections · {l} collected · {d} driven", { n: week.data.kpis.collections, l: litres(week.data.kpis.litres), d: km(week.data.kpis.distance, 0) }) : undefined} actions={<Link className="link" to="/reports">{t("Open reports")}</Link>}>
        {week.data ? (
          <TimeChart
            data={trend}
            series={[
              { key: "collections", name: t("Collections"), color: "#0f8a7e", type: "bar" },
              { key: "avgFill", name: t("Average fill %"), color: "#e0a526", axis: "right" },
            ]}
            rightUnit="%"
            height={230}
          />
        ) : (
          <Spinner />
        )}
      </Card>
    </>
  );
}

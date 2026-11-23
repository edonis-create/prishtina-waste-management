import { Link } from "react-router-dom";
import { Activity, AlertTriangle, Clock3, Gauge, RadioTower, Send, Settings2, Timer } from "lucide-react";
import { useT } from "../i18n";
import { can, useAuth } from "../lib/auth";
import { useLive } from "../lib/live";
import { ms, num, pct, time, timeS } from "../lib/format";
import { TimeChart } from "../components/charts";
import { Badge, Button, Card, Empty, PageHeader, Spinner, Stat, StatusBadge } from "../components/ui";

export default function Network() {
  const t = useT();
  const role = useAuth((s) => s.user?.role);
  const s = useLive((x) => x.data);
  if (!s) return <Spinner />;
  const n = s.network;
  const p = s.sim.profiles[s.sim.profile];
  const series = n.series.map((x) => ({
    label: time(x.ts),
    e2e: x.e2e == null ? null : Math.round(x.e2e * 100) / 100,
    sent: x.sent,
    lost: x.lost,
  }));
  return (
    <>
      <PageHeader
        title={t("5G network")}
        subtitle={t("Sensor uplink over the {p} profile · MQTT QoS 1 · rolling 15-minute window", { p: s.sim.profile })}
        actions={
          can.admin(role) && (
            <Button variant="outline" asChild>
              <Link to="/admin/simulation">
                <Settings2 /> {t("Configure link")}
              </Link>
            </Button>
          )
        }
      />
      <div className="stats">
        <Stat label={t("Messages / min")} value={num(n.rate, 1)} icon={Send} tone="blue" foot={t("{n} sent in window", { n: n.generated })} />
        <Stat label={t("Delivery success")} value={pct(n.success, 2)} icon={Activity} tone={n.success != null && n.success < 98 ? "amber" : "green"} foot={t("{n} dropped", { n: n.dropped })} />
        <Stat label={t("Radio latency (model)")} value={ms(n.latency)} icon={RadioTower} tone="violet" foot={t("Uplink delay incl. serialization")} />
        <Stat label={t("Mean end-to-end")} value={ms(n.e2e)} icon={Timer} tone="blue" foot={t("Sensor → broker → database")} />
        <Stat label={t("P95 end-to-end")} value={ms(n.p95)} icon={Gauge} tone="neutral" foot={t("Backend processing {v}", { v: ms(n.processing) })} />
        <Stat label={t("Late reports")} value={n.stale} icon={AlertTriangle} tone={n.stale ? "amber" : "green"} foot={t("Older than 250 ms on arrival")} />
      </div>
      <div className="grid-2-1">
        <Card title={t("End-to-end latency per minute")} icon={Clock3}>
          {series.length ? (
            <TimeChart
              data={series}
              series={[
                { key: "sent", name: t("Messages"), color: "#cfe3df", type: "bar", axis: "right" },
                { key: "lost", name: t("Dropped"), color: "#d9573f", type: "bar", axis: "right" },
                { key: "e2e", name: t("End-to-end (ms)"), color: "#7b61c4" },
              ]}
              unit=" ms"
              height={260}
            />
          ) : (
            <Empty title={t("Waiting for sensor traffic")} />
          )}
        </Card>
        <Card title={t("Active link profile")} icon={RadioTower} actions={<Badge tone="teal">{s.sim.profile}</Badge>}>
          {p && (
            <dl className="facts single">
              <div>
                <dt>{t("Base latency")}</dt>
                <dd>{num(p.latency, 2)} ms</dd>
              </div>
              <div>
                <dt>{t("Jitter")}</dt>
                <dd>± {num(p.jitter, 2)} ms</dd>
              </div>
              <div>
                <dt>{t("Packet loss")}</dt>
                <dd>{num(p.loss, 3)}%</dd>
              </div>
              <div>
                <dt>{t("Uplink throughput")}</dt>
                <dd>{num(p.throughput, 3)} Mbps</dd>
              </div>
              <div>
                <dt>{t("MQTT broker")}</dt>
                <dd>{s.broker ? <Badge tone="green" dot>{t("Connected")}</Badge> : <Badge tone="red" dot>{t("Reconnecting")}</Badge>}</dd>
              </div>
              <div>
                <dt>{t("Report interval")}</dt>
                <dd>{t("every {n} s per sensor", { n: num(s.sim.reportInterval, 0) })}</dd>
              </div>
            </dl>
          )}
          <p className="muted-text small">
            {t("Each report passes a link emulator (latency, jitter, loss and a shared uplink queue) before it is published to the MQTT broker. The radio layer is modelled, not a 3GPP stack.")}
          </p>
        </Card>
      </div>
      <Card title={t("Recent telemetry")} pad={false}>
        {s.events.length ? (
          <div className="table-wrap">
            <table className="table compact">
              <thead>
                <tr>
                  <th>{t("Message")}</th>
                  <th>{t("Time")}</th>
                  <th>{t("Container")}</th>
                  <th>{t("Profile")}</th>
                  <th>{t("Outcome")}</th>
                  <th>{t("Radio latency")}</th>
                  <th>{t("End-to-end")}</th>
                </tr>
              </thead>
              <tbody>
                {s.events.map((e) => (
                  <tr key={e.seq}>
                    <td className="mono">#{e.seq}</td>
                    <td>{timeS(e.generated)}</td>
                    <td className="mono">{e.device}</td>
                    <td>{e.profile}</td>
                    <td>
                      <StatusBadge value={e.status === "delivered" ? (e.stale ? "skipped" : "completed") : "open"} label={e.status === "delivered" ? (e.stale ? t("Late") : t("Delivered")) : t("Dropped")} />
                    </td>
                    <td>{e.status === "delivered" ? ms(e.delay) : "—"}</td>
                    <td>{ms(e.e2e)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title={t("No telemetry in the last 15 minutes")} />
        )}
      </Card>
    </>
  );
}

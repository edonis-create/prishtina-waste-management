import { useState } from "react";
import { BatteryFull, Pencil, Wrench } from "lucide-react";
import { useT } from "../i18n";
import { api } from "../lib/api";
import { can, useAuth } from "../lib/auth";
import { useLive } from "../lib/live";
import { BAND_COLOR, BAND_LABEL, ago, band, date, dateTime, litres, num, time } from "../lib/format";
import type { ContainerRow } from "../lib/types";
import { TimeChart } from "./charts";
import { ContainerForm, wasteLabel } from "./ContainerForm";
import {
  Badge,
  Button,
  Drawer,
  ErrorNote,
  FillBar,
  SeverityBadge,
  Spinner,
  StatusBadge,
  Segmented,
  useAction,
  useFetch,
} from "./ui";

interface Detail extends ContainerRow {
  fill_rate: number;
  week: { collections: number; litres: number };
  alerts: { id: number; category: string; severity: string; status: string; ts: number; source: string }[];
  collections: { id: number; ts: number; vehicle: string; litres: number }[];
}

export function ContainerDrawer() {
  const id = useLive((s) => s.selected);
  const select = useLive((s) => s.select);
  if (!id) return null;
  return <Inner id={id} onClose={() => select(null)} />;
}

function Inner({ id, onClose }: { id: string; onClose: () => void }) {
  const t = useT();
  const role = useAuth((s) => s.user?.role);
  const liveBin = useLive((s) => s.data?.bins.find((b) => b.id === id));
  const [hours, setHours] = useState(48);
  const [editing, setEditing] = useState(false);
  const { run, busy } = useAction();
  const detail = useFetch((signal) => api<Detail>("containers/" + id, { signal }), [id]);
  const history = useFetch(
    (signal) =>
      api<{ ts: number; fill: number; battery: number; valid: boolean }[]>(
        "containers/" + id + "/history",
        { query: { hours }, signal },
      ),
    [id, hours, Math.floor((liveBin?.last ?? 0) / 300)],
  );
  const d = detail.data;
  const b = d ? { ...d, ...(liveBin ?? {}) } : null;
  const admin = can.admin(role);
  const setStatus = (status: string) =>
    run("status", () => api("containers/" + id, { method: "PATCH", body: { status } }).then(detail.reload), t("Container updated"));
  const chart = (history.data ?? [])
    .filter((h) => h.valid)
    .map((h) => ({ label: hours > 48 ? dateTime(h.ts) : time(h.ts), level: Math.round(h.fill * 10) / 10 }));
  return (
    <Drawer
      title={
        <span className="row gap-s">
          {id}
          {b && <StatusBadge value={b.status} />}
        </span>
      }
      subtitle={b ? b.address + " · " + b.area : undefined}
      onClose={onClose}
      actions={
        admin && b && b.status !== "retired" ? (
          <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
            <Pencil /> {t("Edit")}
          </Button>
        ) : undefined
      }
    >
      <ErrorNote error={detail.error} onRetry={detail.reload} />
      {!b ? (
        <Spinner />
      ) : (
        <div className="stack">
          <div className="readout">
            <div>
              <small>{t("Current fill level")}</small>
              <strong>{num(b.fill, 0)}%</strong>
            </div>
            <span className="readout-band" style={{ color: BAND_COLOR[band(b)] }}>
              ● {t(BAND_LABEL[band(b)])}
            </span>
          </div>
          <FillBar value={b.fill} />
          <dl className="facts">
            <div>
              <dt>{t("Capacity")}</dt>
              <dd>{b.capacity} L</dd>
            </div>
            <div>
              <dt>{t("Waste stream")}</dt>
              <dd>{t(wasteLabel(b.waste_type))}</dd>
            </div>
            <div>
              <dt>{t("Battery")}</dt>
              <dd className={b.battery < 20 ? "text-red" : undefined}>{num(b.battery, 0)}%</dd>
            </div>
            <div>
              <dt>{t("Temperature")}</dt>
              <dd>{num(b.temp, 1)} °C</dd>
            </div>
            <div>
              <dt>{t("Connectivity")}</dt>
              <dd>{b.online ? <Badge tone="green" dot>{t("Online")}</Badge> : <Badge tone="gray" dot>{t("Offline")}</Badge>}</dd>
            </div>
            <div>
              <dt>{t("Last report")}</dt>
              <dd title={dateTime(b.last)}>{ago(b.last)}</dd>
            </div>
            <div>
              <dt>{t("Last collection")}</dt>
              <dd>{b.collected ? dateTime(b.collected) : t("None recorded")}</dd>
            </div>
            <div>
              <dt>{t("Installed")}</dt>
              <dd>{date(d!.installed_at)}</dd>
            </div>
            <div>
              <dt>{t("Collections (7 days)")}</dt>
              <dd>
                {d!.week.collections} · {litres(d!.week.litres)}
              </dd>
            </div>
            <div>
              <dt>{t("Coordinates")}</dt>
              <dd className="mono">
                {b.lat.toFixed(5)}, {b.lon.toFixed(5)}
              </dd>
            </div>
          </dl>
          <section>
            <div className="section-head">
              <h3>{t("Fill level history")}</h3>
              <Segmented
                value={hours}
                onChange={setHours}
                options={[
                  { value: 24, label: "24h" },
                  { value: 48, label: "48h" },
                  { value: 168, label: "7d" },
                ]}
              />
            </div>
            {history.loading && !history.data ? (
              <Spinner />
            ) : (
              <TimeChart
                data={chart}
                series={[{ key: "level", name: t("Fill level"), color: "#0f8a7e", type: "area" }]}
                unit="%"
                domain={[0, 100]}
                height={180}
                legend={false}
              />
            )}
          </section>
          <section>
            <h3>{t("Recent alerts")}</h3>
            {d!.alerts.length ? (
              <ul className="list">
                {d!.alerts.map((a) => (
                  <li key={a.id}>
                    <SeverityBadge value={a.severity} />
                    <span className="grow">{t(a.category)}</span>
                    <StatusBadge value={a.status} />
                    <small>{dateTime(a.ts)}</small>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted-text">{t("No alerts for this container.")}</p>
            )}
          </section>
          <section>
            <h3>{t("Recent collections")}</h3>
            {d!.collections.length ? (
              <ul className="list">
                {d!.collections.map((c) => (
                  <li key={c.id}>
                    <span className="mono">{c.vehicle}</span>
                    <span className="grow">{litres(c.litres)}</span>
                    <small>{dateTime(c.ts)}</small>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted-text">{t("No collections recorded.")}</p>
            )}
          </section>
          {admin && b.status !== "retired" && (
            <section className="row wrap gap-s">
              <Button variant="outline" size="sm" loading={busy === "battery"} onClick={() => run("battery", () => api("containers/" + id + "/replace-battery", { method: "POST" }).then(detail.reload), t("Battery replaced"))}>
                <BatteryFull /> {t("Replace battery")}
              </Button>
              <Button variant="outline" size="sm" loading={busy === "status"} onClick={() => setStatus(b.status === "maintenance" ? "active" : "maintenance")}>
                <Wrench /> {b.status === "maintenance" ? t("Return to service") : t("Set to maintenance")}
              </Button>
            </section>
          )}
        </div>
      )}
      {editing && d && <ContainerForm container={{ ...d, ...(liveBin ?? {}) }} onClose={() => setEditing(false)} onSaved={() => detail.reload()} />}
    </Drawer>
  );
}

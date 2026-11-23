import { useEffect, useState } from "react";
import { BellOff, Check, CheckCheck, Download } from "lucide-react";
import { useT } from "../i18n";
import { api, exportUrl } from "../lib/api";
import { can, useAuth } from "../lib/auth";
import { useLive } from "../lib/live";
import { ago, dateTime, duration } from "../lib/format";
import type { AlertRow, Page } from "../lib/types";
import {
  Badge,
  Button,
  Card,
  Empty,
  ErrorNote,
  Field,
  Modal,
  PageHeader,
  Pagination,
  Segmented,
  SeverityBadge,
  Spinner,
  StatusBadge,
  toast,
  useAction,
  useFetch,
} from "../components/ui";

const CATEGORIES = [
  "Overflow",
  "Nearly full",
  "Sensor offline",
  "Low battery",
  "Abnormal reading",
  "Delayed telemetry",
  "Damaged container",
  "Blocked access",
  "Illegal dumping",
  "Other issue",
];

interface Result extends Page<AlertRow> {
  summary: Record<string, number>;
}

export default function Alerts() {
  const t = useT();
  const role = useAuth((s) => s.user?.role);
  const select = useLive((s) => s.select);
  const openCount = useLive((s) => s.data?.alerts.open ?? 0);
  const [status, setStatus] = useState("unresolved");
  const [severity, setSeverity] = useState("");
  const [category, setCategory] = useState("");
  const [source, setSource] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [acting, setActing] = useState<{ alert: AlertRow; kind: "acknowledge" | "resolve" } | null>(null);
  const { run, busy } = useAction();
  const list = useFetch(
    (signal) => api<Result>("alerts", { query: { status, severity, category, source, q, page, size: 25 }, signal }),
    [status, severity, category, source, q, page, openCount],
  );
  useEffect(() => setPicked(new Set()), [status, severity, category, source, q, page]);
  const operate = can.operate(role);
  const items = list.data?.items ?? [];
  const openItems = items.filter((a) => a.status === "open");
  const sum = list.data?.summary ?? {};
  return (
    <>
      <PageHeader
        title={t("Alert center")}
        subtitle={t("{open} open · {ack} acknowledged · {res} resolved", { open: sum.open ?? 0, ack: sum.acknowledged ?? 0, res: sum.resolved ?? 0 })}
        actions={
          <Button variant="outline" asChild>
            <a href={exportUrl("alerts")} download>
              <Download /> {t("Export CSV")}
            </a>
          </Button>
        }
      />
      <Card pad={false}>
        <div className="toolbar">
          <Segmented
            value={status}
            onChange={(v) => { setStatus(v); setPage(1); }}
            options={[
              { value: "unresolved", label: t("Unresolved") },
              { value: "open", label: t("Open") },
              { value: "acknowledged", label: t("Acknowledged") },
              { value: "resolved", label: t("Resolved") },
            ]}
          />
          <select value={severity} onChange={(e) => { setSeverity(e.target.value); setPage(1); }} aria-label={t("Severity")}>
            <option value="">{t("All severities")}</option>
            <option value="critical">{t("Critical")}</option>
            <option value="warning">{t("Warning")}</option>
            <option value="notice">{t("Notice")}</option>
          </select>
          <select value={category} onChange={(e) => { setCategory(e.target.value); setPage(1); }} aria-label={t("Category")}>
            <option value="">{t("All categories")}</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {t(c)}
              </option>
            ))}
          </select>
          <select value={source} onChange={(e) => { setSource(e.target.value); setPage(1); }} aria-label={t("Source")}>
            <option value="">{t("All sources")}</option>
            <option value="system">{t("Sensor / system")}</option>
            <option value="field">{t("Field report")}</option>
          </select>
          <input className="search-input" placeholder={t("Search container or address")} value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
          {operate && picked.size > 0 && (
            <Button
              size="sm"
              loading={busy === "bulk"}
              onClick={() =>
                run("bulk", async () => {
                  const r = await api<{ acknowledged: number }>("alerts/acknowledge", { body: { ids: [...picked] } });
                  toast(t("{n} alerts acknowledged", { n: r.acknowledged }));
                  setPicked(new Set());
                  list.reload();
                })
              }
            >
              <CheckCheck /> {t("Acknowledge {n}", { n: picked.size })}
            </Button>
          )}
        </div>
        <ErrorNote error={list.error} onRetry={list.reload} />
        {list.loading && !list.data ? (
          <Spinner />
        ) : items.length ? (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  {operate && (
                    <th className="check-col">
                      <input
                        type="checkbox"
                        aria-label={t("Select all open alerts")}
                        checked={openItems.length > 0 && openItems.every((a) => picked.has(a.id))}
                        onChange={(e) => setPicked(e.target.checked ? new Set(openItems.map((a) => a.id)) : new Set())}
                      />
                    </th>
                  )}
                  <th>{t("Severity")}</th>
                  <th>{t("Alert")}</th>
                  <th>{t("Container")}</th>
                  <th>{t("Raised")}</th>
                  <th>{t("Status")}</th>
                  <th>{t("Handled by")}</th>
                  {operate && <th />}
                </tr>
              </thead>
              <tbody>
                {items.map((a) => (
                  <tr key={a.id}>
                    {operate && (
                      <td className="check-col">
                        {a.status === "open" && (
                          <input
                            type="checkbox"
                            checked={picked.has(a.id)}
                            onChange={(e) => {
                              const next = new Set(picked);
                              if (e.target.checked) next.add(a.id);
                              else next.delete(a.id);
                              setPicked(next);
                            }}
                            aria-label={t("Select alert")}
                          />
                        )}
                      </td>
                    )}
                    <td>
                      <SeverityBadge value={a.severity} />
                    </td>
                    <td>
                      <strong>{t(a.category)}</strong>
                      {a.source === "field" && <Badge tone="violet" className="ml-s">{t("Field report")}</Badge>}
                      {a.note && <small className="block muted-text">“{a.note}”</small>}
                      {a.createdBy && <small className="block muted-text">{t("Reported by {name}", { name: a.createdBy })}</small>}
                    </td>
                    <td>
                      <button className="link mono" onClick={() => select(a.device)}>
                        {a.device}
                      </button>
                      <small className="block muted-text">{a.address}</small>
                    </td>
                    <td title={dateTime(a.ts)}>
                      {ago(a.ts)}
                      <small className="block muted-text">{dateTime(a.ts)}</small>
                    </td>
                    <td>
                      <StatusBadge value={a.status} />
                      {a.resolvedAt && <small className="block muted-text">{t("after {d}", { d: duration(a.resolvedAt - a.ts) })}</small>}
                    </td>
                    <td>
                      {a.resolvedBy ?? a.ackBy ?? (a.status === "resolved" ? t("Automatic") : "—")}
                    </td>
                    {operate && (
                      <td className="row-actions">
                        {a.status === "open" && (
                          <Button size="sm" variant="outline" onClick={() => setActing({ alert: a, kind: "acknowledge" })}>
                            <Check /> {t("Acknowledge")}
                          </Button>
                        )}
                        {a.status !== "resolved" && (
                          <Button size="sm" variant="ghost" onClick={() => setActing({ alert: a, kind: "resolve" })}>
                            {t("Resolve")}
                          </Button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty icon={BellOff} title={t("No alerts match these filters")} />
        )}
        {list.data && <Pagination page={page} size={25} total={list.data.total} onPage={setPage} />}
      </Card>
      {acting && <AlertAction {...acting} onClose={() => setActing(null)} onDone={list.reload} />}
    </>
  );
}

function AlertAction({
  alert,
  kind,
  onClose,
  onDone,
}: {
  alert: AlertRow;
  kind: "acknowledge" | "resolve";
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useT();
  const [note, setNote] = useState(alert.note ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  return (
    <Modal
      title={kind === "acknowledge" ? t("Acknowledge alert") : t("Resolve alert")}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t("Cancel")}
          </Button>
          <Button
            loading={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await api("alerts/" + alert.id + "/" + kind, { body: { note: note || null } });
                toast(kind === "acknowledge" ? t("Alert acknowledged") : t("Alert resolved"));
                onDone();
                onClose();
              } catch (e) {
                setError(e);
              } finally {
                setBusy(false);
              }
            }}
          >
            {kind === "acknowledge" ? t("Acknowledge") : t("Resolve")}
          </Button>
        </>
      }
    >
      <div className="stack">
        <div className="row gap-s">
          <SeverityBadge value={alert.severity} />
          <strong>{t(alert.category)}</strong> · <span className="mono">{alert.device}</span>
        </div>
        {kind === "resolve" && alert.source === "system" && alert.active && (
          <p className="muted-text">{t("If the underlying condition persists, the sensor will raise a new alert.")}</p>
        )}
        <Field label={t("Note (optional)")}>
          <textarea rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("e.g. Crew dispatched, ETA 30 minutes")} />
        </Field>
        <ErrorNote error={error} />
      </div>
    </Modal>
  );
}

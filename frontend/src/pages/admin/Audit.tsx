import { Fragment, useState } from "react";
import { ChevronDown, ChevronRight, ClipboardList, Download } from "lucide-react";
import { useT } from "../../i18n";
import { api, exportUrl } from "../../lib/api";
import { dateTime } from "../../lib/format";
import { Button, Card, Empty, ErrorNote, PageHeader, Pagination, Segmented, Spinner, useFetch } from "../../components/ui";
import type { Tone } from "../../components/ui";
import { Badge } from "../../components/ui";

interface Entry {
  id: number;
  ts: number;
  actor: string;
  action: string;
  target: string | null;
  details: Record<string, unknown> | null;
  ip: string | null;
}

const tone = (action: string): Tone =>
  action.includes("failed") || action.includes("locked")
    ? "red"
    : action.startsWith("auth.")
      ? "gray"
      : action.startsWith("user.") || action.startsWith("dataset.")
        ? "violet"
        : action.startsWith("simulation.") || action.startsWith("network.") || action.startsWith("sensor.")
          ? "amber"
          : action.startsWith("export.")
            ? "blue"
            : "teal";

export default function Audit() {
  const t = useT();
  const [days, setDays] = useState(7);
  const [action, setAction] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<Set<number>>(new Set());
  const from = Math.floor(Date.now() / 1000 - days * 86400);
  const list = useFetch(
    (signal) =>
      api<{ items: Entry[]; total: number; actions: string[] }>("audit", { query: { from, action, q, page, size: 50 }, signal }),
    [days, action, q, page],
  );
  const groups = Array.from(new Set((list.data?.actions ?? []).map((a) => a.split(".")[0] + ".")));
  return (
    <>
      <PageHeader
        title={t("Audit log")}
        subtitle={t("Every sign-in and change, with the account and address that made it")}
        actions={
          <Button variant="outline" asChild>
            <a href={exportUrl("audit", from)} download>
              <Download /> {t("Export CSV")}
            </a>
          </Button>
        }
      />
      <Card pad={false}>
        <div className="toolbar">
          <Segmented value={days} onChange={(d) => { setDays(d); setPage(1); }} options={[{ value: 1, label: "24h" }, { value: 7, label: "7d" }, { value: 30, label: "30d" }, { value: 120, label: "120d" }]} />
          <select value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }} aria-label={t("Action")}>
            <option value="">{t("All actions")}</option>
            {groups.map((g) => (
              <optgroup key={g} label={g.slice(0, -1)}>
                <option value={g}>{g}*</option>
                {(list.data?.actions ?? []).filter((a) => a.startsWith(g)).map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <input className="search-input" placeholder={t("Search user, action or target")} value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
          <span className="toolbar-count">{list.data ? t("{n} entries", { n: list.data.total }) : ""}</span>
        </div>
        <ErrorNote error={list.error} onRetry={list.reload} />
        {!list.data ? (
          <Spinner />
        ) : list.data.items.length ? (
          <div className="table-wrap">
            <table className="table compact">
              <thead>
                <tr>
                  <th />
                  <th>{t("Time")}</th>
                  <th>{t("User")}</th>
                  <th>{t("Action")}</th>
                  <th>{t("Target")}</th>
                  <th>{t("IP address")}</th>
                </tr>
              </thead>
              <tbody>
                {list.data.items.map((e) => (
                  <Fragment key={e.id}>
                    <tr className={e.details ? "clickable" : undefined} onClick={() => e.details && setOpen((o) => { const n = new Set(o); if (n.has(e.id)) n.delete(e.id); else n.add(e.id); return n; })}>
                      <td className="check-col">{e.details ? open.has(e.id) ? <ChevronDown size={14} /> : <ChevronRight size={14} /> : null}</td>
                      <td>{dateTime(e.ts)}</td>
                      <td>{e.actor}</td>
                      <td>
                        <Badge tone={tone(e.action)}>{e.action}</Badge>
                      </td>
                      <td className="mono">{e.target ?? "—"}</td>
                      <td className="mono">{e.ip ?? "—"}</td>
                    </tr>
                    {open.has(e.id) && e.details && (
                      <tr className="detail-row">
                        <td />
                        <td colSpan={5}>
                          <pre>{JSON.stringify(e.details, null, 2)}</pre>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty icon={ClipboardList} title={t("No audit entries for these filters")} />
        )}
        {list.data && <Pagination page={page} size={50} total={list.data.total} onPage={setPage} />}
      </Card>
    </>
  );
}

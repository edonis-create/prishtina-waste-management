import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Download, Plus, Trash2 } from "lucide-react";
import { useT } from "../i18n";
import { api, exportUrl } from "../lib/api";
import { can, useAuth } from "../lib/auth";
import { useLive } from "../lib/live";
import { BAND_COLOR, BAND_LABEL, ago, band, num } from "../lib/format";
import type { ContainerRow } from "../lib/types";
import { ContainerForm, WASTE_TYPES, wasteLabel } from "../components/ContainerForm";
import {
  Badge,
  Button,
  Card,
  Empty,
  ErrorNote,
  FillBar,
  PageHeader,
  Pagination,
  Spinner,
  StatusBadge,
  useFetch,
} from "../components/ui";

type Key = "id" | "area" | "fill" | "battery" | "last" | "openAlerts";

export default function Containers() {
  const t = useT();
  const role = useAuth((s) => s.user?.role);
  const live = useLive((s) => s.data);
  const select = useLive((s) => s.select);
  const [q, setQ] = useState("");
  const [area, setArea] = useState("");
  const [status, setStatus] = useState("");
  const [condition, setCondition] = useState("");
  const [waste, setWaste] = useState("");
  const [sort, setSort] = useState<{ key: Key; dir: 1 | -1 }>({ key: "fill", dir: -1 });
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const list = useFetch(
    (signal) => api<ContainerRow[]>("containers", { query: { status: status === "retired" ? "retired" : "all" }, signal }),
    [status === "retired"],
  );
  const liveMap = useMemo(() => new Map((live?.bins ?? []).map((b) => [b.id, b])), [live]);
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    const merged = (list.data ?? []).map((r) => ({ ...r, ...(liveMap.get(r.id) ?? {}) }));
    return merged
      .filter(
        (r) =>
          (!s || r.id.toLowerCase().includes(s) || r.address.toLowerCase().includes(s)) &&
          (!area || r.area === area) &&
          (status ? r.status === status : r.status !== "retired") &&
          (!condition || band(r) === condition) &&
          (!waste || r.waste_type === waste),
      )
      .sort((a, b) => {
        const x = a[sort.key] ?? 0;
        const y = b[sort.key] ?? 0;
        return (x > y ? 1 : x < y ? -1 : 0) * sort.dir;
      });
  }, [list.data, liveMap, q, area, status, condition, waste, sort]);
  const size = 25;
  const shown = rows.slice((page - 1) * size, page * size);
  const head = (key: Key, label: string) => (
    <th>
      <button className="th-sort" onClick={() => setSort((s) => ({ key, dir: s.key === key ? (-s.dir as 1 | -1) : -1 }))}>
        {label}
        {sort.key === key && (sort.dir > 0 ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
      </button>
    </th>
  );
  return (
    <>
      <PageHeader
        title={t("Containers")}
        subtitle={t("Smart bins with fill-level, battery and temperature sensors")}
        actions={
          <>
            <Button variant="outline" asChild>
              <a href={exportUrl("containers")} download>
                <Download /> {t("Export CSV")}
              </a>
            </Button>
            {can.admin(role) && (
              <Button onClick={() => setCreating(true)}>
                <Plus /> {t("Add container")}
              </Button>
            )}
          </>
        }
      />
      <Card pad={false}>
        <div className="toolbar">
          <input className="search-input" placeholder={t("Search by ID or address")} value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
          <select value={area} onChange={(e) => { setArea(e.target.value); setPage(1); }} aria-label={t("Neighborhood")}>
            <option value="">{t("All neighborhoods")}</option>
            {(live?.areas ?? []).map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
          <select value={condition} onChange={(e) => { setCondition(e.target.value); setPage(1); }} aria-label={t("Condition")}>
            <option value="">{t("Any condition")}</option>
            {(["due", "approaching", "ok", "offline", "maintenance"] as const).map((k) => (
              <option key={k} value={k}>
                {t(BAND_LABEL[k])}
              </option>
            ))}
          </select>
          <select value={waste} onChange={(e) => { setWaste(e.target.value); setPage(1); }} aria-label={t("Waste stream")}>
            <option value="">{t("All waste streams")}</option>
            {WASTE_TYPES.map((w) => (
              <option key={w} value={w}>
                {t(wasteLabel(w))}
              </option>
            ))}
          </select>
          <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label={t("Status")}>
            <option value="">{t("In service")}</option>
            <option value="active">{t("Active")}</option>
            <option value="maintenance">{t("Maintenance")}</option>
            <option value="retired">{t("Retired")}</option>
          </select>
          <span className="toolbar-count">{t("{n} containers", { n: rows.length })}</span>
        </div>
        <ErrorNote error={list.error} onRetry={list.reload} />
        {list.loading && !list.data ? (
          <Spinner />
        ) : rows.length ? (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  {head("id", t("Container"))}
                  {head("area", t("Neighborhood"))}
                  <th>{t("Waste stream")}</th>
                  {head("fill", t("Fill level"))}
                  {head("battery", t("Battery"))}
                  <th>{t("Condition")}</th>
                  {head("last", t("Last report"))}
                  {head("openAlerts", t("Alerts"))}
                </tr>
              </thead>
              <tbody>
                {shown.map((b) => (
                  <tr key={b.id} className="clickable" onClick={() => select(b.id)}>
                    <td>
                      <strong className="mono">{b.id}</strong>
                      <small className="block">{b.address}</small>
                    </td>
                    <td>{b.area}</td>
                    <td>{t(wasteLabel(b.waste_type))}</td>
                    <td style={{ minWidth: 140 }}>
                      <FillBar value={b.fill} compact />
                    </td>
                    <td className={b.battery < 20 ? "text-red" : undefined}>{num(b.battery, 0)}%</td>
                    <td>
                      {b.status === "retired" ? (
                        <StatusBadge value="retired" />
                      ) : (
                        <span className="row gap-xs">
                          <i className="dot" style={{ background: BAND_COLOR[band(b)] }} />
                          {t(BAND_LABEL[band(b)])}
                        </span>
                      )}
                    </td>
                    <td title={new Date(b.last * 1000).toLocaleString()}>{ago(b.last)}</td>
                    <td>{b.openAlerts ? <Badge tone="red">{b.openAlerts}</Badge> : <span className="muted-text">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty icon={Trash2} title={t("No containers match these filters")} />
        )}
        <Pagination page={page} size={size} total={rows.length} onPage={setPage} />
      </Card>
      {creating && <ContainerForm onClose={() => setCreating(false)} onSaved={(c) => { list.reload(); select(c.id); }} />}
    </>
  );
}

import { useMemo, useState } from "react";
import { CheckCircle2, Download, History, Route as RouteIcon, Sparkles, Trash, Truck } from "lucide-react";
import { useT } from "../i18n";
import { api, exportUrl } from "../lib/api";
import { can, useAuth } from "../lib/auth";
import { useLive } from "../lib/live";
import { PALETTE, dateTime, duration, km, litres, num } from "../lib/format";
import type { Page, RouteRow } from "../lib/types";
import { CityMap } from "../components/CityMap";
import type { MapRoute } from "../components/CityMap";
import {
  Badge,
  Button,
  Card,
  Empty,
  ErrorNote,
  Field,
  Modal,
  Note,
  PageHeader,
  Pagination,
  Segmented,
  Spinner,
  StatusBadge,
  useAction,
  useFetch,
} from "../components/ui";

export default function RoutePlanning() {
  const t = useT();
  const [tab, setTab] = useState<"plan" | "history">("plan");
  return (
    <>
      <PageHeader
        title={t("Route planning")}
        subtitle={t("Capacity-constrained vehicle routing on the Prishtina street network")}
        actions={
          <Segmented
            value={tab}
            onChange={setTab}
            options={[
              { value: "plan", label: <><Sparkles size={14} /> {t("Planner")}</> },
              { value: "history", label: <><History size={14} /> {t("History")}</> },
            ]}
          />
        }
      />
      {tab === "plan" ? <Planner /> : <RouteHistory />}
    </>
  );
}

function Planner() {
  const t = useT();
  const role = useAuth((s) => s.user?.role);
  const s = useLive((x) => x.data);
  const select = useLive((x) => x.select);
  const [threshold, setThreshold] = useState(80);
  const [approx, setApprox] = useState(false);
  const [chosen, setChosen] = useState<Set<string> | null>(null);
  const { run, busy } = useAction();
  const operate = can.operate(role);
  const available = (s?.vehicles ?? []).filter((v) => v.status === "available" && v.service_status === "active");
  const picked = chosen ?? new Set(available.map((v) => v.id));
  const eligible = (s?.bins ?? []).filter((b) => b.status === "active" && b.online && b.fill >= threshold).length;
  const plan = s?.plan ?? null;
  const index = useMemo(() => new Map((s?.vehicles ?? []).map((v, i) => [v.id, i])), [s?.vehicles]);
  if (!s) return <Spinner />;
  const routes: MapRoute[] = (plan?.routes ?? []).map((r) => ({
    key: "plan" + r.vehicle + plan!.time,
    legs: r.legs,
    color: PALETTE[(index.get(r.vehicle) ?? 0) % PALETTE.length]!,
  }));
  const pending = plan?.routes.filter((r) => !r.assigned) ?? [];
  const planned = new Set(plan?.routes.flatMap((r) => r.stops) ?? []);
  return (
    <div className="planner">
      <div className="stack">
        <Card title={t("Plan parameters")} icon={RouteIcon}>
          <div className="stack">
            <Field label={t("Minimum fill level: {n}%", { n: threshold })} hint={t("{n} online containers qualify", { n: eligible })}>
              <input type="range" min={30} max={100} step={5} value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} disabled={!operate} />
            </Field>
            <Field label={t("Distance model")}>
              <select value={String(approx)} onChange={(e) => setApprox(e.target.value === "true")} disabled={!operate}>
                <option value="false">{t("Street network (OpenStreetMap)")}</option>
                <option value="true">{t("Approximate (direct distance × 1.25)")}</option>
              </select>
            </Field>
            <div className="field">
              <span className="field-label">{t("Vehicles")}</span>
              {s.vehicles.map((v) => {
                const ok = v.status === "available" && v.service_status === "active";
                return (
                  <label key={v.id} className={"check" + (ok ? "" : " disabled")}>
                    <input
                      type="checkbox"
                      disabled={!ok || !operate}
                      checked={ok && picked.has(v.id)}
                      onChange={(e) => {
                        const next = new Set(picked);
                        if (e.target.checked) next.add(v.id);
                        else next.delete(v.id);
                        setChosen(next);
                      }}
                    />
                    <span className="grow">
                      {v.plate} <small>· {litres(v.capacity - v.load)}</small>
                    </span>
                    {!ok && <StatusBadge value={v.service_status !== "active" ? v.service_status : v.status} />}
                  </label>
                );
              })}
            </div>
            {operate ? (
              <Button
                loading={busy === "plan"}
                disabled={!picked.size || !eligible}
                onClick={() =>
                  run("plan", () => api("dispatch/plan", { body: { threshold, approximate: approx, vehicles: [...picked] } }), t("Route plan generated"))
                }
              >
                <Sparkles /> {t("Generate optimized plan")}
              </Button>
            ) : (
              <Note>{t("Viewers can review plans but not create them.")}</Note>
            )}
          </div>
        </Card>
        {plan && (
          <Card
            title={t("Proposed routes")}
            subtitle={t("Created {time} by {name}", { time: dateTime(plan.time), name: plan.createdBy ?? t("system") })}
            actions={
              operate && (
                <Button variant="ghost" size="sm" onClick={() => run("discard", () => api("dispatch/plan", { method: "DELETE" }))}>
                  <Trash /> {t("Discard")}
                </Button>
              )
            }
          >
            <div className="kv-grid">
              <div>
                <small>{t("Optimized distance")}</small>
                <strong>{km(plan.optimized)}</strong>
              </div>
              <div>
                <small>{t("Nearest-neighbor baseline")}</small>
                <strong>{km(plan.baseline)}</strong>
              </div>
              <div>
                <small>{t("Distance saved")}</small>
                <strong className="text-green">{num(plan.improvement, 1)}%</strong>
              </div>
              <div>
                <small>{t("Estimated work time")}</small>
                <strong>{duration(plan.minutes * 60)}</strong>
              </div>
            </div>
            {plan.skipped.length > 0 && (
              <Note tone="warning">{t("{n} eligible containers did not fit the available capacity and were deferred.", { n: plan.skipped.length })}</Note>
            )}
            <ul className="plan-routes">
              {plan.routes.map((r) => {
                const v = s.vehicles.find((x) => x.id === r.vehicle);
                return (
                  <li key={r.vehicle}>
                    <div className="row between">
                      <span className="row gap-s">
                        <i className="swatch" style={{ background: PALETTE[(index.get(r.vehicle) ?? 0) % PALETTE.length] }} />
                        <strong>{v?.plate ?? r.vehicle}</strong>
                        <small className="muted-text">{v?.driver?.name ?? t("No driver")}</small>
                      </span>
                      {r.assigned ? (
                        <Badge tone="green"><CheckCircle2 size={12} /> {t("Assigned")}</Badge>
                      ) : (
                        operate && (
                          <Button size="sm" variant="outline" loading={busy === r.vehicle} onClick={() => run(r.vehicle, () => api("dispatch/assign", { body: { vehicles: [r.vehicle] } }), t("Route assigned to {plate}", { plate: v?.plate ?? r.vehicle }))}>
                            {t("Assign")}
                          </Button>
                        )
                      )}
                    </div>
                    <small className="muted-text">
                      {t("{n} stops", { n: r.stops.length })} · {km(r.distance)} · {litres(r.demands.reduce((a, b) => a + b, 0))}
                    </small>
                    <div className="chips">
                      {r.stops.map((id) => (
                        <button key={id} className="chip" onClick={() => select(id)}>
                          {id}
                        </button>
                      ))}
                    </div>
                  </li>
                );
              })}
            </ul>
            {operate && pending.length > 1 && (
              <Button className="w-full" loading={busy === "all"} onClick={() => run("all", () => api("dispatch/assign", { body: { vehicles: pending.map((r) => r.vehicle) } }), t("All routes assigned"))}>
                {t("Assign all {n} routes", { n: pending.length })}
              </Button>
            )}
            <small className="muted-text">{plan.model}</small>
          </Card>
        )}
      </div>
      <Card title={plan ? t("Route preview") : t("Eligible containers")} pad={false} className="planner-map">
        <CityMap
          bins={s.bins.filter((b) => (plan ? planned.has(b.id) : b.status === "active" && b.fill >= threshold))}
          vehicles={s.vehicles}
          routes={routes}
          depot={s.depot}
          onSelect={select}
          height="calc(100vh - 230px)"
          wheel
          fitKey={plan ? String(plan.time) : String(threshold)}
        />
      </Card>
    </div>
  );
}

function RouteHistory() {
  const t = useT();
  const s = useLive((x) => x.data);
  const [status, setStatus] = useState("");
  const [vehicle, setVehicle] = useState("");
  const [days, setDays] = useState(7);
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<number | null>(null);
  const from = Math.floor(Date.now() / 1000 - days * 86400);
  const list = useFetch(
    (signal) => api<Page<RouteRow>>("routes", { query: { status, vehicle, from, page, size: 20 }, signal }),
    [status, vehicle, days, page],
  );
  return (
    <Card pad={false}>
      <div className="toolbar">
        <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label={t("Status")}>
          <option value="">{t("All statuses")}</option>
          <option value="active">{t("Active")}</option>
          <option value="completed">{t("Completed")}</option>
          <option value="cancelled">{t("Cancelled")}</option>
        </select>
        <select value={vehicle} onChange={(e) => { setVehicle(e.target.value); setPage(1); }} aria-label={t("Vehicle")}>
          <option value="">{t("All vehicles")}</option>
          {(s?.vehicles ?? []).map((v) => (
            <option key={v.id} value={v.id}>
              {v.plate}
            </option>
          ))}
        </select>
        <Segmented value={days} onChange={(d) => { setDays(d); setPage(1); }} options={[{ value: 1, label: "24h" }, { value: 7, label: "7d" }, { value: 30, label: "30d" }]} />
        <span className="toolbar-count">{list.data ? t("{n} routes", { n: list.data.total }) : ""}</span>
        <Button variant="outline" size="sm" asChild>
          <a href={exportUrl("routes", from)} download>
            <Download /> CSV
          </a>
        </Button>
      </div>
      <ErrorNote error={list.error} onRetry={list.reload} />
      {list.loading && !list.data ? (
        <Spinner />
      ) : list.data?.items.length ? (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t("Route")}</th>
                <th>{t("Vehicle")}</th>
                <th>{t("Status")}</th>
                <th>{t("Started")}</th>
                <th>{t("Duration")}</th>
                <th>{t("Stops")}</th>
                <th>{t("Distance")}</th>
                <th>{t("Collected")}</th>
                <th>{t("Planned by")}</th>
              </tr>
            </thead>
            <tbody>
              {list.data.items.map((r) => (
                <tr key={r.id} className="clickable" onClick={() => setOpen(r.id)}>
                  <td className="mono">#{r.id}</td>
                  <td>{r.plate ?? r.vehicle}</td>
                  <td>
                    <StatusBadge value={r.status} />
                  </td>
                  <td>{dateTime(r.startedAt ?? r.createdAt)}</td>
                  <td>{r.startedAt && r.completedAt ? duration(r.completedAt - r.startedAt) : "—"}</td>
                  <td>
                    {r.collected}/{r.stops}
                    {r.skipped > 0 && <Badge tone="amber" className="ml-s">{t("{n} skipped", { n: r.skipped })}</Badge>}
                  </td>
                  <td>{km(r.travelled || r.distance)}</td>
                  <td>{litres(r.litres)}</td>
                  <td>{r.createdBy ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty icon={Truck} title={t("No routes in this period")} />
      )}
      {list.data && <Pagination page={page} size={20} total={list.data.total} onPage={setPage} />}
      {open && <RouteDetail id={open} onClose={() => setOpen(null)} />}
    </Card>
  );
}

function RouteDetail({ id, onClose }: { id: number; onClose: () => void }) {
  const t = useT();
  const s = useLive((x) => x.data);
  const select = useLive((x) => x.select);
  const r = useFetch((signal) => api<RouteRow>("routes/" + id, { signal }), [id]);
  const d = r.data;
  return (
    <Modal title={t("Route #{id}", { id })} onClose={onClose} width={860}>
      <ErrorNote error={r.error} />
      {!d ? (
        <Spinner />
      ) : (
        <div className="stack">
          <div className="kv-grid">
            <div>
              <small>{t("Vehicle")}</small>
              <strong>{d.plate}</strong>
            </div>
            <div>
              <small>{t("Status")}</small>
              <StatusBadge value={d.status} />
            </div>
            <div>
              <small>{t("Distance")}</small>
              <strong>{km(d.travelled || d.distance)}</strong>
            </div>
            <div>
              <small>{t("Collected")}</small>
              <strong>{litres(d.litres)}</strong>
            </div>
          </div>
          {d.legs && d.legs.length > 0 && s && (
            <CityMap
              bins={s.bins.filter((b) => d.stopList?.some((x) => x.device === b.id))}
              routes={[{ key: "detail" + d.id, legs: d.legs, color: PALETTE[0]! }]}
              depot={s.depot}
              height={260}
              legend={false}
            />
          )}
          <div className="table-wrap">
            <table className="table compact">
              <thead>
                <tr>
                  <th>#</th>
                  <th>{t("Container")}</th>
                  <th>{t("Address")}</th>
                  <th>{t("Status")}</th>
                  <th>{t("Planned")}</th>
                  <th>{t("Collected")}</th>
                  <th>{t("Time")}</th>
                  <th>{t("Note")}</th>
                </tr>
              </thead>
              <tbody>
                {d.stopList?.map((x) => (
                  <tr key={x.id}>
                    <td>{x.position + 1}</td>
                    <td>
                      <button className="link mono" onClick={() => { onClose(); select(x.device); }}>
                        {x.device}
                      </button>
                    </td>
                    <td>{x.address}</td>
                    <td>
                      <StatusBadge value={x.status} />
                    </td>
                    <td>{litres(x.demand)}</td>
                    <td>{x.litres == null ? "—" : litres(x.litres)}</td>
                    <td>{dateTime(x.completedAt)}</td>
                    <td>{x.note ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <small className="muted-text">
            {d.model} · {t("Planned by")} {d.createdBy ?? "—"} · {dateTime(d.createdAt)}
          </small>
        </div>
      )}
    </Modal>
  );
}


import { useState } from "react";
import { Link } from "react-router-dom";
import { Pause, Pencil, Play, Plus, Square, Truck, UserRound } from "lucide-react";
import { useT } from "../i18n";
import { api } from "../lib/api";
import { can, useAuth } from "../lib/auth";
import { useLive } from "../lib/live";
import { PALETTE, km, litres, num } from "../lib/format";
import type { LiveVehicle, UserRow, VehicleRow } from "../lib/types";
import { CityMap, liveRoutes } from "../components/CityMap";
import {
  Badge,
  Button,
  Card,
  Confirm,
  ErrorNote,
  Field,
  Meter,
  Modal,
  PageHeader,
  Spinner,
  StatusBadge,
  toast,
  useAction,
  useFetch,
} from "../components/ui";

export default function Fleet() {
  const t = useT();
  const role = useAuth((s) => s.user?.role);
  const s = useLive((x) => x.data);
  const select = useLive((x) => x.select);
  const vehicles = useFetch((signal) => api<VehicleRow[]>("vehicles", { signal }), []);
  const [editing, setEditing] = useState<VehicleRow | "new" | null>(null);
  const [cancelling, setCancelling] = useState<LiveVehicle | null>(null);
  const { run, busy } = useAction();
  if (!s) return <Spinner />;
  const meta = new Map((vehicles.data ?? []).map((v) => [v.id, v]));
  const command = (id: string, action: string) =>
    run(id + action, () => api("vehicles/" + id + "/command", { body: { action } }));
  return (
    <>
      <PageHeader
        title={t("Fleet")}
        subtitle={t("{n} collection vehicles operating from the central depot", { n: s.vehicles.length })}
        actions={
          can.admin(role) && (
            <Button onClick={() => setEditing("new")}>
              <Plus /> {t("Add vehicle")}
            </Button>
          )
        }
      />
      <ErrorNote error={vehicles.error} onRetry={vehicles.reload} />
      <div className="fleet-grid">
        {s.vehicles.map((v, i) => {
          const m = meta.get(v.id);
          const stops = v.route?.stops ?? [];
          const done = stops.filter((x) => x.status !== "pending").length;
          return (
            <Card
              key={v.id}
              className="vehicle-card"
              title={
                <span className="row gap-s">
                  <i className="swatch" style={{ background: PALETTE[i % PALETTE.length] }} />
                  {v.plate}
                </span>
              }
              subtitle={v.id + " · " + v.model}
              actions={
                <>
                  {v.service_status !== "active" ? <StatusBadge value={v.service_status} /> : <StatusBadge value={v.status} />}
                  {can.admin(role) && m && (
                    <Button variant="ghost" size="icon" onClick={() => setEditing(m)} aria-label={t("Edit vehicle")}>
                      <Pencil />
                    </Button>
                  )}
                </>
              }
            >
              <div className="stack-s">
                <div className="row gap-s muted-text">
                  <UserRound size={15} /> {v.driver?.name ?? t("No driver assigned")}
                </div>
                <div className="metric">
                  <span>{t("Load")}</span>
                  <strong>
                    {litres(v.load)} / {litres(v.capacity)}
                  </strong>
                </div>
                <Meter value={v.load} max={v.capacity} />
                {v.route ? (
                  <>
                    <div className="metric">
                      <span>{t("Route progress")}</span>
                      <strong>{t("{a}/{b} stops", { a: done, b: stops.length })}</strong>
                    </div>
                    <div className="stop-dots">
                      {stops.map((x) => (
                        <i key={x.id} className={"sd-" + x.status} title={x.device + " · " + t(x.status)} onClick={() => select(x.device)} />
                      ))}
                    </div>
                    <div className="metric">
                      <span>{t("Remaining distance")}</span>
                      <strong>{km(v.remaining)}</strong>
                    </div>
                  </>
                ) : (
                  <p className="muted-text">{t("No active route.")} {can.operate(role) && <Link to="/routes">{t("Plan one")}</Link>}</p>
                )}
                <div className="metric">
                  <span>{t("This week")}</span>
                  <strong>
                    {m ? t("{n} routes · {d}", { n: m.week.routes, d: km(m.week.distance, 0) }) : "—"}
                  </strong>
                </div>
                {can.operate(role) && v.route && (
                  <div className="row gap-s wrap">
                    {v.status === "assigned" && (
                      <Button size="sm" loading={busy === v.id + "start"} onClick={() => command(v.id, "start")}>
                        <Play /> {t("Start route")}
                      </Button>
                    )}
                    {v.status === "collecting" && (
                      <Button size="sm" variant="secondary" loading={busy === v.id + "pause"} onClick={() => command(v.id, "pause")}>
                        <Pause /> {t("Pause")}
                      </Button>
                    )}
                    {v.status === "paused" && (
                      <Button size="sm" loading={busy === v.id + "resume"} onClick={() => command(v.id, "resume")}>
                        <Play /> {t("Resume")}
                      </Button>
                    )}
                    <Button size="sm" variant="outline" onClick={() => setCancelling(v)}>
                      <Square /> {t("Cancel route")}
                    </Button>
                  </div>
                )}
              </div>
            </Card>
          );
        })}
      </div>
      <Card title={t("Fleet positions")} icon={Truck} pad={false}>
        <CityMap bins={s.bins} vehicles={s.vehicles} routes={liveRoutes(s.vehicles)} depot={s.depot} onSelect={select} height={460} />
      </Card>
      {editing && (
        <VehicleForm
          vehicle={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={vehicles.reload}
        />
      )}
      {cancelling && (
        <Confirm
          title={t("Cancel route for {plate}?", { plate: cancelling.plate })}
          body={t("Pending stops are released and the vehicle returns to the depot. Collected stops stay recorded.")}
          confirmLabel={t("Cancel route")}
          danger
          onClose={() => setCancelling(null)}
          onConfirm={async () => {
            await api("vehicles/" + cancelling.id + "/command", { body: { action: "cancel" } });
            toast(t("Route cancelled"));
          }}
        />
      )}
    </>
  );
}

function VehicleForm({
  vehicle,
  onClose,
  onSaved,
}: {
  vehicle: VehicleRow | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useT();
  const users = useFetch((signal) => api<UserRow[]>("users", { signal }), []);
  const [form, setForm] = useState({
    plate: vehicle?.plate ?? "",
    model: vehicle?.model ?? "",
    capacity: vehicle?.capacity ?? 7500,
    driver_id: vehicle?.driver?.id ?? 0,
    service_status: vehicle?.service_status ?? "active",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const drivers = (users.data ?? []).filter((u) => u.role === "driver" && u.active);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body = { ...form, driver_id: form.driver_id || null };
      if (vehicle) await api("vehicles/" + vehicle.id, { method: "PATCH", body });
      else await api("vehicles", { body: { ...body, service_status: form.service_status === "retired" ? "active" : form.service_status } });
      toast(vehicle ? t("Vehicle updated") : t("Vehicle added"));
      onSaved();
      onClose();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={vehicle ? t("Edit vehicle {id}", { id: vehicle.id }) : t("Add vehicle")}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t("Cancel")}
          </Button>
          <Button type="submit" form="vehicle-form" loading={busy}>
            {t("Save")}
          </Button>
        </>
      }
    >
      <form id="vehicle-form" className="form-grid" onSubmit={submit}>
        <Field label={t("Licence plate")}>
          <input required minLength={3} maxLength={16} value={form.plate} onChange={(e) => setForm({ ...form, plate: e.target.value })} placeholder="01-123-AB" />
        </Field>
        <Field label={t("Model")}>
          <input maxLength={80} value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} />
        </Field>
        <Field label={t("Body capacity (litres)")}>
          <input required type="number" min={500} max={40000} step={100} value={form.capacity} onChange={(e) => setForm({ ...form, capacity: Number(e.target.value) })} />
        </Field>
        <Field label={t("Service status")}>
          <select value={form.service_status} onChange={(e) => setForm({ ...form, service_status: e.target.value as VehicleRow["service_status"] })}>
            <option value="active">{t("Active")}</option>
            <option value="maintenance">{t("Maintenance")}</option>
            {vehicle && <option value="retired">{t("Retired")}</option>}
          </select>
        </Field>
        <Field label={t("Assigned driver")} className="span-2" hint={!drivers.length && !users.loading ? t("Create a user with the driver role first.") : undefined}>
          <select value={form.driver_id} onChange={(e) => setForm({ ...form, driver_id: Number(e.target.value) })}>
            <option value={0}>{t("No driver")}</option>
            {drivers.map((d) => (
              <option key={d.id} value={d.id} disabled={!!d.vehicle && d.vehicle !== vehicle?.id}>
                {d.name}
                {d.vehicle && d.vehicle !== vehicle?.id ? " · " + d.vehicle : ""}
              </option>
            ))}
          </select>
        </Field>
        {vehicle && (
          <div className="span-2 row gap-s muted-text">
            <Badge tone="gray">{t("Odometer")}</Badge> {km(vehicle.travelled, 0)} · {num(vehicle.completed, 0)} {t("stops serviced")}
          </div>
        )}
        <div className="span-2">
          <ErrorNote error={error} />
        </div>
      </form>
    </Modal>
  );
}

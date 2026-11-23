import { useState } from "react";
import { useT } from "../i18n";
import { api } from "../lib/api";
import { useLive } from "../lib/live";
import type { ContainerRow } from "../lib/types";
import { Button, ErrorNote, Field, Modal, toast } from "./ui";

export const WASTE_TYPES = ["mixed", "recycling", "organic", "glass"];
export const CAPACITIES = [120, 240, 660, 770, 1100, 2500, 3000, 5000];
export const wasteLabel = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);

export function ContainerForm({
  container,
  onClose,
  onSaved,
}: {
  container?: ContainerRow | null;
  onClose: () => void;
  onSaved: (c: ContainerRow) => void;
}) {
  const t = useT();
  const live = useLive((s) => s.data);
  const areas = live?.areas ?? [];
  const [form, setForm] = useState({
    address: container?.address ?? "",
    area: container?.area ?? areas[0] ?? "Qendra",
    lat: String(container?.lat ?? 42.6586),
    lon: String(container?.lon ?? 21.1612),
    capacity: container?.capacity ?? 1100,
    waste_type: container?.waste_type ?? "mixed",
    status: container?.status ?? "active",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const set = (k: keyof typeof form, v: string | number) => setForm((f) => ({ ...f, [k]: v }));
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body = { ...form, lat: Number(form.lat), lon: Number(form.lon) };
      const saved = container
        ? await api<ContainerRow>("containers/" + container.id, { method: "PATCH", body })
        : await api<ContainerRow>("containers", { body: { ...body, status: form.status === "retired" ? "active" : form.status } });
      toast(container ? t("Container updated") : t("Container {id} created", { id: saved.id }));
      onSaved(saved);
      onClose();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={container ? t("Edit container {id}", { id: container.id }) : t("Add container")}
      onClose={onClose}
      width={560}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t("Cancel")}
          </Button>
          <Button type="submit" form="container-form" loading={busy}>
            {t("Save")}
          </Button>
        </>
      }
    >
      <form id="container-form" className="form-grid" onSubmit={submit}>
        <Field label={t("Address or location")} className="span-2">
          <input required minLength={2} maxLength={160} value={form.address} onChange={(e) => set("address", e.target.value)} />
        </Field>
        <Field label={t("Neighborhood")}>
          <select value={form.area} onChange={(e) => set("area", e.target.value)}>
            {areas.map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
        </Field>
        <Field label={t("Waste stream")}>
          <select value={form.waste_type} onChange={(e) => set("waste_type", e.target.value)}>
            {WASTE_TYPES.map((w) => (
              <option key={w} value={w}>
                {t(wasteLabel(w))}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("Latitude")} hint="42.622 – 42.692">
          <input required type="number" step="0.000001" min={42.622} max={42.692} value={form.lat} onChange={(e) => set("lat", e.target.value)} />
        </Field>
        <Field label={t("Longitude")} hint="21.105 – 21.223">
          <input required type="number" step="0.000001" min={21.105} max={21.223} value={form.lon} onChange={(e) => set("lon", e.target.value)} />
        </Field>
        <Field label={t("Capacity")}>
          <select value={form.capacity} onChange={(e) => set("capacity", Number(e.target.value))}>
            {CAPACITIES.map((c) => (
              <option key={c} value={c}>
                {c} L
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("Status")}>
          <select value={form.status} onChange={(e) => set("status", e.target.value)}>
            <option value="active">{t("Active")}</option>
            <option value="maintenance">{t("Maintenance")}</option>
            {container && <option value="retired">{t("Retired")}</option>}
          </select>
        </Field>
        <div className="span-2">
          <ErrorNote error={error} />
        </div>
      </form>
    </Modal>
  );
}

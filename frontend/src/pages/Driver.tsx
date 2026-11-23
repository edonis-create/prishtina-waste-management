import { useEffect, useState } from "react";
import { CircleAlert, Flag, MapPin, Navigation, Pause, Play, SkipForward, Truck } from "lucide-react";
import { useT } from "../i18n";
import { api } from "../lib/api";
import { useLive } from "../lib/live";
import { PALETTE, km, litres, num, time } from "../lib/format";
import { CityMap } from "../components/CityMap";
import { wasteLabel } from "../components/ContainerForm";
import {
  Badge,
  Button,
  Card,
  Empty,
  ErrorNote,
  Field,
  FillBar,
  Meter,
  Modal,
  PageHeader,
  Spinner,
  StatusBadge,
  toast,
  useAction,
  useFetch,
} from "../components/ui";

interface Stop {
  id: number;
  position: number;
  device: string;
  address: string;
  area: string;
  lat: number;
  lon: number;
  fill: number;
  waste_type: string;
  demand: number;
  status: "pending" | "collected" | "skipped" | "cancelled";
  litres: number | null;
  completedAt: number | null;
  note: string | null;
}

interface Assignment {
  vehicle: {
    id: string;
    plate: string;
    model: string;
    status: string;
    service_status: string;
    load: number;
    capacity: number;
    lat: number;
    lon: number;
  };
  today: { stops: number; litres: number };
  route: {
    id: number;
    leg: number;
    distance: number;
    remaining: number;
    litres: number;
    startedAt: number | null;
    eta: number;
    legs: [number, number][][];
    stops: Stop[];
    next: number | null;
  } | null;
  categories: string[];
}

const SKIP_REASONS = ["Access blocked", "Container not found", "Container already empty", "Unsafe to collect"];

export default function Driver() {
  const t = useT();
  const live = useLive((s) => s.data);
  const [skip, setSkip] = useState<Stop | null>(null);
  const [issue, setIssue] = useState<string | null>(null);
  const { run, busy } = useAction();
  const a = useFetch((signal) => api<Assignment>("driver/assignment", { signal }), []);
  // Progress changes as the simulated vehicle drives; refresh every few seconds.
  useEffect(() => {
    const h = setInterval(a.reload, 4000);
    return () => clearInterval(h);
  }, [a.reload]);
  if (a.error && !a.data)
    return (
      <>
        <PageHeader title={t("My route")} />
        <ErrorNote error={a.error} onRetry={a.reload} />
      </>
    );
  if (!a.data) return <Spinner />;
  const { vehicle: v, route: r } = a.data;
  const liveVehicle = live?.vehicles.find((x) => x.id === v.id);
  const next = r?.stops.find((s) => s.id === r.next) ?? null;
  const done = r ? r.stops.filter((s) => s.status !== "pending").length : 0;
  const act = (action: string) =>
    run(action, async () => a.setData(await api<Assignment>("driver/route", { body: { action } })));
  return (
    <div className="driver">
      <PageHeader
        title={t("My route")}
        subtitle={
          <>
            <Truck size={14} /> {v.plate} · {v.model}
          </>
        }
        actions={<StatusBadge value={v.service_status !== "active" ? v.service_status : v.status} />}
      />
      <div className="driver-top">
        <Card>
          <div className="metric">
            <span>{t("Load")}</span>
            <strong>
              {litres(v.load)} / {litres(v.capacity)}
            </strong>
          </div>
          <Meter value={v.load} max={v.capacity} />
          <div className="metric">
            <span>{t("Today")}</span>
            <strong>{t("{n} stops · {l}", { n: a.data.today.stops, l: litres(a.data.today.litres) })}</strong>
          </div>
        </Card>
        {r && (
          <Card>
            <div className="metric">
              <span>{t("Progress")}</span>
              <strong>{t("{a}/{b} stops", { a: done, b: r.stops.length })}</strong>
            </div>
            <Meter value={done} max={r.stops.length} color="#0f8a7e" />
            <div className="metric">
              <span>{t("Remaining")}</span>
              <strong>
                {km(r.remaining)} · {t("ETA {t}", { t: time(r.eta) })}
              </strong>
            </div>
          </Card>
        )}
      </div>
      {!r ? (
        <Card>
          <Empty icon={Navigation} title={t("No route assigned")}>
            {t("Your dispatcher has not assigned a collection route yet. This page updates automatically.")}
          </Empty>
          <div className="row center">
            <Button variant="outline" onClick={() => setIssue("")}>
              <Flag /> {t("Report an issue")}
            </Button>
          </div>
        </Card>
      ) : (
        <>
          <div className="driver-actions">
            {v.status === "assigned" && (
              <Button size="lg" loading={busy === "start"} onClick={() => act("start")}>
                <Play /> {t("Start route")}
              </Button>
            )}
            {v.status === "collecting" && (
              <Button size="lg" variant="secondary" loading={busy === "pause"} onClick={() => act("pause")}>
                <Pause /> {t("Pause route")}
              </Button>
            )}
            {v.status === "paused" && (
              <Button size="lg" loading={busy === "resume"} onClick={() => act("resume")}>
                <Play /> {t("Resume route")}
              </Button>
            )}
            <Button size="lg" variant="outline" onClick={() => setIssue(next?.device ?? "")}>
              <Flag /> {t("Report an issue")}
            </Button>
          </div>
          {next ? (
            <Card className="next-stop" title={t("Next stop · {n} of {total}", { n: next.position + 1, total: r.stops.length })} icon={MapPin}>
              <div className="next-body">
                <div>
                  <strong className="next-address">{next.address}</strong>
                  <span className="muted-text">
                    {next.device} · {next.area} · {t(wasteLabel(next.waste_type))}
                  </span>
                </div>
                <FillBar value={next.fill} />
                <div className="row gap-s wrap">
                  <Badge tone="blue">{t("Expected {l}", { l: litres(next.demand) })}</Badge>
                  <Button variant="outline" size="sm" onClick={() => setSkip(next)}>
                    <SkipForward /> {t("Skip this stop")}
                  </Button>
                </div>
              </div>
            </Card>
          ) : (
            <Card>
              <Empty icon={Navigation} title={t("All stops done")}>{t("Returning to the depot to unload.")}</Empty>
            </Card>
          )}
          <div className="grid-2">
            <Card title={t("Stops")} pad={false}>
              <ol className="stops">
                {r.stops.map((s) => (
                  <li key={s.id} className={"stop-" + s.status + (s.id === r.next ? " current" : "")}>
                    <span className="stop-num">{s.position + 1}</span>
                    <div className="grow">
                      <strong>{s.address}</strong>
                      <small>
                        {s.device} · {s.status === "collected" ? litres(s.litres) + " · " + time(s.completedAt) : s.status === "skipped" ? s.note : num(s.fill, 0) + "%"}
                      </small>
                    </div>
                    <StatusBadge value={s.status} />
                  </li>
                ))}
              </ol>
            </Card>
            <Card title={t("Route map")} pad={false}>
              {live && (
                <CityMap
                  bins={live.bins.filter((b) => r.stops.some((s) => s.device === b.id))}
                  vehicles={liveVehicle ? [liveVehicle] : []}
                  routes={[{ key: "mine" + r.id, legs: r.legs, color: PALETTE[0]!, done: r.leg }]}
                  depot={live.depot}
                  height={420}
                  legend={false}
                  fitKey={String(r.id)}
                />
              )}
            </Card>
          </div>
        </>
      )}
      {skip && (
        <SkipDialog
          stop={skip}
          onClose={() => setSkip(null)}
          onDone={(data) => {
            a.setData(data);
            toast(t("Stop skipped"));
          }}
        />
      )}
      {issue !== null && (
        <IssueDialog
          device={issue}
          stops={r?.stops ?? []}
          categories={a.data.categories}
          onClose={() => setIssue(null)}
        />
      )}
    </div>
  );
}

function SkipDialog({ stop, onClose, onDone }: { stop: Stop; onClose: () => void; onDone: (a: Assignment) => void }) {
  const t = useT();
  const [reason, setReason] = useState(SKIP_REASONS[0]!);
  const [other, setOther] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  return (
    <Modal
      title={t("Skip {id}?", { id: stop.device })}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t("Cancel")}
          </Button>
          <Button
            variant="danger"
            loading={busy}
            onClick={async () => {
              setBusy(true);
              try {
                onDone(await api<Assignment>("driver/stops/" + stop.id + "/skip", { body: { reason: reason === "other" ? other : t(reason) } }));
                onClose();
              } catch (e) {
                setError(e);
              } finally {
                setBusy(false);
              }
            }}
            disabled={reason === "other" && other.trim().length < 2}
          >
            <SkipForward /> {t("Skip stop")}
          </Button>
        </>
      }
    >
      <div className="stack">
        <p className="muted-text">{stop.address}</p>
        {SKIP_REASONS.map((r) => (
          <label key={r} className="check radio">
            <input type="radio" name="reason" checked={reason === r} onChange={() => setReason(r)} />
            {t(r)}
          </label>
        ))}
        <label className="check radio">
          <input type="radio" name="reason" checked={reason === "other"} onChange={() => setReason("other")} />
          {t("Other reason")}
        </label>
        {reason === "other" && <input value={other} maxLength={255} onChange={(e) => setOther(e.target.value)} placeholder={t("Describe the reason")} autoFocus />}
        <ErrorNote error={error} />
      </div>
    </Modal>
  );
}

function IssueDialog({
  device,
  stops,
  categories,
  onClose,
}: {
  device: string;
  stops: Stop[];
  categories: string[];
  onClose: () => void;
}) {
  const t = useT();
  const bins = useLive((s) => s.data?.bins ?? []);
  const [form, setForm] = useState({ device: device || stops[0]?.device || bins[0]?.id || "", category: categories[0] ?? "Other issue", note: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const options = stops.length ? [...stops.map((s) => ({ id: s.device, label: s.device + " · " + s.address })), ...bins.filter((b) => !stops.some((s) => s.device === b.id)).map((b) => ({ id: b.id, label: b.id + " · " + b.address }))] : bins.map((b) => ({ id: b.id, label: b.id + " · " + b.address }));
  return (
    <Modal
      title={t("Report an issue")}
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
                await api("driver/issues", { body: form });
                toast(t("Issue reported to dispatch"));
                onClose();
              } catch (e) {
                setError(e);
              } finally {
                setBusy(false);
              }
            }}
          >
            <CircleAlert /> {t("Send report")}
          </Button>
        </>
      }
    >
      <div className="stack">
        <Field label={t("Container")}>
          <select value={form.device} onChange={(e) => setForm({ ...form, device: e.target.value })}>
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("Issue")}>
          <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
            {categories.map((c) => (
              <option key={c} value={c}>
                {t(c)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("Details")}>
          <textarea rows={3} maxLength={1000} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder={t("What did you find?")} />
        </Field>
        <ErrorNote error={error} />
      </div>
    </Modal>
  );
}

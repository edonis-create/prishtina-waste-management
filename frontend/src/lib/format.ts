import { locale, translate, useLang } from "../i18n";
import type { Bin, Lang } from "./types";

export const TZ = "Europe/Belgrade";

const cache = new Map<string, Intl.DateTimeFormat>();
function dtf(lang: Lang, opts: Intl.DateTimeFormatOptions) {
  const key = lang + JSON.stringify(opts);
  let f = cache.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(locale(lang), {
      timeZone: TZ,
      ...(opts.hour ? { hourCycle: "h23" as const } : {}),
      ...opts,
    });
    cache.set(key, f);
  }
  return f;
}

const lang = () => useLang.getState().lang;

export const num = (n: number | null | undefined, digits = 1) =>
  n == null || Number.isNaN(n)
    ? "—"
    : n.toLocaleString(locale(lang()), { maximumFractionDigits: digits });

export const pct = (n: number | null | undefined, digits = 0) =>
  n == null ? "—" : num(n, digits) + "%";

export const km = (m: number | null | undefined, digits = 1) =>
  m == null ? "—" : num(m / 1000, digits) + " km";

export const litres = (l: number | null | undefined) =>
  l == null ? "—" : l >= 10000 ? num(l / 1000, 1) + " m³" : num(l, 0) + " L";

export const ms = (n: number | null | undefined) =>
  n == null ? "—" : n >= 1000 ? num(n / 1000, 2) + " s" : num(n, n < 10 ? 2 : 1) + " ms";

export const time = (ts: number | null | undefined) =>
  ts == null ? "—" : dtf(lang(), { hour: "2-digit", minute: "2-digit" }).format(ts * 1000);

export const timeS = (ts: number | null | undefined) =>
  ts == null
    ? "—"
    : dtf(lang(), { hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(ts * 1000);

export const date = (ts: number | null | undefined) =>
  ts == null
    ? "—"
    : dtf(lang(), { day: "2-digit", month: "short", year: "numeric" }).format(ts * 1000);

export const dayLabel = (ts: number) =>
  dtf(lang(), { weekday: "short", day: "2-digit", month: "short" }).format(ts * 1000);

export const dateTime = (ts: number | null | undefined) =>
  ts == null
    ? "—"
    : dtf(lang(), {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      }).format(ts * 1000);

export const longDate = (ts: number) =>
  dtf(lang(), { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(
    ts * 1000,
  );

export function ago(ts: number | null | undefined, now = Date.now() / 1000) {
  if (ts == null) return "—";
  const l = lang();
  const d = Math.max(0, now - ts);
  if (d < 45) return translate(l, "just now");
  if (d < 3600) return translate(l, "{n} min ago", { n: Math.round(d / 60) });
  if (d < 86400) return translate(l, "{n} h ago", { n: Math.round(d / 3600) });
  return translate(l, "{n} d ago", { n: Math.round(d / 86400) });
}

export function duration(seconds: number | null | undefined) {
  if (seconds == null) return "—";
  if (seconds < 60) return Math.round(seconds) + " s";
  if (seconds < 3600) return Math.round(seconds / 60) + " min";
  const h = Math.floor(seconds / 3600);
  const m = Math.round((seconds % 3600) / 60);
  return h + " h " + (m ? m + " min" : "");
}

export type FillBand = "offline" | "maintenance" | "due" | "approaching" | "ok";

export const band = (b: Pick<Bin, "online" | "fill" | "status">): FillBand =>
  b.status === "maintenance"
    ? "maintenance"
    : !b.online
      ? "offline"
      : b.fill >= 80
        ? "due"
        : b.fill >= 55
          ? "approaching"
          : "ok";

export const BAND_COLOR: Record<FillBand, string> = {
  ok: "#1f9d6c",
  approaching: "#e0a526",
  due: "#d9573f",
  offline: "#8a979a",
  maintenance: "#6b6fd1",
};

export const BAND_LABEL: Record<FillBand, string> = {
  ok: "Normal",
  approaching: "Approaching",
  due: "Collection due",
  offline: "Offline",
  maintenance: "Maintenance",
};

export const fillColor = (fill: number) =>
  fill >= 80 ? BAND_COLOR.due : fill >= 55 ? BAND_COLOR.approaching : BAND_COLOR.ok;

export const PALETTE = ["#0f8a7e", "#7b61c4", "#2f78c4", "#c2610f", "#b0377a", "#4d7c0f"];

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");

export function startOfDay(ts: number) {
  const d = new Date(ts * 1000);
  d.setHours(0, 0, 0, 0);
  return d.getTime() / 1000;
}

export function toInputDate(ts: number) {
  const d = new Date(ts * 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
}

export function fromInputDate(v: string, endOfDay = false) {
  const [y, m, d] = v.split("-").map(Number);
  const dt = new Date(y!, (m ?? 1) - 1, d ?? 1);
  if (endOfDay) dt.setHours(23, 59, 59, 999);
  return dt.getTime() / 1000;
}

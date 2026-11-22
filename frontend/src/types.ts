export type Page =
  | "Overview"
  | "City map"
  | "Fleet management"
  | "Route planner"
  | "Sensor simulator"
  | "Network lab"
  | "Alerts";
export type Pt = [number, number];
export interface Bin {
  id: string;
  area: string;
  lat: number;
  lon: number;
  fill: number;
  capacity: number;
  battery: number;
  temp: number;
  last: number;
  online: boolean;
  collected: number | null;
}
export interface Vehicle {
  id: string;
  lat: number;
  lon: number;
  capacity: number;
  load: number;
  status: string;
  completed: number;
  travelled: number;
  remaining: number;
  route: { legs: Pt[][]; stops: string[] } | null;
}
export interface Profile {
  latency: number;
  jitter: number;
  loss: number;
  throughput: number;
}
export interface Demo {
  stage: number;
  elapsed: number;
  paused: boolean;
  finished: boolean;
  focus: string;
}
export interface Session {
  epoch: string;
  running: boolean;
  speed: number;
  clock: number;
  tick: number;
  profile: string;
  profiles: Record<string, Profile>;
  demo: Demo | null;
}
export interface Alert {
  id: number;
  device: string;
  category: string;
  severity: string;
  ts: number;
  status: string;
}
export interface Network {
  generated: number;
  delivered: number;
  dropped: number;
  pending: number;
  success: number | null;
  latency: number | null;
  processing: number | null;
  e2e: number | null;
  alertDelay: number | null;
  stale: number;
}
export interface RouteItem {
  vehicle: string;
  start: Pt;
  stops: string[];
  demands: number[];
  distance: number;
  legs: Pt[][];
  lengths: number[];
}
export interface Plan {
  threshold: number;
  baseline: number;
  optimized: number;
  improvement: number;
  minutes: number;
  baselineMinutes: number;
  count: number;
  skipped: string[];
  model: string;
  routes: RouteItem[];
}
export interface Result {
  generated: number;
  delivered: number;
  dropped: number;
  success: number;
  latency: number | null;
  p95: number | null;
  stale: number;
  alertDelay: number | null;
  missedAlerts: number;
  series: { index: number; ms: number | null }[];
}
export interface Message {
  seq: number;
  device: string;
  profile: string;
  status: string;
  delay: number;
  e2e: number | null;
  processing: number | null;
  alert_delay: number | null;
  stale: boolean;
}
export interface State {
  session: Session;
  broker: boolean;
  bins: Bin[];
  vehicles: Vehicle[];
  areas: string[];
  alerts: Alert[];
  openAlerts: number;
  collections: {
    id: number;
    device: string;
    vehicle: string;
    ts: number;
    litres: number;
  }[];
  events: Message[];
  network: Record<string, Network>;
  trend: { ts: number; fill: number | null; collections: number }[];
  plan: Plan | null;
  comparison: {
    seed: number;
    count: number;
    burst: number;
    bytes: number;
    profiles: Record<string, Profile>;
    results: Record<string, Result>;
  } | null;
  totalCollections: number;
}
export const fillStatus = (b: Bin) =>
  !b.online
    ? "Offline"
    : b.fill >= 80
      ? "Collection due"
      : b.fill >= 55
        ? "Approaching"
        : "Low fill";
export const colors: Record<string, string> = {
  Offline: "#819092",
  "Collection due": "#dd6750",
  Approaching: "#e5af3f",
  "Low fill": "#21976e",
};
export const fmt = (n: number | null, dec = 1) =>
  n == null ? "—" : n.toLocaleString("en-GB", { maximumFractionDigits: dec });
export const clock = (ts: number) =>
  new Date(ts * 1000).toLocaleTimeString("en-GB", {
    timeZone: "Europe/Belgrade",
    hour: "2-digit",
    minute: "2-digit",
  });
export const km = (m: number) => fmt(m / 1000, 2) + " km";

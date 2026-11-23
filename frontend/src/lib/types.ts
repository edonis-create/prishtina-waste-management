export type Role = "admin" | "dispatcher" | "driver" | "viewer";
export type Lang = "en" | "sq";
export type Pt = [number, number];

export interface User {
  id: number;
  email: string;
  name: string;
  role: Role;
  language: Lang;
  mustChangePassword: boolean;
  phone?: string | null;
  lastLogin?: number | null;
}

export interface Bin {
  id: string;
  address: string;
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
  status: "active" | "maintenance" | "retired";
  waste_type: string;
}

export interface ContainerRow extends Bin {
  installed_at: number;
  openAlerts: number;
}

export interface RouteStop {
  id: number;
  device: string;
  status: "pending" | "collected" | "skipped" | "cancelled";
  demand: number;
}

export interface LiveVehicle {
  id: string;
  plate: string;
  model: string;
  lat: number;
  lon: number;
  capacity: number;
  load: number;
  status: "available" | "assigned" | "collecting" | "paused";
  service_status: string;
  completed: number;
  travelled: number;
  remaining: number;
  driver: { id: number; name: string } | null;
  route: {
    id: number;
    legs: Pt[][];
    leg: number;
    distance: number;
    litres: number;
    startedAt: number | null;
    stops: RouteStop[];
  } | null;
}

export interface Profile {
  latency: number;
  jitter: number;
  loss: number;
  throughput: number;
}

export interface NetworkWindow {
  window: number;
  generated: number;
  delivered: number;
  dropped: number;
  pending: number;
  success: number | null;
  latency: number | null;
  p95: number | null;
  e2e: number | null;
  processing: number | null;
  alertDelay: number | null;
  stale: number;
  rate: number;
  series: { ts: number; sent: number; lost: number; e2e: number | null }[];
}

export interface AlertBrief {
  id: number;
  device: string;
  category: string;
  severity: "critical" | "warning" | "notice";
  ts: number;
  status: string;
  source: string;
}

export interface PlanRoute {
  vehicle: string;
  assigned: boolean;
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
  routes: PlanRoute[];
  time: number;
  createdBy: string | null;
}

export interface Live {
  time: number;
  sim: {
    running: boolean;
    acceleration: number;
    reportInterval: number;
    profile: string;
    profiles: Record<string, Profile>;
    epoch: string;
  };
  broker: boolean;
  depot: Pt;
  areas: string[];
  bins: Bin[];
  vehicles: LiveVehicle[];
  alerts: { open: number; critical: number; warning: number; latest: AlertBrief[] };
  today: { collections: number; litres: number };
  events: {
    seq: number;
    device: string;
    profile: string;
    status: string;
    delay: number;
    e2e: number | null;
    generated: number;
    stale: boolean;
  }[];
  network: NetworkWindow;
  plan: Plan | null;
}

export interface AlertRow {
  id: number;
  device: string;
  address: string | null;
  area: string | null;
  category: string;
  severity: "critical" | "warning" | "notice";
  source: "system" | "field";
  ts: number;
  status: "open" | "acknowledged" | "resolved";
  active: boolean;
  note: string | null;
  createdBy: string | null;
  ackBy: string | null;
  ackAt: number | null;
  resolvedBy: string | null;
  resolvedAt: number | null;
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  size: number;
}

export interface RouteRow {
  id: number;
  vehicle: string;
  plate: string | null;
  status: "active" | "completed" | "cancelled";
  createdAt: number;
  createdBy: string | null;
  startedAt: number | null;
  completedAt: number | null;
  distance: number;
  travelled: number;
  remaining: number;
  litres: number;
  model: string;
  stops: number;
  collected: number;
  skipped: number;
  stopList?: {
    id: number;
    position: number;
    device: string;
    address: string | null;
    area: string | null;
    demand: number;
    status: string;
    litres: number | null;
    completedAt: number | null;
    note: string | null;
  }[];
  legs?: Pt[][];
}

export interface VehicleRow {
  id: string;
  plate: string;
  model: string;
  capacity: number;
  service_status: "active" | "maintenance" | "retired";
  status: string;
  load: number;
  completed: number;
  travelled: number;
  driver: { id: number; name: string; email: string } | null;
  route: number | null;
  week: { routes: number; distance: number };
}

export interface UserRow {
  id: number;
  email: string;
  name: string;
  role: Role;
  phone: string | null;
  language: Lang;
  active: boolean;
  mustChangePassword: boolean;
  locked: boolean;
  createdAt: number;
  lastLogin: number | null;
  vehicle: string | null;
  sessions: number;
}

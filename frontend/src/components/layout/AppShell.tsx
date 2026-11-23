import { useEffect, useMemo, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  Bell,
  BarChart3,
  ChevronDown,
  ClipboardList,
  FlaskConical,
  Globe,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Map as MapIcon,
  Menu,
  RadioTower,
  Route as RouteIcon,
  Search,
  ShieldCheck,
  Trash2,
  Truck,
  UserCircle2,
  Users,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { clsx } from "clsx";
import { useLang, useT } from "../../i18n";
import { api } from "../../lib/api";
import { ROLE_LABEL, can, useAuth } from "../../lib/auth";
import { ago } from "../../lib/format";
import { connectLive, useLive } from "../../lib/live";
import type { Role } from "../../lib/types";
import { ContainerDrawer } from "../ContainerDrawer";
import { Note, SeverityBadge, Toaster } from "../ui";

interface Item {
  to: string;
  label: string;
  icon: LucideIcon;
  roles: Role[];
  badge?: "alerts";
}

const STAFF: Role[] = ["admin", "dispatcher", "viewer"];
const NAV: { group: string; items: Item[] }[] = [
  {
    group: "Operations",
    items: [
      { to: "/", label: "Dashboard", icon: LayoutDashboard, roles: STAFF },
      { to: "/driver", label: "My route", icon: Truck, roles: ["driver"] },
      { to: "/map", label: "Live map", icon: MapIcon, roles: [...STAFF, "driver"] },
      { to: "/containers", label: "Containers", icon: Trash2, roles: STAFF },
      { to: "/fleet", label: "Fleet", icon: Truck, roles: STAFF },
      { to: "/routes", label: "Route planning", icon: RouteIcon, roles: STAFF },
      { to: "/alerts", label: "Alerts", icon: Bell, roles: STAFF, badge: "alerts" },
    ],
  },
  {
    group: "Insights",
    items: [
      { to: "/network", label: "5G network", icon: RadioTower, roles: STAFF },
      { to: "/reports", label: "Reports", icon: BarChart3, roles: STAFF },
    ],
  },
  {
    group: "Administration",
    items: [
      { to: "/admin/users", label: "Users", icon: Users, roles: ["admin"] },
      { to: "/admin/simulation", label: "Simulation console", icon: FlaskConical, roles: ["admin"] },
      { to: "/admin/audit", label: "Audit log", icon: ClipboardList, roles: ["admin"] },
    ],
  },
];

export function AppShell() {
  const t = useT();
  const user = useAuth((s) => s.user)!;
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const alerts = useLive((s) => s.data?.alerts.open ?? 0);
  useEffect(() => connectLive(), []);
  useEffect(() => setOpen(false), [location.pathname]);
  const groups = NAV.map((g) => ({ ...g, items: g.items.filter((i) => i.roles.includes(user.role)) })).filter(
    (g) => g.items.length,
  );
  return (
    <div className="shell">
      {open && <div className="shade" onClick={() => setOpen(false)} />}
      <aside className={clsx("sidebar", open && "open")}>
        <Link to="/" className="brand">
          <img src="/mark.svg" alt="" />
          <div>
            <strong>Prishtina</strong>
            <span>Smart Waste</span>
          </div>
        </Link>
        <nav aria-label={t("Main navigation")}>
          {groups.map((g) => (
            <div className="nav-group" key={g.group}>
              <div className="nav-label">{t(g.group)}</div>
              {g.items.map((i) => (
                <NavLink key={i.to} to={i.to} end={i.to === "/"} className="nav-item">
                  <i.icon size={18} />
                  <span>{t(i.label)}</span>
                  {i.badge === "alerts" && alerts > 0 && <em>{alerts > 99 ? "99+" : alerts}</em>}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <SystemStatus />
      </aside>
      <div className="main">
        <Topbar onMenu={() => setOpen(true)} />
        <main className="content">
          {user.mustChangePassword && location.pathname !== "/account" && (
            <Note tone="warning" icon={KeyRound}>
              {t("Your password was set by an administrator.")}{" "}
              <Link to="/account">{t("Choose a new password")}</Link>
            </Note>
          )}
          <Outlet />
        </main>
      </div>
      <ContainerDrawer />
      <Toaster />
    </div>
  );
}

function SystemStatus() {
  const t = useT();
  const data = useLive((s) => s.data);
  const connected = useLive((s) => s.connected);
  const ok = connected && data?.broker;
  return (
    <div className="system-status">
      <div className="row gap-s">
        <i className={clsx("pulse", ok ? "on" : "off")} />
        <strong>{ok ? t("All systems live") : connected ? t("Broker reconnecting") : t("Reconnecting…")}</strong>
      </div>
      {data && (
        <small>
          {data.sim.profile} · {data.network.success == null ? "—" : data.network.success.toFixed(1) + "%"} {t("delivery")}
          {!data.sim.running && " · " + t("Simulation paused")}
        </small>
      )}
    </div>
  );
}

function Topbar({ onMenu }: { onMenu: () => void }) {
  const t = useT();
  const connected = useLive((s) => s.connected);
  return (
    <header className="topbar">
      <button className="icon-btn mobile-only" onClick={onMenu} aria-label={t("Open navigation")}>
        <Menu size={20} />
      </button>
      <GlobalSearch />
      <div className="topbar-right">
        <span className="env-badge" title={t("Sensor, fleet and network data are simulated")}>
          <FlaskConical size={13} />
          {t("Simulation")}
        </span>
        <span className={clsx("live-pill", connected ? "on" : "off")}>
          <i />
          {connected ? t("Live") : t("Offline")}
        </span>
        <AlertsMenu />
        <UserMenu />
      </div>
    </header>
  );
}

function useOutside(ref: React.RefObject<HTMLElement | null>, onOut: () => void) {
  useEffect(() => {
    const h = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && onOut();
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [ref, onOut]);
}

function GlobalSearch() {
  const t = useT();
  const navigate = useNavigate();
  const role = useAuth((s) => s.user?.role);
  const data = useLive((s) => s.data);
  const select = useLive((s) => s.select);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  useOutside(box, () => setOpen(false));
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        box.current?.querySelector("input")?.focus();
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);
  const results = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s || !data) return [];
    const bins = data.bins
      .filter((b) => b.id.toLowerCase().includes(s) || b.address.toLowerCase().includes(s) || b.area.toLowerCase().includes(s))
      .slice(0, 6)
      .map((b) => ({ key: b.id, title: b.id, sub: b.address + " · " + Math.round(b.fill) + "%", go: () => select(b.id) }));
    const trucks = can.staff(role)
      ? data.vehicles
          .filter((v) => v.id.toLowerCase().includes(s) || v.plate.toLowerCase().includes(s) || (v.driver?.name ?? "").toLowerCase().includes(s))
          .slice(0, 3)
          .map((v) => ({ key: v.id, title: v.plate + " · " + v.id, sub: v.driver?.name ?? t("No driver"), go: () => navigate("/fleet") }))
      : [];
    return [...bins, ...trucks];
  }, [q, data, role, select, navigate, t]);
  function choose(i: number) {
    const r = results[i];
    if (!r) return;
    r.go();
    setQ("");
    setOpen(false);
  }
  return (
    <div className="search" ref={box}>
      <Search size={16} />
      <input
        value={q}
        placeholder={t("Search containers, addresses, vehicles…")}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
          setCursor(0);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") setCursor((c) => Math.min(results.length - 1, c + 1));
          else if (e.key === "ArrowUp") setCursor((c) => Math.max(0, c - 1));
          else if (e.key === "Enter") choose(cursor);
          else if (e.key === "Escape") setOpen(false);
        }}
        aria-label={t("Search")}
      />
      <kbd>⌘K</kbd>
      {open && q && (
        <div className="menu search-results">
          {results.length ? (
            results.map((r, i) => (
              <button key={r.key} className={clsx("menu-item", i === cursor && "active")} onMouseEnter={() => setCursor(i)} onClick={() => choose(i)}>
                <strong>{r.title}</strong>
                <small>{r.sub}</small>
              </button>
            ))
          ) : (
            <div className="menu-empty">{t("No matches")}</div>
          )}
        </div>
      )}
    </div>
  );
}

function AlertsMenu() {
  const t = useT();
  const role = useAuth((s) => s.user?.role);
  const alerts = useLive((s) => s.data?.alerts);
  const select = useLive((s) => s.select);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useOutside(box, () => setOpen(false));
  if (!can.staff(role)) return null;
  return (
    <div className="menu-anchor" ref={box}>
      <button className="icon-btn" onClick={() => setOpen((o) => !o)} aria-label={t("Notifications")}>
        <Bell size={19} />
        {!!alerts?.open && <em className="bell-count">{alerts.open > 99 ? "99+" : alerts.open}</em>}
      </button>
      {open && (
        <div className="menu menu-right alerts-menu">
          <div className="menu-head">
            <strong>{t("Open alerts")}</strong>
            <span>
              {alerts?.critical ?? 0} {t("critical")} · {alerts?.warning ?? 0} {t("warning")}
            </span>
          </div>
          {alerts?.latest.length ? (
            alerts.latest.map((a) => (
              <button
                key={a.id}
                className="menu-item alert-item"
                onClick={() => {
                  select(a.device);
                  setOpen(false);
                }}
              >
                <SeverityBadge value={a.severity} />
                <span>
                  <strong>{t(a.category)}</strong>
                  <small>
                    {a.device} · {ago(a.ts)}
                  </small>
                </span>
              </button>
            ))
          ) : (
            <div className="menu-empty">{t("No open alerts")}</div>
          )}
          <Link className="menu-foot" to="/alerts" onClick={() => setOpen(false)}>
            {t("Open alert center")}
          </Link>
        </div>
      )}
    </div>
  );
}

function UserMenu() {
  const t = useT();
  const navigate = useNavigate();
  const user = useAuth((s) => s.user)!;
  const accept = useAuth((s) => s.accept);
  const logout = useAuth((s) => s.logout);
  const { lang, setLang } = useLang();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useOutside(box, () => setOpen(false));
  async function switchLang(l: "en" | "sq") {
    setLang(l);
    try {
      accept(await api("auth/me", { method: "PATCH", body: { language: l } }));
    } catch {
      /* preference stays local */
    }
  }
  return (
    <div className="menu-anchor" ref={box}>
      <button className="user-btn" onClick={() => setOpen((o) => !o)} aria-haspopup="menu">
        <span className="avatar">{user.name.split(" ").map((p) => p[0]).slice(0, 2).join("")}</span>
        <span className="user-meta">
          <strong>{user.name}</strong>
          <small>{t(ROLE_LABEL[user.role])}</small>
        </span>
        <ChevronDown size={15} />
      </button>
      {open && (
        <div className="menu menu-right" role="menu">
          <div className="menu-head">
            <strong>{user.name}</strong>
            <span>{user.email}</span>
          </div>
          <button className="menu-item row" onClick={() => { setOpen(false); navigate("/account"); }}>
            <UserCircle2 size={16} /> {t("Account & security")}
          </button>
          <div className="menu-item row lang-row">
            <Globe size={16} /> {t("Language")}
            <span className="lang-switch">
              <button className={lang === "en" ? "on" : ""} onClick={() => switchLang("en")}>EN</button>
              <button className={lang === "sq" ? "on" : ""} onClick={() => switchLang("sq")}>SQ</button>
            </span>
          </div>
          {user.role === "admin" && (
            <button className="menu-item row" onClick={() => { setOpen(false); navigate("/admin/audit"); }}>
              <ShieldCheck size={16} /> {t("Audit log")}
            </button>
          )}
          <button
            className="menu-item row danger"
            onClick={async () => {
              await logout();
              navigate("/login");
            }}
          >
            <LogOut size={16} /> {t("Sign out")}
          </button>
        </div>
      )}
    </div>
  );
}

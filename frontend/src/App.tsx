import { Suspense, lazy, useEffect } from "react";
import type { ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { ShieldAlert } from "lucide-react";
import { useT } from "./i18n";
import { home, useAuth } from "./lib/auth";
import type { Role } from "./lib/types";
import { AppShell } from "./components/layout/AppShell";
import { Empty, Spinner } from "./components/ui";
import { Login } from "./pages/Login";

const Dashboard = lazy(() => import("./pages/Dashboard"));
const MapPage = lazy(() => import("./pages/MapPage"));
const Containers = lazy(() => import("./pages/Containers"));
const Fleet = lazy(() => import("./pages/Fleet"));
const RoutePlanning = lazy(() => import("./pages/RoutePlanning"));
const Alerts = lazy(() => import("./pages/Alerts"));
const Network = lazy(() => import("./pages/Network"));
const Reports = lazy(() => import("./pages/Reports"));
const Driver = lazy(() => import("./pages/Driver"));
const Account = lazy(() => import("./pages/Account"));
const Users = lazy(() => import("./pages/admin/Users"));
const Audit = lazy(() => import("./pages/admin/Audit"));
const Simulation = lazy(() => import("./pages/admin/Simulation"));

const STAFF: Role[] = ["admin", "dispatcher", "viewer"];

function RequireAuth({ children }: { children: ReactNode }) {
  const status = useAuth((s) => s.status);
  const location = useLocation();
  if (status === "loading") return <div className="boot"><Spinner /></div>;
  if (status === "anonymous") return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <>{children}</>;
}

function Allow({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const t = useT();
  const role = useAuth((s) => s.user?.role);
  if (!role) return null;
  if (!roles.includes(role)) {
    if (location.pathname === "/") return <Navigate to={home(role)} replace />;
    return (
      <Empty icon={ShieldAlert} title={t("Access restricted")}>
        {t("Your role does not have access to this page.")}
      </Empty>
    );
  }
  return <>{children}</>;
}

function NotFound() {
  const t = useT();
  return <Empty title={t("Page not found")}>{t("The page you requested does not exist.")}</Empty>;
}

export default function App() {
  const load = useAuth((s) => s.load);
  useEffect(() => {
    load();
  }, [load]);
  const page = (roles: Role[], el: ReactNode) => (
    <Allow roles={roles}>
      <Suspense fallback={<Spinner />}>{el}</Suspense>
    </Allow>
  );
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route
          element={
            <RequireAuth>
              <AppShell />
            </RequireAuth>
          }
        >
          <Route index element={page(STAFF, <Dashboard />)} />
          <Route path="map" element={page([...STAFF, "driver"], <MapPage />)} />
          <Route path="containers" element={page(STAFF, <Containers />)} />
          <Route path="fleet" element={page(STAFF, <Fleet />)} />
          <Route path="routes" element={page(STAFF, <RoutePlanning />)} />
          <Route path="alerts" element={page(STAFF, <Alerts />)} />
          <Route path="network" element={page(STAFF, <Network />)} />
          <Route path="reports" element={page(STAFF, <Reports />)} />
          <Route path="driver" element={page(["driver"], <Driver />)} />
          <Route path="account" element={page([...STAFF, "driver"], <Account />)} />
          <Route path="admin/users" element={page(["admin"], <Users />)} />
          <Route path="admin/audit" element={page(["admin"], <Audit />)} />
          <Route path="admin/simulation" element={page(["admin"], <Simulation />)} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}

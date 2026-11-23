import { useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { Eye, EyeOff, LogIn, MapPinned, RadioTower, Route as RouteIcon, ShieldCheck } from "lucide-react";
import { useLang, useT } from "../i18n";
import { home, useAuth } from "../lib/auth";
import { Button, ErrorNote, Field, Note } from "../components/ui";

export function Login() {
  const t = useT();
  const navigate = useNavigate();
  const location = useLocation();
  const { lang, setLang } = useLang();
  const { status, user, login, expired } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(false);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const from = (location.state as { from?: string } | null)?.from;
  if (status === "authenticated" && user) return <Navigate to={from && from !== "/login" ? from : home(user.role)} replace />;
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(email, password, remember);
      const u = useAuth.getState().user!;
      navigate(from && from !== "/login" && u.role !== "driver" ? from : home(u.role), { replace: true });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="login">
      <section className="login-brand">
        <div className="brand big">
          <img src="/mark.svg" alt="" />
          <div>
            <strong>Prishtina</strong>
            <span>Smart Waste</span>
          </div>
        </div>
        <div className="login-pitch">
          <h1>{t("Waste collection operations for Prishtina")}</h1>
          <p>{t("Monitor container fill levels in real time, dispatch optimized collection routes and follow every vehicle over a 5G sensor network.")}</p>
          <ul>
            <li>
              <MapPinned size={18} /> {t("Live container telemetry across eight neighborhoods")}
            </li>
            <li>
              <RouteIcon size={18} /> {t("Capacity-aware route optimization on the city street network")}
            </li>
            <li>
              <RadioTower size={18} /> {t("5G link monitoring with delivery and latency KPIs")}
            </li>
            <li>
              <ShieldCheck size={18} /> {t("Role-based access with a full audit trail")}
            </li>
          </ul>
        </div>
        <small className="login-foot">© OpenStreetMap contributors · {t("Sensor, fleet and network data are simulated")}</small>
      </section>
      <section className="login-panel">
        <div className="lang-switch top">
          <button className={lang === "en" ? "on" : ""} onClick={() => setLang("en")}>EN</button>
          <button className={lang === "sq" ? "on" : ""} onClick={() => setLang("sq")}>SQ</button>
        </div>
        <form className="login-form" onSubmit={submit}>
          <div className="brand mobile-only">
            <img src="/mark.svg" alt="" />
            <div>
              <strong>Prishtina</strong>
              <span>Smart Waste</span>
            </div>
          </div>
          <h2>{t("Sign in")}</h2>
          <p className="muted-text">{t("Use your work account to continue.")}</p>
          {expired && <Note tone="warning">{t("Your session ended. Sign in again to continue.")}</Note>}
          <Field label={t("Email")}>
            <input type="email" autoComplete="username" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label={t("Password")}>
            <div className="input-affix">
              <input type={show ? "text" : "password"} autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
              <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? t("Hide password") : t("Show password")}>
                {show ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </Field>
          <label className="check">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            {t("Keep me signed in for 30 days")}
          </label>
          <ErrorNote error={error} />
          <Button type="submit" size="lg" loading={busy} className="w-full">
            <LogIn /> {t("Sign in")}
          </Button>
          <p className="login-help">{t("Forgot your password? Ask an administrator to reset it.")}</p>
        </form>
      </section>
    </div>
  );
}

import { useState } from "react";
import { KeyRound, LaptopMinimal, LogOut, UserRound } from "lucide-react";
import { useLang, useT } from "../i18n";
import { api } from "../lib/api";
import { ROLE_LABEL, useAuth } from "../lib/auth";
import { ago, dateTime } from "../lib/format";
import type { User } from "../lib/types";
import { Badge, Button, Card, ErrorNote, Field, Note, PageHeader, Spinner, toast, useAction, useFetch } from "../components/ui";

interface SessionRow {
  id: string;
  current: boolean;
  createdAt: number;
  lastSeen: number;
  expiresAt: number;
  ip: string | null;
  userAgent: string | null;
}

export default function Account() {
  const t = useT();
  const user = useAuth((s) => s.user)!;
  const accept = useAuth((s) => s.accept);
  const setLang = useLang((s) => s.setLang);
  const [profile, setProfile] = useState({ name: user.name, phone: user.phone ?? "", language: user.language });
  const [pw, setPw] = useState({ current: "", next: "", confirm: "" });
  const [pwError, setPwError] = useState<unknown>(null);
  const { run, busy } = useAction();
  const sessions = useFetch((signal) => api<SessionRow[]>("auth/sessions", { signal }), []);
  const mismatch = pw.confirm.length > 0 && pw.next !== pw.confirm;
  return (
    <>
      <PageHeader title={t("Account & security")} subtitle={user.email} />
      {user.mustChangePassword && <Note tone="warning">{t("Choose a new password to replace the one set by your administrator.")}</Note>}
      <div className="grid-2">
        <Card title={t("Profile")} icon={UserRound}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              run(
                "profile",
                async () => {
                  const r = await api<{ user: User; csrf: string }>("auth/me", { method: "PATCH", body: { ...profile, phone: profile.phone || null } });
                  accept(r);
                  setLang(r.user.language);
                },
                t("Profile saved"),
              );
            }}
          >
            <Field label={t("Full name")}>
              <input required minLength={2} maxLength={120} value={profile.name} onChange={(e) => setProfile({ ...profile, name: e.target.value })} />
            </Field>
            <Field label={t("Phone")}>
              <input type="tel" maxLength={40} value={profile.phone} onChange={(e) => setProfile({ ...profile, phone: e.target.value })} placeholder="+383 4x xxx xxx" />
            </Field>
            <Field label={t("Language")}>
              <select value={profile.language} onChange={(e) => setProfile({ ...profile, language: e.target.value as "en" | "sq" })}>
                <option value="en">English</option>
                <option value="sq">Shqip</option>
              </select>
            </Field>
            <div className="row between">
              <span className="muted-text">
                {t("Role")}: <Badge tone="teal">{t(ROLE_LABEL[user.role])}</Badge>
              </span>
              <Button type="submit" loading={busy === "profile"}>
                {t("Save profile")}
              </Button>
            </div>
          </form>
        </Card>
        <Card title={t("Change password")} icon={KeyRound}>
          <form
            className="stack"
            onSubmit={async (e) => {
              e.preventDefault();
              setPwError(null);
              try {
                accept(await api<{ user: User; csrf: string }>("auth/password", { body: { current: pw.current, new: pw.next } }));
                setPw({ current: "", next: "", confirm: "" });
                toast(t("Password changed. Other sessions were signed out."));
                sessions.reload();
              } catch (err) {
                setPwError(err);
              }
            }}
          >
            <Field label={t("Current password")}>
              <input type="password" autoComplete="current-password" required value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} />
            </Field>
            <Field label={t("New password")} hint={t("At least 10 characters with letters and numbers.")}>
              <input type="password" autoComplete="new-password" required minLength={10} value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} />
            </Field>
            <Field label={t("Confirm new password")} error={mismatch ? t("Passwords do not match.") : null}>
              <input type="password" autoComplete="new-password" required value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} />
            </Field>
            <ErrorNote error={pwError} />
            <div className="row end">
              <Button type="submit" disabled={mismatch || !pw.next}>
                {t("Update password")}
              </Button>
            </div>
          </form>
        </Card>
      </div>
      <Card
        title={t("Active sessions")}
        icon={LaptopMinimal}
        actions={
          <Button variant="outline" size="sm" loading={busy === "revoke"} onClick={() => run("revoke", () => api("auth/sessions/revoke-others", { method: "POST" }).then(sessions.reload), t("Other sessions signed out"))}>
            <LogOut /> {t("Sign out other sessions")}
          </Button>
        }
        pad={false}
      >
        {!sessions.data ? (
          <Spinner />
        ) : (
          <table className="table compact">
            <thead>
              <tr>
                <th>{t("Device")}</th>
                <th>{t("IP address")}</th>
                <th>{t("Signed in")}</th>
                <th>{t("Last active")}</th>
                <th>{t("Expires")}</th>
              </tr>
            </thead>
            <tbody>
              {sessions.data.map((s) => (
                <tr key={s.id}>
                  <td>
                    {browser(s.userAgent)} {s.current && <Badge tone="green">{t("This device")}</Badge>}
                  </td>
                  <td className="mono">{s.ip ?? "—"}</td>
                  <td>{dateTime(s.createdAt)}</td>
                  <td>{ago(s.lastSeen)}</td>
                  <td>{dateTime(s.expiresAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </>
  );
}

function browser(ua: string | null) {
  if (!ua) return "—";
  const name = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /Mac OS X/.test(ua) ? "macOS" : /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Linux/.test(ua) ? "Linux" : "";
  return name + (os ? " · " + os : "");
}

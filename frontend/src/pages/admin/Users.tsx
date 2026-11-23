import { useMemo, useState } from "react";
import { KeyRound, LockOpen, LogOut, Pencil, Plus, RefreshCw, UserPlus } from "lucide-react";
import { useT } from "../../i18n";
import { api } from "../../lib/api";
import { ROLE_LABEL, useAuth } from "../../lib/auth";
import { ago, dateTime, initials } from "../../lib/format";
import type { Role, UserRow } from "../../lib/types";
import {
  Badge,
  Button,
  Card,
  ErrorNote,
  Field,
  Modal,
  PageHeader,
  Spinner,
  Switch,
  toast,
  useAction,
  useFetch,
} from "../../components/ui";
import type { Tone } from "../../components/ui";

const ROLE_TONE: Record<Role, Tone> = { admin: "violet", dispatcher: "blue", driver: "teal", viewer: "gray" };
const ROLE_HINT: Record<Role, string> = {
  admin: "Full access including users, simulation console and audit log",
  dispatcher: "Plans routes, dispatches vehicles and handles alerts",
  driver: "Sees and works their own assigned route",
  viewer: "Read-only access to operations and reports",
};

export function generatePassword() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(14));
  let s = Array.from(bytes, (b) => chars[b % chars.length]).join("");
  s = s.slice(0, 12) + String(bytes[12]! % 10) + "-";
  return s;
}

export default function Users() {
  const t = useT();
  const me = useAuth((s) => s.user)!;
  const list = useFetch((signal) => api<UserRow[]>("users", { signal }), []);
  const [q, setQ] = useState("");
  const [role, setRole] = useState("");
  const [editing, setEditing] = useState<UserRow | "new" | null>(null);
  const [resetting, setResetting] = useState<UserRow | null>(null);
  const { run, busy } = useAction();
  const rows = useMemo(
    () =>
      (list.data ?? []).filter(
        (u) =>
          (!role || u.role === role) &&
          (!q || u.name.toLowerCase().includes(q.toLowerCase()) || u.email.includes(q.toLowerCase())),
      ),
    [list.data, q, role],
  );
  return (
    <>
      <PageHeader
        title={t("Users")}
        subtitle={t("{n} accounts · {a} active", { n: list.data?.length ?? 0, a: list.data?.filter((u) => u.active).length ?? 0 })}
        actions={
          <Button onClick={() => setEditing("new")}>
            <UserPlus /> {t("Add user")}
          </Button>
        }
      />
      <Card pad={false}>
        <div className="toolbar">
          <input className="search-input" placeholder={t("Search name or email")} value={q} onChange={(e) => setQ(e.target.value)} />
          <select value={role} onChange={(e) => setRole(e.target.value)} aria-label={t("Role")}>
            <option value="">{t("All roles")}</option>
            {(Object.keys(ROLE_LABEL) as Role[]).map((r) => (
              <option key={r} value={r}>
                {t(ROLE_LABEL[r])}
              </option>
            ))}
          </select>
          <Button variant="ghost" size="icon" onClick={list.reload} aria-label={t("Refresh")}>
            <RefreshCw />
          </Button>
        </div>
        <ErrorNote error={list.error} onRetry={list.reload} />
        {!list.data ? (
          <Spinner />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>{t("User")}</th>
                  <th>{t("Role")}</th>
                  <th>{t("Status")}</th>
                  <th>{t("Vehicle")}</th>
                  <th>{t("Last sign-in")}</th>
                  <th>{t("Sessions")}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((u) => (
                  <tr key={u.id} className={u.active ? undefined : "dimmed"}>
                    <td>
                      <div className="row gap-s">
                        <span className="avatar sm">{initials(u.name)}</span>
                        <div>
                          <strong>
                            {u.name} {u.id === me.id && <small className="muted-text">({t("you")})</small>}
                          </strong>
                          <small className="block muted-text">{u.email}</small>
                        </div>
                      </div>
                    </td>
                    <td>
                      <Badge tone={ROLE_TONE[u.role]}>{t(ROLE_LABEL[u.role])}</Badge>
                    </td>
                    <td>
                      <div className="row gap-xs wrap">
                        {u.active ? <Badge tone="green" dot>{t("Active")}</Badge> : <Badge tone="gray" dot>{t("Disabled")}</Badge>}
                        {u.locked && <Badge tone="red">{t("Locked")}</Badge>}
                        {u.mustChangePassword && <Badge tone="amber">{t("Temporary password")}</Badge>}
                      </div>
                    </td>
                    <td className="mono">{u.vehicle ?? "—"}</td>
                    <td title={dateTime(u.lastLogin)}>{u.lastLogin ? ago(u.lastLogin) : t("Never")}</td>
                    <td>{u.sessions}</td>
                    <td className="row-actions">
                      <Button variant="ghost" size="icon" onClick={() => setEditing(u)} aria-label={t("Edit user")} title={t("Edit user")}>
                        <Pencil />
                      </Button>
                      <Button variant="ghost" size="icon" onClick={() => setResetting(u)} aria-label={t("Reset password")} title={t("Reset password")}>
                        <KeyRound />
                      </Button>
                      {u.locked && (
                        <Button variant="ghost" size="icon" loading={busy === "unlock" + u.id} onClick={() => run("unlock" + u.id, () => api("users/" + u.id + "/unlock", { method: "POST" }).then(list.reload), t("Account unlocked"))} aria-label={t("Unlock")} title={t("Unlock")}>
                          <LockOpen />
                        </Button>
                      )}
                      {u.sessions > 0 && u.id !== me.id && (
                        <Button variant="ghost" size="icon" loading={busy === "revoke" + u.id} onClick={() => run("revoke" + u.id, () => api("users/" + u.id + "/revoke-sessions", { method: "POST" }).then(list.reload), t("Sessions signed out"))} aria-label={t("Sign out everywhere")} title={t("Sign out everywhere")}>
                          <LogOut />
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {editing && <UserForm user={editing === "new" ? null : editing} self={me.id} onClose={() => setEditing(null)} onSaved={list.reload} />}
      {resetting && <ResetPassword user={resetting} onClose={() => setResetting(null)} onSaved={list.reload} />}
    </>
  );
}

function UserForm({ user, self, onClose, onSaved }: { user: UserRow | null; self: number; onClose: () => void; onSaved: () => void }) {
  const t = useT();
  const [form, setForm] = useState({
    email: user?.email ?? "",
    name: user?.name ?? "",
    role: (user?.role ?? "dispatcher") as Role,
    phone: user?.phone ?? "",
    language: user?.language ?? "sq",
    active: user?.active ?? true,
    password: user ? "" : generatePassword(),
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (user) {
        await api("users/" + user.id, {
          method: "PATCH",
          body: { name: form.name, role: form.role, phone: form.phone || null, language: form.language, active: form.active },
        });
        toast(t("User updated"));
      } else {
        await api("users", { body: { email: form.email, name: form.name, role: form.role, phone: form.phone || null, language: form.language, password: form.password } });
        toast(t("User {name} created", { name: form.name }));
      }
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
      title={user ? t("Edit {name}", { name: user.name }) : t("Add user")}
      onClose={onClose}
      width={560}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t("Cancel")}
          </Button>
          <Button type="submit" form="user-form" loading={busy}>
            {user ? t("Save") : t("Create user")}
          </Button>
        </>
      }
    >
      <form id="user-form" className="form-grid" onSubmit={submit}>
        <Field label={t("Full name")}>
          <input required minLength={2} maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </Field>
        <Field label={t("Email")}>
          <input required type="email" disabled={!!user} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        </Field>
        <Field label={t("Role")} className="span-2" hint={t(ROLE_HINT[form.role])}>
          <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })} disabled={user?.id === self}>
            {(Object.keys(ROLE_LABEL) as Role[]).map((r) => (
              <option key={r} value={r}>
                {t(ROLE_LABEL[r])}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("Phone")}>
          <input type="tel" maxLength={40} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
        </Field>
        <Field label={t("Language")}>
          <select value={form.language} onChange={(e) => setForm({ ...form, language: e.target.value as "en" | "sq" })}>
            <option value="sq">Shqip</option>
            <option value="en">English</option>
          </select>
        </Field>
        {!user ? (
          <Field label={t("Temporary password")} className="span-2" hint={t("Share it securely. The user must choose a new password at first sign-in.")}>
            <div className="input-affix">
              <input required minLength={10} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className="mono" />
              <button type="button" onClick={() => setForm({ ...form, password: generatePassword() })} aria-label={t("Generate")}>
                <RefreshCw size={15} />
              </button>
            </div>
          </Field>
        ) : (
          user.id !== self && (
            <div className="span-2">
              <Switch checked={form.active} onChange={(v) => setForm({ ...form, active: v })} label={form.active ? t("Account enabled") : t("Account disabled — the user cannot sign in")} />
            </div>
          )
        )}
        <div className="span-2">
          <ErrorNote error={error} />
        </div>
      </form>
    </Modal>
  );
}

function ResetPassword({ user, onClose, onSaved }: { user: UserRow; onClose: () => void; onSaved: () => void }) {
  const t = useT();
  const [password, setPassword] = useState(generatePassword);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  return (
    <Modal
      title={t("Reset password for {name}", { name: user.name })}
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
                await api("users/" + user.id + "/reset-password", { body: { password } });
                toast(t("Password reset. All sessions for this user were signed out."));
                onSaved();
                onClose();
              } catch (e) {
                setError(e);
              } finally {
                setBusy(false);
              }
            }}
          >
            <Plus /> {t("Set temporary password")}
          </Button>
        </>
      }
    >
      <div className="stack">
        <Field label={t("Temporary password")} hint={t("Share it securely. The user must choose a new password at first sign-in.")}>
          <div className="input-affix">
            <input value={password} onChange={(e) => setPassword(e.target.value)} className="mono" minLength={10} />
            <button type="button" onClick={() => setPassword(generatePassword())} aria-label={t("Generate")}>
              <RefreshCw size={15} />
            </button>
          </div>
        </Field>
        <ErrorNote error={error} />
      </div>
    </Modal>
  );
}

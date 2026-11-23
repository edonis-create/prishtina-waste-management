import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { clsx } from "clsx";
import { create } from "zustand";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Info,
  Loader2,
  X,
  XCircle,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useT } from "../../i18n";
import { ApiError } from "../../lib/api";
import { fillColor, num } from "../../lib/format";
import { Button } from "./button";

export { Button };

/* Layout ------------------------------------------------------------------- */

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="page-header">
      <div>
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}

export function Card({
  title,
  icon: Icon,
  actions,
  children,
  className,
  pad = true,
  subtitle,
}: {
  title?: ReactNode;
  icon?: LucideIcon;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
  pad?: boolean;
  subtitle?: ReactNode;
}) {
  return (
    <section className={clsx("card", className)}>
      {(title || actions) && (
        <header className="card-header">
          <div className="card-title">
            {Icon && <Icon size={17} />}
            <div>
              <h2>{title}</h2>
              {subtitle && <small>{subtitle}</small>}
            </div>
          </div>
          {actions && <div className="card-actions">{actions}</div>}
        </header>
      )}
      <div className={pad ? "card-body" : undefined}>{children}</div>
    </section>
  );
}

export function Stat({
  label,
  value,
  unit,
  icon: Icon,
  foot,
  tone = "neutral",
  onClick,
}: {
  label: string;
  value: ReactNode;
  unit?: string;
  icon: LucideIcon;
  foot?: ReactNode;
  tone?: "neutral" | "green" | "amber" | "red" | "blue" | "violet";
  onClick?: () => void;
}) {
  const Comp = onClick ? "button" : "div";
  return (
    <Comp className={clsx("stat", "tone-" + tone, onClick && "clickable")} onClick={onClick}>
      <div className="stat-top">
        <span>{label}</span>
        <i>
          <Icon size={17} />
        </i>
      </div>
      <div className="stat-value">
        {value}
        {unit && <small>{unit}</small>}
      </div>
      {foot && <div className="stat-foot">{foot}</div>}
    </Comp>
  );
}

/* Status ------------------------------------------------------------------- */

export type Tone = "green" | "amber" | "red" | "blue" | "violet" | "gray" | "teal";

export function Badge({
  tone = "gray",
  children,
  dot,
  className,
}: {
  tone?: Tone;
  children: ReactNode;
  dot?: boolean;
  className?: string;
}) {
  return (
    <span className={clsx("badge", "badge-" + tone, className)}>
      {dot && <i className="badge-dot" />}
      {children}
    </span>
  );
}

const SEVERITY_TONE: Record<string, Tone> = { critical: "red", warning: "amber", notice: "blue" };
const STATUS_TONE: Record<string, Tone> = {
  open: "red",
  acknowledged: "amber",
  resolved: "green",
  active: "green",
  completed: "green",
  cancelled: "gray",
  collected: "green",
  skipped: "amber",
  pending: "blue",
  available: "green",
  assigned: "blue",
  collecting: "teal",
  paused: "amber",
  maintenance: "violet",
  retired: "gray",
};

export function SeverityBadge({ value }: { value: string }) {
  const t = useT();
  return (
    <Badge tone={SEVERITY_TONE[value] ?? "gray"} dot>
      {t(value.charAt(0).toUpperCase() + value.slice(1))}
    </Badge>
  );
}

export function StatusBadge({ value, label }: { value: string; label?: string }) {
  const t = useT();
  return (
    <Badge tone={STATUS_TONE[value] ?? "gray"}>
      {label ?? t(value.charAt(0).toUpperCase() + value.slice(1))}
    </Badge>
  );
}

export function FillBar({ value, compact }: { value: number; compact?: boolean }) {
  return (
    <span className={clsx("fillbar", compact && "compact")}>
      <span className="fillbar-track">
        <i style={{ width: Math.min(100, value) + "%", background: fillColor(value) }} />
      </span>
      <b>{num(value, 0)}%</b>
    </span>
  );
}

export function Meter({ value, max, color }: { value: number; max: number; color?: string }) {
  const p = max ? Math.min(100, (100 * value) / max) : 0;
  return (
    <span className="meter">
      <i style={{ width: p + "%", background: color }} />
    </span>
  );
}

export function Spinner({ label }: { label?: string }) {
  const t = useT();
  return (
    <div className="spinner" role="status">
      <Loader2 className="spin" size={18} />
      {label ?? t("Loading…")}
    </div>
  );
}

export function Empty({
  icon: Icon = Info,
  title,
  children,
}: {
  icon?: LucideIcon;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty">
      <Icon size={26} />
      <strong>{title}</strong>
      {children && <p>{children}</p>}
    </div>
  );
}

export function ErrorNote({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const t = useT();
  if (!error) return null;
  return (
    <div className="note note-error" role="alert">
      <XCircle size={17} />
      <span>{errorText(error, t)}</span>
      {onRetry && (
        <Button size="sm" variant="ghost" onClick={onRetry}>
          {t("Retry")}
        </Button>
      )}
    </div>
  );
}

export function Note({
  tone = "info",
  children,
  icon,
}: {
  tone?: "info" | "warning" | "success" | "error";
  children: ReactNode;
  icon?: LucideIcon;
}) {
  const Icon =
    icon ??
    (tone === "warning"
      ? AlertTriangle
      : tone === "success"
        ? CheckCircle2
        : tone === "error"
          ? XCircle
          : Info);
  return (
    <div className={"note note-" + tone}>
      <Icon size={17} />
      <div>{children}</div>
    </div>
  );
}

export function errorText(error: unknown, t: (k: string) => string) {
  if (error instanceof ApiError) return t(error.message);
  if (error instanceof Error) return t(error.message);
  return t("Something went wrong.");
}

/* Overlays ----------------------------------------------------------------- */

function useEscape(onClose: () => void) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);
}

export function Modal({
  title,
  onClose,
  children,
  footer,
  width = 520,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
}) {
  const t = useT();
  const id = useId();
  useEscape(onClose);
  return createPortal(
    <div className="overlay center" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <section
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        style={{ maxWidth: width }}
      >
        <header>
          <h2 id={id}>{title}</h2>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label={t("Close")}>
            <X />
          </Button>
        </header>
        <div className="modal-body">{children}</div>
        {footer && <footer>{footer}</footer>}
      </section>
    </div>,
    document.body,
  );
}

export function Drawer({
  title,
  subtitle,
  onClose,
  children,
  actions,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  actions?: ReactNode;
}) {
  const t = useT();
  useEscape(onClose);
  return createPortal(
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="drawer" role="dialog" aria-modal="true">
        <header>
          <div>
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <div className="drawer-actions">
            {actions}
            <Button variant="ghost" size="icon" onClick={onClose} aria-label={t("Close")}>
              <X />
            </Button>
          </div>
        </header>
        <div className="drawer-body">{children}</div>
      </aside>
    </div>,
    document.body,
  );
}

export function Confirm({
  title,
  body,
  confirmLabel,
  danger,
  onConfirm,
  onClose,
  requireText,
}: {
  title: string;
  body: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => Promise<unknown> | unknown;
  onClose: () => void;
  requireText?: string;
}) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [typed, setTyped] = useState("");
  return (
    <Modal
      title={title}
      onClose={onClose}
      width={460}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t("Cancel")}
          </Button>
          <Button
            variant={danger ? "danger" : "default"}
            loading={busy}
            disabled={!!requireText && typed !== requireText}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await onConfirm();
                onClose();
              } catch (e) {
                setError(e);
              } finally {
                setBusy(false);
              }
            }}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="stack">
        <div className="muted-text">{body}</div>
        {requireText && (
          <Field label={t("Type {word} to confirm", { word: requireText })}>
            <input value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus />
          </Field>
        )}
        <ErrorNote error={error} />
      </div>
    </Modal>
  );
}

/* Forms -------------------------------------------------------------------- */

export function Field({
  label,
  hint,
  children,
  error,
  className,
}: {
  label: ReactNode;
  hint?: ReactNode;
  children: ReactNode;
  error?: string | null;
  className?: string;
}) {
  return (
    <label className={clsx("field", className)}>
      <span className="field-label">{label}</span>
      {children}
      {error ? <span className="field-error">{error}</span> : hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export function Segmented<T extends string | number>({
  value,
  onChange,
  options,
  ariaLabel,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: ReactNode }[];
  ariaLabel?: string;
}) {
  return (
    <div className="segmented" role="tablist" aria-label={ariaLabel}>
      {options.map((o) => (
        <button
          key={String(o.value)}
          role="tab"
          aria-selected={o.value === value}
          className={o.value === value ? "on" : undefined}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: ReactNode;
  disabled?: boolean;
}) {
  return (
    <label className={clsx("switch", disabled && "disabled")}>
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <i />
      <span>{label}</span>
    </label>
  );
}

export function Pagination({
  page,
  size,
  total,
  onPage,
}: {
  page: number;
  size: number;
  total: number;
  onPage: (p: number) => void;
}) {
  const t = useT();
  const pages = Math.max(1, Math.ceil(total / size));
  if (total <= size) return null;
  return (
    <div className="pagination">
      <span>
        {t("{from}–{to} of {total}", {
          from: (page - 1) * size + 1,
          to: Math.min(total, page * size),
          total,
        })}
      </span>
      <Button
        variant="outline"
        size="icon"
        disabled={page <= 1}
        onClick={() => onPage(page - 1)}
        aria-label={t("Previous page")}
      >
        <ChevronLeft />
      </Button>
      <span>
        {page} / {pages}
      </span>
      <Button
        variant="outline"
        size="icon"
        disabled={page >= pages}
        onClick={() => onPage(page + 1)}
        aria-label={t("Next page")}
      >
        <ChevronRight />
      </Button>
    </div>
  );
}

/* Toasts ------------------------------------------------------------------- */

interface Toast {
  id: number;
  tone: "success" | "error" | "info";
  text: string;
}
const useToasts = create<{ items: Toast[] }>(() => ({ items: [] }));
let toastId = 0;

export function toast(text: string, tone: Toast["tone"] = "success") {
  const id = ++toastId;
  useToasts.setState((s) => ({ items: [...s.items.slice(-3), { id, tone, text }] }));
  setTimeout(
    () => useToasts.setState((s) => ({ items: s.items.filter((x) => x.id !== id) })),
    tone === "error" ? 6000 : 3500,
  );
}

export function Toaster() {
  const items = useToasts((s) => s.items);
  return createPortal(
    <div className="toaster" aria-live="polite">
      {items.map((x) => (
        <div key={x.id} className={"toast toast-" + x.tone}>
          {x.tone === "success" ? (
            <CheckCircle2 size={17} />
          ) : x.tone === "error" ? (
            <XCircle size={17} />
          ) : (
            <Info size={17} />
          )}
          <span>{x.text}</span>
        </div>
      ))}
    </div>,
    document.body,
  );
}

/* Data hooks --------------------------------------------------------------- */

export function useFetch<T>(load: (signal: AbortSignal) => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const loader = useRef(load);
  loader.current = load;
  useEffect(() => {
    const ctrl = new AbortController();
    setLoading(true);
    loader
      .current(ctrl.signal)
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e) => {
        if (!(e instanceof DOMException && e.name === "AbortError")) setError(e);
      })
      .finally(() => !ctrl.signal.aborted && setLoading(false));
    return () => ctrl.abort();
  }, [...deps, tick]);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  return { data, error, loading, reload, setData };
}

/** Runs an action, shows a toast and returns whether it succeeded. */
export function useAction() {
  const t = useT();
  const [busy, setBusy] = useState<string | null>(null);
  const run = useCallback(
    async (key: string, fn: () => Promise<unknown>, success?: string) => {
      setBusy(key);
      try {
        await fn();
        if (success) toast(success);
        return true;
      } catch (e) {
        toast(errorText(e, t), "error");
        return false;
      } finally {
        setBusy(null);
      }
    },
    [t],
  );
  return { busy, run };
}

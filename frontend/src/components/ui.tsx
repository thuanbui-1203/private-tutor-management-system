'use client';
/** Small shared building blocks: loading / empty / error states, money, dates, badges, forms. */
import {
  cloneElement,
  createContext,
  isValidElement,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import type { LucideIcon } from 'lucide-react';
import { ApiError, describeError } from '@/lib/api';
import { formatDate, formatDateTime, formatMoney } from '@/lib/format';

/** A skeleton while data loads; screen readers hear the label. */
export function Loading({ label = 'Đang tải…', lines = 3 }: { label?: string; lines?: number }) {
  return (
    <div className="skeleton-stack" role="status" aria-live="polite">
      <span className="sr-only">{label}</span>
      {Array.from({ length: lines }, (_, i) => (
        <span
          key={i}
          className="skeleton"
          aria-hidden="true"
          style={{ height: i === 0 ? 22 : 14, width: `${[60, 92, 78, 85][i % 4]}%` }}
        />
      ))}
    </div>
  );
}

/** An empty screen that says what to do next. */
export function EmptyState({
  icon: Icon,
  title,
  children,
  action,
}: {
  icon?: LucideIcon;
  title: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="empty-state">
      {Icon && <Icon size={28} aria-hidden="true" />}
      <b>{title}</b>
      {children && <div>{children}</div>}
      {action}
    </div>
  );
}

/** A page's title with an optional line under it and actions on the right. */
export function PageHead({
  title,
  sub,
  children,
}: {
  title: React.ReactNode;
  sub?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      {children && <div className="row">{children}</div>}
    </div>
  );
}

/** A section heading with an icon and an optional link or action. */
export function SectionTitle({
  icon: Icon,
  title,
  id,
  children,
}: {
  icon?: LucideIcon;
  title: string;
  id?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="section-title">
      <h2 id={id}>
        {Icon && <Icon size={20} aria-hidden="true" />}
        {title}
      </h2>
      {children}
    </div>
  );
}

/** Accessible tabs: arrow keys move between tabs (WAI-ARIA tabs pattern). */
export function Tabs<K extends string>({
  label,
  tabs,
  value,
  onChange,
}: {
  label: string;
  tabs: { key: K; label: string; icon?: LucideIcon }[];
  value: K;
  onChange: (key: K) => void;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {tabs.map((t, i) => (
        <button
          key={t.key}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="button"
          role="tab"
          id={`tab-${t.key}`}
          aria-selected={value === t.key}
          aria-controls={`panel-${t.key}`}
          tabIndex={value === t.key ? 0 : -1}
          onClick={() => onChange(t.key)}
          onKeyDown={(e) => {
            const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
            if (!d) return;
            e.preventDefault();
            const next = (i + d + tabs.length) % tabs.length;
            onChange(tabs[next].key);
            refs.current[next]?.focus();
          }}
        >
          {t.icon && <t.icon size={16} aria-hidden="true" />}
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function TabPanel({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <div role="tabpanel" id={`panel-${id}`} aria-labelledby={`tab-${id}`}>
      {children}
    </div>
  );
}

/** A small figure with its label. */
export function Stat({
  label,
  value,
  hint,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
}) {
  return (
    <div className="stat">
      <div className="label">{label}</div>
      <div className="value">{value}</div>
      {hint && <div className="hint">{hint}</div>}
    </div>
  );
}

// ---------------------------------------------------------------- toasts

interface Toast {
  id: number;
  text: string;
  tone: 'info' | 'error';
}
const ToastContext = createContext<(text: string, tone?: Toast['tone']) => void>(() => undefined);

/** Short confirmations ("Đã gửi hóa đơn qua email") that leave by themselves after 5 s. */
export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const show = useCallback((text: string, tone: Toast['tone'] = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 5000);
  }, []);
  return (
    <ToastContext.Provider value={show}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.tone}`}>
            {t.text}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Keyboard behaviour of an aria-modal dialog (WCAG 2.1.2, 2.4.3): focus moves in, Tab and
 * Shift+Tab stay inside, Escape closes, and focus returns to where it was on close.
 */
function useModal(ref: React.RefObject<HTMLDivElement | null>, onClose: () => void) {
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const items = () => [...(ref.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])];
    (items()[0] ?? ref.current)?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const list = items();
      if (list.length === 0) {
        e.preventDefault();
        return;
      }
      const first = list[0];
      const last = list[list.length - 1];
      const inside = ref.current?.contains(document.activeElement);
      if (e.shiftKey && (document.activeElement === first || !inside)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !inside)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      before?.focus();
    };
  }, [ref]);
}

/** A modal dialog: focus moves in and stays inside, Escape closes it. */
export function Dialog({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useModal(ref, onClose);
  return (
    <div className="dialog-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={ref}
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
      >
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="empty">{children}</p>;
}

/** "n kết quả · trang p/q" with previous / next, under a paged list (docs/08 P8). */
export function Pager({
  total,
  page,
  pageSize,
  unit,
  label,
  onPage,
}: {
  total: number;
  page: number;
  pageSize: number;
  /** What is counted: "lớp", "gia sư". */
  unit: string;
  label: string;
  onPage: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <nav className="row" aria-label={label} style={{ marginTop: '0.75rem' }}>
      <span className="muted">
        {total} {unit} · trang {page}/{pages}
      </span>
      <button
        type="button"
        className="btn secondary small"
        disabled={page <= 1}
        onClick={() => onPage(page - 1)}
      >
        Trang trước
      </button>
      <button
        type="button"
        className="btn secondary small"
        disabled={page >= pages}
        onClick={() => onPage(page + 1)}
      >
        Trang sau
      </button>
    </nav>
  );
}

export function ErrorBox({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  if (!error) return null;
  const text = typeof error === 'string' ? error : describeError(error);
  return (
    <div className="alert error" role="alert">
      <span>{text}</span>
      {onRetry && (
        <button type="button" className="link" onClick={onRetry}>
          Thử lại
        </button>
      )}
    </div>
  );
}

export function Notice({
  children,
  tone = 'info',
}: {
  children: React.ReactNode;
  tone?: 'info' | 'success' | 'warning';
}) {
  return (
    <div className={`alert ${tone}`} role="status">
      {children}
    </div>
  );
}

export const Money = ({ value }: { value: number }) => (
  <span className="money">{formatMoney(value)}</span>
);
export const DateText = ({ value }: { value: string | null | undefined }) => (
  <span>{formatDate(value)}</span>
);
export const DateTime = ({ value }: { value: string | null | undefined }) => (
  <span>{formatDateTime(value)}</span>
);

export function Badge({
  children,
  tone = 'neutral',
}: {
  children: React.ReactNode;
  tone?: string;
}) {
  return <span className={`badge ${tone}`}>{children}</span>;
}

/** A submit / action button that is disabled while its action runs (no double submits). */
export function ActionButton({
  onClick,
  children,
  busyLabel = 'Đang xử lý…',
  variant = 'primary',
  disabled,
  type = 'button',
}: {
  onClick?: () => Promise<unknown> | void;
  children: React.ReactNode;
  busyLabel?: string;
  variant?: 'primary' | 'secondary' | 'danger';
  disabled?: boolean;
  type?: 'button' | 'submit';
}) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type={type}
      className={`btn ${variant}`}
      disabled={busy || disabled}
      onClick={
        onClick &&
        (async () => {
          setBusy(true);
          try {
            await onClick();
          } finally {
            setBusy(false);
          }
        })
      }
    >
      {busy ? busyLabel : children}
    </button>
  );
}

/**
 * A labelled form control. The hint is linked with aria-describedby, so the control's
 * accessible name stays exactly the label.
 */
export function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: React.ReactElement<{ id?: string; 'aria-describedby'?: string }>;
  hint?: string;
}) {
  const id = useId();
  const hintId = `${id}-hint`;
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      {isValidElement(children)
        ? cloneElement(children, { id, ...(hint && { 'aria-describedby': hintId }) })
        : children}
      {hint && (
        <span className="hint" id={hintId}>
          {hint}
        </span>
      )}
    </div>
  );
}

/** A confirmation step for destructive actions. */
export function Confirm({
  open,
  title,
  children,
  confirmLabel,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  children: React.ReactNode;
  confirmLabel: string;
  onConfirm: () => Promise<unknown>;
  onCancel: () => void;
}) {
  if (!open) return null;
  return (
    <ConfirmBox title={title} onCancel={onCancel} confirmLabel={confirmLabel} onConfirm={onConfirm}>
      {children}
    </ConfirmBox>
  );
}

function ConfirmBox({
  title,
  children,
  confirmLabel,
  onConfirm,
  onCancel,
}: {
  title: string;
  children: React.ReactNode;
  confirmLabel: string;
  onConfirm: () => Promise<unknown>;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useModal(ref, onCancel);
  return (
    <div className="dialog-backdrop">
      <div
        ref={ref}
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
      >
        <h2>{title}</h2>
        <div>{children}</div>
        <div className="row end">
          <button type="button" className="btn secondary" onClick={onCancel}>
            Không
          </button>
          <ActionButton variant="danger" onClick={onConfirm}>
            {confirmLabel}
          </ActionButton>
        </div>
      </div>
    </div>
  );
}

/** Load data from the API on mount (and on `reload()`), keeping loading / error state. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[] = []) {
  const [state, setState] = useState<{ data?: T; error: unknown; loading: boolean }>({
    error: null,
    loading: true,
  });
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => {
    setState((s) => ({ ...s, error: null, loading: true }));
    setVersion((v) => v + 1);
  }, []);
  const setData = useCallback((data: T) => setState((s) => ({ ...s, data })), []);
  useEffect(() => {
    let current = true;
    load().then(
      (data) => current && setState({ data, error: null, loading: false }),
      (error) => current && setState((s) => ({ ...s, error, loading: false })),
    );
    return () => {
      current = false;
    };
    // `load` is a fresh closure each render; `deps` says when it really changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, ...deps]);
  return { data: state.data, error: state.error, loading: state.loading, reload, setData };
}

/** Renders loading / error / content for a `useLoad` result. */
export function Loaded<T>({
  state,
  children,
}: {
  state: { data: T | undefined; error: unknown; loading: boolean; reload: () => void };
  children: (data: T) => React.ReactNode;
}) {
  if (state.loading && state.data === undefined) return <Loading />;
  if (state.error instanceof ApiError && state.error.kind === 'forbidden') return <NoPermission />;
  if (state.error) return <ErrorBox error={state.error} onRetry={state.reload} />;
  if (state.data === undefined) return <Loading />;
  return <>{children(state.data)}</>;
}

/** Shown in place of content the API refused with 403. */
export function NoPermission() {
  return (
    <div className="card">
      <h2>Bạn không có quyền xem nội dung này</h2>
      <p className="muted">
        Nội dung này dành cho người dùng khác. Hãy liên hệ giáo viên hoặc quản trị viên nếu cần.
      </p>
    </div>
  );
}

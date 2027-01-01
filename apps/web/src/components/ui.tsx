import { tr } from '../lib/i18n';
import { AlertCircle, CheckCircle2, Info, TriangleAlert, X, type LucideIcon } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'danger' | 'ghost';
  size?: 'small' | 'large';
  busy?: boolean;
  icon?: LucideIcon;
};

export function Button({ variant, size, busy, icon: Icon, children, className = '', ...props }: ButtonProps) {
  const iconSize = size === 'small' ? 15 : 16;
  return (
    <button className={`btn ${variant ?? ''} ${size ?? ''} ${!children ? 'icon-only' : ''} ${className}`} disabled={busy || props.disabled} {...props}>
      {busy ? <span className="spinner" style={{ width: 14, height: 14 }} /> : Icon && <Icon size={iconSize} strokeWidth={1.9} />}
      {children}
    </button>
  );
}

export function Spinner({ label = tr('Wird geladen …') }: { label?: string }) {
  return (
    <div className="center">
      <span className="spinner" /> {label}
    </div>
  );
}

const ALERT_ICON = { error: AlertCircle, success: CheckCircle2, info: Info, warning: TriangleAlert };

export function Alert({ kind = 'error', children }: { kind?: 'error' | 'success' | 'info' | 'warning'; children: ReactNode }) {
  if (!children) return null;
  const Icon = ALERT_ICON[kind];
  return (
    <div className={`alert ${kind}`} role={kind === 'error' ? 'alert' : undefined}>
      <Icon size={16} strokeWidth={2} />
      <div>{children}</div>
    </div>
  );
}

export function Badge({ color, plain, children }: { color?: 'green' | 'red' | 'blue' | 'yellow' | 'live'; plain?: boolean; children: ReactNode }) {
  return <span className={`badge ${color ?? ''} ${plain ? 'plain' : ''}`}>{children}</span>;
}

export function Card({ title, actions, children, className = '' }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={`card ${className}`}>
      {(title || actions) && (
        <div className="card-title">
          {typeof title === 'string' ? <h2>{title}</h2> : title}
          {actions && <div className="row">{actions}</div>}
        </div>
      )}
      {children}
    </div>
  );
}

export function Field({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="field">
      <label>{label}</label>
      {children}
      {hint && <span className="hint">{hint}</span>}
    </div>
  );
}

export function Checkbox({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode; disabled?: boolean }) {
  return (
    <label className="checkbox">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

export interface ModalProps {
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  /** So breit wie das Fenster */
  full?: boolean;
}

export function Modal({ title, onClose, children, footer, wide, full }: ModalProps) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Bei verschachtelten Dialogen schliesst Escape nur den obersten
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const all = document.querySelectorAll('.modal-backdrop');
      if (all[all.length - 1] === ref.current) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  // Ausserhalb der Seite, damit kein umgebendes Element das Fenster einschränkt
  return createPortal(
    <div ref={ref} className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${full ? 'full' : wide ? 'wide' : ''}`} role="dialog" aria-modal="true">
        <div className="modal-header">
          <h2>{title}</h2>
          <Button variant="ghost" size="small" icon={X} onClick={onClose} aria-label={tr('Schliessen')} />
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-footer">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

/** Button mit Rückfrage */
export function ConfirmButton({
  onConfirm,
  question = tr('Wirklich löschen?'),
  children = tr('Löschen'),
  icon,
  ...props
}: { onConfirm: () => void | Promise<void>; question?: string; children?: ReactNode; icon?: LucideIcon } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'>) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="danger"
      size="small"
      busy={busy}
      icon={icon}
      {...props}
      onClick={async () => {
        if (!window.confirm(question)) return;
        setBusy(true);
        try {
          await onConfirm();
        } finally {
          setBusy(false);
        }
      }}
    >
      {children}
    </Button>
  );
}

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  variant = 'pill',
}: {
  tabs: { key: T; label: ReactNode }[];
  value: T;
  onChange: (key: T) => void;
  variant?: 'pill' | 'underline';
}) {
  // Die Markierung gleitet zum gewählten Reiter; dafür braucht sie dessen Lage und Breite
  const list = useRef<HTMLDivElement>(null);
  const [mark, setMark] = useState<{ left: number; width: number } | null>(null);
  useLayoutEffect(() => {
    const box = list.current;
    if (!box) return;
    const measure = () => {
      const active = box.querySelector<HTMLElement>('.tab.active');
      const next = active && { left: active.offsetLeft, width: active.offsetWidth };
      setMark((m) => (m?.left === next?.left && m?.width === next?.width ? m : next));
    };
    measure();
    // Schrift geladen, Beschriftung mit anderer Zahl, Fenster schmaler
    const observer = new ResizeObserver(measure);
    for (const tab of box.querySelectorAll('.tab')) observer.observe(tab);
    return () => observer.disconnect();
  }, [value, tabs.length]);

  return (
    <div ref={list} className={`tabs ${variant === 'underline' ? 'underline' : ''}`} role="tablist">
      {mark && <span className="tab-mark" aria-hidden="true" style={{ width: mark.width, transform: `translateX(${mark.left}px)` }} />}
      {tabs.map((t) => (
        <button key={t.key} role="tab" aria-selected={value === t.key} className={`tab ${value === t.key ? 'active' : ''}`} onClick={() => onChange(t.key)}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function Empty({ icon: Icon, title, children }: { icon?: LucideIcon; title?: ReactNode; children?: ReactNode }) {
  return (
    <div className="empty">
      {Icon && (
        <span className="icon-tile">
          <Icon size={20} strokeWidth={1.75} />
        </span>
      )}
      {title && <div className="title">{title}</div>}
      {children && <div>{children}</div>}
    </div>
  );
}

export function Avatar({ name, url, size = 30 }: { name: string; url?: string | null; size?: number }) {
  const style = { width: size, height: size };
  if (url) return <img className="avatar" src={url} alt="" style={style} />;
  const initials = name
    .split(/\s+/)
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
  return (
    <span className="avatar" style={style}>
      {initials}
    </span>
  );
}

export function Progress({ value }: { value: number }) {
  return (
    <div className="progress">
      <div style={{ width: `${Math.max(2, Math.min(100, value))}%` }} />
    </div>
  );
}

export function PageHeader({ title, description, children }: { title: ReactNode; description?: ReactNode; children?: ReactNode }) {
  return (
    <div className="page-header">
      <div>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {children && <div className="row">{children}</div>}
    </div>
  );
}

/** Kurzer Bestätigungstext nach dem Speichern */
export function Saved({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <span className="meta saved-note" style={{ color: 'var(--success)' }}>
      <CheckCircle2 size={15} />{' '}{tr('Gespeichert')}
    </span>
  );
}

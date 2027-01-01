import { tr } from '../lib/i18n';
import { X, type LucideIcon } from 'lucide-react';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useUnsaved } from '../lib/unsaved';
import { useWide } from '../lib/useWide';
import { Button, Modal, type ModalProps } from './ui';

const PanelHost = createContext<{ wide: boolean; host: HTMLElement | null }>({ wide: false, host: null });

/**
 * Arbeitsfläche eines Tools: links die Liste, rechts (auf breiten Bildschirmen) die Spalte für das geöffnete Element.
 * `Panel` zeichnet sich dort hinein; ist zu wenig Platz, wird es zum Fenster.
 */
export function Workspace({ children }: { children: ReactNode }) {
  const wide = useWide();
  const [host, setHost] = useState<HTMLElement | null>(null);
  return (
    <PanelHost.Provider value={{ wide, host }}>
      <div className="workspace">
        <div className="workspace-main">{children}</div>
        {wide && <div className="workspace-panel" ref={setHost} />}
      </div>
    </PanelHost.Provider>
  );
}

/** Details oder Formular zum gewählten Eintrag. `dirty`: es gibt nicht gespeicherte Änderungen */
export function Panel({ dirty = false, onClose, ...props }: ModalProps & { dirty?: boolean }) {
  const { wide, host } = useContext(PanelHost);
  useUnsaved(dirty);
  const close = () => {
    if (!dirty || window.confirm(tr('Änderungen verwerfen?'))) onClose();
  };
  useEffect(() => {
    if (!wide) return;
    const onKey = (e: KeyboardEvent) => {
      // Fenster und Menüs über der Spalte haben Vorrang
      if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('.modal-backdrop, .menu, .drawing-dialog')) close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  if (!wide) return <Modal {...props} onClose={close} />;
  if (!host) return null;
  return createPortal(
    <section className="panel" aria-label={typeof props.title === 'string' ? props.title : undefined}>
      <div className="panel-header">
        <h2>{props.title}</h2>
        <Button variant="ghost" size="small" icon={X} onClick={close} title={tr('Schliessen')} aria-label={tr('Schliessen')} />
      </div>
      <div className="panel-body">{props.children}</div>
      {props.footer && <div className="panel-footer">{props.footer}</div>}
    </section>,
    host,
  );
}

export interface RailItem {
  key: string;
  label: ReactNode;
  count?: number;
  icon?: LucideIcon;
  /** Eingerückt unter dem vorherigen Eintrag */
  nested?: boolean;
}

/** Schmale Spalte links neben einer Liste, z.B. Kategorien. Ist wenig Platz, verschwindet sie (dann gibt es dafür ein Auswahlfeld). */
export function Rail({ label, items, value, onChange }: { label: string; items: RailItem[]; value: string; onChange: (key: string) => void }) {
  return (
    <nav className="rail" aria-label={label}>
      {items.map(({ key, label: text, count, icon: Icon, nested }) => (
        <button key={key} type="button" className={`rail-item ${value === key ? 'active' : ''} ${nested ? 'nested' : ''}`} aria-current={value === key || undefined} onClick={() => onChange(key)}>
          {Icon && <Icon size={15} />}
          <span className="rail-label">{text}</span>
          {count != null && <span className="rail-count">{count}</span>}
        </button>
      ))}
    </nav>
  );
}

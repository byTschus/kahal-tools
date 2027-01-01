import { locale } from '../lib/i18n';
import { useId, useRef, useState, type InputHTMLAttributes, type ReactNode, type Ref } from 'react';

export interface Suggestion {
  key: string;
  label: ReactNode;
  /** Zweite Zeile (grau) */
  sub?: ReactNode;
  /** Vorne, z.B. ein Bild */
  lead?: ReactNode;
  /** Hinten, z.B. zusätzliche Knöpfe (Klicks darauf wählen den Vorschlag nicht aus) */
  extra?: ReactNode;
}

/**
 * Textfeld mit Vorschlägen beim Tippen. Die Vorschläge berechnet der Aufrufer aus dem aktuellen Wert;
 * Pfeiltasten wählen, Enter übernimmt, Escape schliesst.
 */
export function SuggestInput({
  value,
  onChange,
  suggestions,
  onPick,
  openOnFocus,
  ref,
  ...input
}: {
  value: string;
  onChange: (value: string) => void;
  suggestions: Suggestion[];
  onPick: (key: string) => void;
  /** Vorschläge schon beim Hineinklicken zeigen, auch ohne Eingabe */
  openOnFocus?: boolean;
  ref?: Ref<HTMLInputElement>;
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  const box = useRef<HTMLDivElement>(null);
  const shown = open && suggestions.length > 0 && !input.disabled;

  const pick = (key: string) => {
    setOpen(false);
    onPick(key);
  };

  return (
    <div
      className="suggest"
      ref={box}
      // Fokus bleibt in Feld oder Liste: offen lassen, sonst schliessen
      onBlur={(e) => !box.current?.contains(e.relatedTarget as Node) && setOpen(false)}
    >
      <input
        ref={ref}
        type="text"
        autoComplete="off"
        role="combobox"
        aria-expanded={shown}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={shown ? `${listId}-${active}` : undefined}
        {...input}
        value={value}
        onFocus={(e) => {
          if (openOnFocus || value.trim()) setOpen(true);
          input.onFocus?.(e);
        }}
        onChange={(e) => {
          onChange(e.target.value);
          setActive(0);
          setOpen(document.activeElement === e.target);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && shown) {
            e.preventDefault();
            e.stopPropagation();
            setOpen(false);
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (!shown) return setOpen(true);
            setActive((i) => (i + (e.key === 'ArrowDown' ? 1 : -1) + suggestions.length) % suggestions.length);
          } else if (e.key === 'Enter' && shown && suggestions[active]) {
            e.preventDefault();
            pick(suggestions[active].key);
          }
          input.onKeyDown?.(e);
        }}
      />
      {shown && (
        <div className="suggest-list" role="listbox" id={listId}>
          {suggestions.map((s, i) => (
            <div
              key={s.key}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              className={`suggest-item ${i === active ? 'active' : ''}`}
              // mousedown: vor dem Blur des Felds auswählen
              onMouseDown={(e) => {
                if ((e.target as HTMLElement).closest('.suggest-extra')) return;
                e.preventDefault();
                pick(s.key);
              }}
              onMouseEnter={() => setActive(i)}
            >
              {s.lead}
              <span className="suggest-text">
                <span>{s.label}</span>
                {s.sub && <small className="muted">{s.sub}</small>}
              </span>
              {s.extra && <span className="suggest-extra">{s.extra}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Vergleich ohne Gross-/Kleinschreibung und Akzente */
export const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

/** Werte, die die Eingabe enthalten; Anfangstreffer zuerst. Ohne Eingabe alle (für openOnFocus) */
export function matchValues(values: Iterable<string>, query: string, limit = 8): string[] {
  const q = fold(query);
  const unique = [...new Set([...values].map((v) => v.trim()).filter(Boolean))];
  const hits = unique.filter((v) => !q || (fold(v).includes(q) && fold(v) !== q));
  hits.sort((a, b) => Number(fold(b).startsWith(q)) - Number(fold(a).startsWith(q)) || a.localeCompare(b, locale()));
  return hits.slice(0, limit);
}

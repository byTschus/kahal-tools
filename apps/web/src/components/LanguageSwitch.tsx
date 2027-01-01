import { Languages } from 'lucide-react';
import { api, useAction, useApi } from '../lib/api';
import { getLanguage, tr, type Language } from '../lib/i18n';

/** Jede Sprache heisst in ihrer eigenen Sprache, damit man sie immer findet */
export const LANGUAGE_NAMES: Record<Language, string> = { de: 'Deutsch', en: 'English' };

/** Seite in der neuen Sprache laden; ein ?lang=… aus einem Link von Suchmaschinen gilt dann nicht mehr */
function reloadPage() {
  const url = new URL(window.location.href);
  url.searchParams.delete('lang');
  if (url.href === window.location.href) window.location.reload();
  else window.location.replace(url.href);
}

/**
 * Sprache der Oberfläche wählen. Angemeldet gilt die Wahl für die Person, sonst für diesen Browser.
 * nav: Zeile in der Seitenleiste; foot: Text in der Fusszeile
 */
export function LanguageSwitch({ variant = 'foot' }: { variant?: 'nav' | 'foot' }) {
  const { data } = useApi<{ choice: Language | null; automatic: Language }>('/api/language');
  const { run, busy, error } = useAction();
  const label = tr('Sprache');
  return (
    // Ein Klick auf die Auswahl soll die Seitenleiste auf dem Handy nicht schliessen
    <label className={variant === 'nav' ? 'nav-link language-switch' : 'language-switch'} title={error ?? label} onClick={(e) => e.stopPropagation()}>
      <Languages size={variant === 'nav' ? 18 : 15} strokeWidth={1.8} aria-hidden />
      <span className="nav-text">{LANGUAGE_NAMES[getLanguage()]}</span>
      <select
        aria-label={label}
        disabled={busy || !data}
        value={data?.choice ?? 'auto'}
        onChange={(e) => {
          const language = e.target.value === 'auto' ? null : e.target.value;
          void run(async () => {
            await api.put('/api/language', { language });
            reloadPage();
          });
        }}
      >
        <option value="auto">
          {tr('Automatisch')}
          {data ? ` (${LANGUAGE_NAMES[data.automatic]})` : ''}
        </option>
        {Object.entries(LANGUAGE_NAMES).map(([key, name]) => (
          <option key={key} value={key}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}

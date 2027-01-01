import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { setLanguage, type Language } from './lib/i18n';
import './styles.css';

/** Der Server schreibt die Sprache ins HTML (siehe withPageMeta); nur der Entwicklungsserver von Vite tut das nicht. */
async function pageLanguage(): Promise<Language> {
  const given = document.documentElement.dataset.language;
  if (given) return given === 'en' ? 'en' : 'de';
  const res = await fetch(`/api/language${window.location.search}`).catch(() => null);
  const body = res?.ok ? ((await res.json()) as { language: Language }) : null;
  return body?.language === 'en' ? 'en' : 'de';
}

// Zuerst die Sprache, dann die App: tr() wird auch in Konstanten verwendet, die beim Laden der Module entstehen
const language = await pageLanguage();
document.documentElement.lang = language;
// Ohne Übersetzungen (z.B. Netzwerkfehler) erscheint die App auf Deutsch statt gar nicht
const translations = language === 'en' ? await import('./locales/en').then((m) => m.en, () => null) : null;
setLanguage(translations ? language : 'de', translations ?? {});
const { App } = await import('./App');

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);

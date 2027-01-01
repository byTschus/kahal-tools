import { currentLanguage, tr } from './i18n.js';

/**
 * Aussehen der Seiten, die der Server selbst erzeugt (Rechtliches, Defekt melden).
 * Farben, Schrift und Masse wie in der Web-App: apps/web/src/styles.css und components/PublicFrame.tsx.
 */
export const PUBLIC_STYLE = `
  @font-face { font-family: 'Plus Jakarta Sans'; src: url('/fonts/plus-jakarta-sans.woff2') format('woff2'); font-weight: 200 800; font-display: swap; }
  :root { color-scheme: light dark; --bg: #f6f6f3; --card: #fff; --text: #1b1c1a; --text-2: #44463f; --muted: #7a7b72; --accent: #1f6f5c; --accent-text: #175546; --on-accent: #fff; --line: #e5e4de; --field: #fff; --danger: #b9412e; --ok-bg: #e6f2ea; --pad: clamp(24px, 5vw, 96px); font-size: 14.5px; }
  @media (prefers-color-scheme: dark) { :root { --bg: #111311; --card: #181a18; --text: #ecece7; --text-2: #c7c8c1; --muted: #8f9189; --accent: #5cb59b; --accent-text: #8fd3bd; --on-accent: #0d1a16; --line: #2a2d2a; --field: #111311; --danger: #ec7b67; --ok-bg: #19291f; } }
  @media (min-width: 1600px) { :root { font-size: 16.5px; } }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--text); font-family: 'Plus Jakarta Sans', system-ui, -apple-system, 'Segoe UI', sans-serif; font-size: 1.07rem; line-height: 1.7; font-feature-settings: 'cv11', 'ss01'; -webkit-font-smoothing: antialiased; }
  a { color: var(--accent-text); text-decoration: none; }
  a:hover { text-decoration: underline; }
  .public-foot { display: flex; flex-wrap: wrap; gap: 12px 26px; font-size: 0.92rem; line-height: 1.55; }
  .public-foot a { color: var(--muted); }
  .public-foot a:hover { color: var(--text); text-decoration: none; }
  .public-foot a:last-child { margin-left: auto; }
  @media (max-width: 560px) { .public-foot a:last-child { margin-left: 0; } }
`;

export function publicFooter() {
  const lang = currentLanguage();
  const other = lang === 'en' ? { lang: 'de', name: 'Deutsch' } : { lang: 'en', name: 'English' };
  return `<footer class="public-foot"><a href="/">${tr('Startseite')}</a><a href="/login">${tr('Anmelden')}</a><a href="/datenschutz?lang=${lang}">${tr('Datenschutz')}</a><a href="/impressum?lang=${lang}">${tr('Impressum')}</a><a href="https://github.com/byTschus/kahal-tools" target="_blank" rel="noopener noreferrer">GitHub</a><a href="?lang=${other.lang}" hreflang="${other.lang}" lang="${other.lang}">${other.name}</a></footer>`;
}

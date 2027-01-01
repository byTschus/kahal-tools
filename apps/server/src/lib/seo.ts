/**
 * Angaben für Suchmaschinen und geteilte Links. Die Web-App setzt ihren Inhalt erst im Browser;
 * damit Google & Co. trotzdem einen Text zeigen, bekommt jede öffentliche Seite Titel und Beschreibung schon im HTML.
 */

import { LANGUAGES, msg, tr, type Language } from './i18n.js';

const SITE = 'kahal.tools';
const DEFAULT_DESCRIPTION = msg(
  'kahal.tools erstellt YouTube-Livestreams aus dem Gottesdienstplan und macht aus der Predigt automatisch einen Podcast. Verbunden mit Planning Center und ChurchTools. Gratis für Kirchgemeinden, Server in der Schweiz, kein Tracking.',
);

interface PageMeta {
  title: string;
  description: string;
}

/** Öffentliche Seiten der Web-App; alle anderen Pfade sind nur nach der Anmeldung sinnvoll */
const PUBLIC_PAGES: Record<string, PageMeta> = {
  '/': { title: msg('kahal.tools – Livestream und Podcast aus dem Gottesdienstplan'), description: DEFAULT_DESCRIPTION },
  '/login': { title: msg('Anmelden – kahal.tools'), description: DEFAULT_DESCRIPTION },
  '/ueber': {
    title: msg('Über kahal.tools – Werkzeuge für die Gemeinde'),
    description:
      msg('Was kahal.tools ist und kann, was das hebräische Wort „Kahal“ (Versammlung, Gemeinde) bedeutet und wie das Logo Werkzeug und Gemeinde verbindet.'),
  },
};

/** Seiten, die in der Sitemap stehen (die Rechtstexte erzeugt der Server selbst) */
const SITEMAP_PATHS = ['/', '/ueber', '/login', '/datenschutz', '/impressum'];

const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function isPublicPage(path: string) {
  return path in PUBLIC_PAGES;
}

/**
 * index.html mit Sprache, Titel, Beschreibung und Vorschau-Angaben für diese Seite.
 * Suchmaschinen kommen meist aus den USA und sähen nur die englische Seite: Deshalb gibt es jede öffentliche Seite
 * auch unter ?lang=de und ?lang=en (explicit), und hreflang verbindet die Fassungen.
 */
export function withPageMeta(html: string, path: string, appUrl: string, language: Language = 'de', explicit = false): string {
  const page = PUBLIC_PAGES[path];
  const meta = page && { title: tr(page.title, undefined, language), description: tr(page.description, undefined, language) };
  const base = `${appUrl}${path}`;
  const url = explicit ? `${base}?lang=${language}` : base;
  const tags = meta
    ? [
        `<meta name="description" content="${escape(meta.description)}" />`,
        `<link rel="canonical" href="${escape(url)}" />`,
        ...LANGUAGES.map((l) => `<link rel="alternate" hreflang="${l}" href="${escape(`${base}?lang=${l}`)}" />`),
        `<link rel="alternate" hreflang="x-default" href="${escape(base)}" />`,
        `<meta property="og:type" content="website" />`,
        `<meta property="og:site_name" content="${SITE}" />`,
        `<meta property="og:title" content="${escape(meta.title)}" />`,
        `<meta property="og:description" content="${escape(meta.description)}" />`,
        `<meta property="og:url" content="${escape(url)}" />`,
        `<meta property="og:image" content="${escape(`${appUrl}/icon-512.png`)}" />`,
        `<meta property="og:locale" content="${language === 'en' ? 'en_GB' : 'de_CH'}" />`,
        `<meta name="twitter:card" content="summary" />`,
      ]
    : // Seiten hinter der Anmeldung und Login-Links einzelner Gemeinden nicht aufnehmen
      ['<meta name="robots" content="noindex, nofollow" />'];
  // Lesbar auch ohne JavaScript, z.B. für die Prüfung der Startseite durch Google (App beschrieben, Datenschutz verlinkt)
  const noscript = meta
    ? `<noscript><h1>${escape(meta.title)}</h1><p>${escape(meta.description)}</p><p><a href="/datenschutz">${tr('Datenschutz', undefined, language)}</a> <a href="/impressum">${tr('Impressum', undefined, language)}</a></p></noscript>`
    : '';
  return html
    // data-language: Die App muss die Sprache nicht erst erfragen
    .replace(/<html lang="\w+">/, `<html lang="${language}" data-language="${language}">`)
    .replace(/<title>[^<]*<\/title>/, `<title>${escape(meta?.title ?? SITE)}</title>`)
    .replace('</head>', `    ${tags.join('\n    ')}\n  </head>`)
    .replace('</body>', `${noscript}</body>`);
}

export function robotsTxt(appUrl: string) {
  return [
    'User-agent: *',
    'Allow: /$',
    'Allow: /?lang=',
    'Allow: /ueber',
    // Ohne Skripte und Stile sieht eine Suchmaschine nur eine leere Seite
    'Allow: /assets/',
    'Allow: /api/me$',
    'Allow: /login$',
    'Allow: /login?lang=',
    'Allow: /datenschutz',
    'Allow: /impressum',
    'Disallow: /',
    '',
    `Sitemap: ${appUrl}/sitemap.xml`,
    '',
  ].join('\n');
}

export function sitemapXml(appUrl: string) {
  const urls = SITEMAP_PATHS.flatMap((p) => [p, ...LANGUAGES.map((l) => `${p}?lang=${l}`)]).map((p) => `  <url><loc>${escape(`${appUrl}${p}`)}</loc></url>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

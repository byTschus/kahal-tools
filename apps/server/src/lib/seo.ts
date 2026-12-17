/**
 * Angaben für Suchmaschinen und geteilte Links. Die Web-App setzt ihren Inhalt erst im Browser;
 * damit Google & Co. trotzdem einen Text zeigen, bekommt jede öffentliche Seite Titel und Beschreibung schon im HTML.
 */

const SITE = 'kahal.tools';
const DEFAULT_DESCRIPTION =
  'kahal.tools bündelt die Technik rund um den Gottesdienst: Livestreams aus dem Plan erstellen, Predigten als Podcast veröffentlichen, Besucher zählen, Material verwalten, Anleitungen im Wiki und Passwörter teilen. Verbunden mit Planning Center und ChurchTools.';

interface PageMeta {
  title: string;
  description: string;
}

/** Öffentliche Seiten der Web-App; alle anderen Pfade sind nur nach der Anmeldung sinnvoll */
const PUBLIC_PAGES: Record<string, PageMeta> = {
  '/': { title: `${SITE} – Technik-Werkzeuge für Kirchgemeinden`, description: DEFAULT_DESCRIPTION },
  '/login': { title: `Anmelden – ${SITE}`, description: DEFAULT_DESCRIPTION },
  '/ueber': {
    title: `Über ${SITE} – Werkzeuge für die Gemeinde`,
    description:
      'Was kahal.tools ist und kann, was das hebräische Wort „Kahal“ (Versammlung, Gemeinde) bedeutet und wie das Logo Werkzeug und Gemeinde verbindet.',
  },
};

/** Seiten, die in der Sitemap stehen (die Rechtstexte erzeugt der Server selbst) */
const SITEMAP_PATHS = ['/', '/ueber', '/login', '/datenschutz', '/impressum'];

const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function isPublicPage(path: string) {
  return path in PUBLIC_PAGES;
}

/** index.html mit Titel, Beschreibung und Vorschau-Angaben für diese Seite */
export function withPageMeta(html: string, path: string, appUrl: string): string {
  const meta = PUBLIC_PAGES[path];
  const url = `${appUrl}${path === '/' ? '/' : path}`;
  const tags = meta
    ? [
        `<meta name="description" content="${escape(meta.description)}" />`,
        `<link rel="canonical" href="${escape(url)}" />`,
        `<meta property="og:type" content="website" />`,
        `<meta property="og:site_name" content="${SITE}" />`,
        `<meta property="og:title" content="${escape(meta.title)}" />`,
        `<meta property="og:description" content="${escape(meta.description)}" />`,
        `<meta property="og:url" content="${escape(url)}" />`,
        `<meta property="og:image" content="${escape(`${appUrl}/icon-512.png`)}" />`,
        `<meta property="og:locale" content="de_CH" />`,
        `<meta name="twitter:card" content="summary" />`,
      ]
    : // Seiten hinter der Anmeldung und Login-Links einzelner Gemeinden nicht aufnehmen
      ['<meta name="robots" content="noindex, nofollow" />'];
  return html
    .replace(/<title>[^<]*<\/title>/, `<title>${escape(meta?.title ?? SITE)}</title>`)
    .replace('</head>', `    ${tags.join('\n    ')}\n  </head>`);
}

export function robotsTxt(appUrl: string) {
  return [
    'User-agent: *',
    'Allow: /$',
    'Allow: /ueber',
    'Allow: /login$',
    'Allow: /datenschutz',
    'Allow: /impressum',
    'Disallow: /',
    '',
    `Sitemap: ${appUrl}/sitemap.xml`,
    '',
  ].join('\n');
}

export function sitemapXml(appUrl: string) {
  const urls = SITEMAP_PATHS.map((p) => `  <url><loc>${escape(`${appUrl}${p}`)}</loc></url>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

import compression from 'compression';
import cookieParser from 'cookie-parser';
import express, { type NextFunction, type Request, type Response } from 'express';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { loadUser } from './auth/middleware.js';
import { config } from './config.js';
import { prisma } from './db.js';
import { errorHandler, HttpError } from './lib/http.js';
import { currentLanguage, isLanguage, msg, tr } from './lib/i18n.js';
import { rateLimit } from './lib/rateLimit.js';
import { isPublicPage, robotsTxt, sitemapXml, withPageMeta } from './lib/seo.js';
import { authRouter } from './routes/auth.js';
import { embedRouter } from './routes/embed.js';
import { legalRouter } from './routes/legal.js';
import { defectReportRouter } from './routes/defectReport.js';
import { materialRouter } from './routes/material.js';
import { rentalsRouter } from './routes/rentals.js';
import { passwordsRouter } from './routes/passwords.js';
import { wikiRouter } from './routes/wiki.js';
import { publicWikiRouter } from './routes/publicWiki.js';
import { feedsRouter } from './routes/feeds.js';
import { integrationsRouter } from './routes/integrations.js';
import { livestreamsRouter } from './routes/livestreams.js';
import { languageRouter } from './routes/language.js';
import { meRouter } from './routes/me.js';
import { operatorRouter } from './routes/operator.js';
import { planningRouter } from './routes/planning.js';
import { podcastsRouter } from './routes/podcasts.js';
import { settingsRouter } from './routes/settings.js';
import { tenantRouter } from './routes/tenant.js';
import { usersRouter } from './routes/users.js';
import { visitorsRouter } from './routes/visitors.js';
import { workerRouter } from './routes/worker.js';
import { workerServerRouter } from './routes/workerServer.js';
import { useLanguage } from './services/language.js';
import { demoGuard } from './services/demo.js';
import { startScheduler } from './services/scheduler.js';
import './services/podcasts.js';

/** Datenbank-Migrationen beim Start ausführen (Produktion), damit ein "git pull + Neustart" genügt. */
function migrate() {
  const require = createRequire(import.meta.url);
  const cli = require.resolve('prisma/build/index.js');
  const schema = fileURLToPath(new URL('../prisma/schema.prisma', import.meta.url));
  console.log('Datenbank-Migrationen werden ausgeführt …');
  execFileSync(process.execPath, [cli, 'migrate', 'deploy', '--schema', schema], { stdio: 'inherit', env: process.env });
}

if (config.isProduction && config.migrateOnStart) migrate();

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');

/**
 * Content-Security-Policy der App: Skripte nur von hier (und dem YouTube-Player), keine fremden Formulare/Frames.
 * Seiten, die der Server selbst erzeugt (Meldeseite, Einbettung, Rechtliches), setzen eine eigene, strengere Policy.
 */
const APP_CSP = [
  "default-src 'self'",
  "script-src 'self' https://www.youtube.com https://s.ytimg.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "media-src 'self' blob: https:",
  "frame-src https://www.youtube.com https://www.youtube-nocookie.com",
  "connect-src 'self'",
  "font-src 'self' data:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join('; ');

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Content-Security-Policy', APP_CSP);
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  // HTTPS erzwingen (nur in Produktion mit https-Adresse)
  if (config.isProduction && config.appUrl.startsWith('https://')) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  next();
});
// Text (HTML, JS, CSS, JSON) komprimiert senden: die Web-App ist danach etwa einen Drittel so gross
app.use(compression());
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
// Der Worker meldet seine Texte auf Deutsch, für ihn gilt keine Sprache
app.use((req, res, next) => (req.path.startsWith('/api/worker/') ? next() : useLanguage(req, res, next)));

// CSRF-Schutz: schreibende Aufrufe nur von der eigenen Origin (zusätzlich zu SameSite=Lax beim Session-Cookie)
const appOrigin = new URL(config.appUrl).origin;
app.use((req: Request, _res: Response, next: NextFunction) => {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  if (!(req.path.startsWith('/api/') || req.path.startsWith('/auth/')) || req.path.startsWith('/api/worker/')) return next();
  const origin = req.headers.origin;
  const site = req.headers['sec-fetch-site'];
  if ((origin && origin !== appOrigin) || (!origin && site && site !== 'same-origin' && site !== 'none')) {
    throw new HttpError(403, tr('Ungültige Herkunft der Anfrage'));
  }
  next();
});

// Ratenlimits pro IP-Adresse (Schutz vor Durchprobieren und Überlastung)
const FIVE_MIN = 5 * 60_000;
app.use('/auth', rateLimit({ max: 60, windowMs: FIVE_MIN, message: msg('Zu viele Anmeldeversuche. Bitte in ein paar Minuten erneut versuchen.') }));
app.use('/api/public', rateLimit({ max: 600, windowMs: FIVE_MIN }));
app.use(['/melden', '/embed', '/feeds', '/datenschutz', '/impressum'], rateLimit({ max: 300, windowMs: FIVE_MIN }));
app.use('/api/worker', rateLimit({ max: 3000, windowMs: FIVE_MIN }));
app.use('/api', rateLimit({ max: 1500, windowMs: FIVE_MIN }));

app.get('/robots.txt', (_req, res) => void res.type('text/plain').send(robotsTxt(config.appUrl)));
app.get('/sitemap.xml', (_req, res) => void res.type('application/xml').send(sitemapXml(config.appUrl)));

app.get('/api/health', async (_req, res) => {
  await prisma.$queryRaw`SELECT 1`;
  res.json({ ok: true });
});

app.use(workerRouter);
app.use(feedsRouter);
app.use(embedRouter);
app.use(legalRouter);
app.use(defectReportRouter);
app.use(publicWikiRouter);
app.use(operatorRouter);
app.use(loadUser);
app.use(demoGuard);
app.use(authRouter);
app.use(meRouter);
app.use(languageRouter);
app.use(tenantRouter);
app.use(usersRouter);
app.use(planningRouter);
app.use(settingsRouter);
app.use(integrationsRouter);
app.use(livestreamsRouter);
app.use(podcastsRouter);
app.use(visitorsRouter);
app.use(materialRouter);
app.use(rentalsRouter);
app.use(passwordsRouter);
app.use(wikiRouter);
app.use(workerServerRouter);

app.use('/api', (_req, _res, next) => next(new HttpError(404, tr('API-Endpunkt nicht gefunden'))));

// Frontend (gebautes React-App) ausliefern
const webDist = fileURLToPath(new URL('../../web/dist', import.meta.url));
if (existsSync(webDist)) {
  // Dateien unter /assets tragen einen Hash im Namen und ändern sich nie: ein Jahr zwischenspeichern
  app.use('/assets', express.static(`${webDist}/assets`, { index: false, immutable: true, maxAge: '1y' }));
  app.use(express.static(webDist, { index: false, maxAge: '1h' }));
  // Titel und Beschreibung pro Seite für Suchmaschinen und geteilte Links.
  // index.html neu einlesen, sobald ein Build sie ersetzt: sonst zeigt sie auf Dateien, die es nicht mehr gibt (leere Seite)
  let indexCache = { mtime: 0, html: '' };
  const indexHtml = () => {
    const { mtimeMs } = statSync(`${webDist}/index.html`);
    if (mtimeMs !== indexCache.mtime) indexCache = { mtime: mtimeMs, html: readFileSync(`${webDist}/index.html`, 'utf8') };
    return indexCache.html;
  };
  // Frühere Seite, ihr Inhalt steht jetzt auf der Startseite
  app.get('/ueber', (req, res) => res.redirect(301, isLanguage(req.query.lang) ? `/?lang=${req.query.lang}` : '/'));
  app.get(/^\/(?!api\/|auth\/|feeds\/).*/, (req, res) => {
    if (!isPublicPage(req.path)) res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    // Immer neu prüfen, damit nach einem Update sofort die neue Version geladen wird
    // (privat: die Sprache hängt von der Person und ihrem Land ab)
    res.setHeader('Cache-Control', 'private, no-cache');
    res.type('html').send(withPageMeta(indexHtml(), req.path, config.appUrl, currentLanguage(), isLanguage(req.query.lang)));
  });
}

app.use(errorHandler);

app.listen(config.port, () => {
  console.log(`kahal.tools Server läuft auf Port ${config.port} (${config.appUrl})`);
  if (config.runScheduler) startScheduler();
});

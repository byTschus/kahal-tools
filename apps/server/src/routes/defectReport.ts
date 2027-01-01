import { Router, type Request, type Response } from 'express';
import { prisma } from '../db.js';
import { detectImageType, parseMultipart } from '../lib/multipart.js';
import { currentLanguage, msg, tr } from '../lib/i18n.js';
import { createLimiter } from '../lib/rateLimit.js';
import { createDefectReport } from '../services/material.js';
import { chosenLanguage, LANGUAGE_FIELDS, requestedLanguage, usePageLanguage } from '../services/language.js';
import { demoReadOnly } from '../providers/planning/demo.js';
import { isDemo, LIVE_TENANT } from '../services/tenantState.js';

/**
 * Öffentliche Meldeseite für Defekte: /melden/<token> (Gerät als Text beschreiben) und /melden/<token>/<artikel> (direkt, z.B. per QR-Code).
 * Ohne Anmeldung; der zufällige Token verhindert, dass die Seite gefunden wird.
 * Serverseitig gerendert und ohne JavaScript nutzbar. Schutz vor Spam: verstecktes Feld und Begrenzung pro IP.
 */
export const defectReportRouter = Router();
defectReportRouter.use('/melden', (_req, res, next) => {
  res.setHeader('Content-Security-Policy', PAGE_CSP);
  next();
});

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const STATUS_LABEL: Record<string, string> = { ok: '', defect: msg('bereits als defekt gemeldet'), repair: msg('in Reparatur'), retired: msg('ausgemustert') };

/** Max. 10 Meldungen pro Stunde und IP */
const rateLimited = createLimiter({ max: 10, windowMs: 3600_000 });

/** Eigene, strenge Policy: kein JavaScript, Bilder und Formular nur von hier, nicht einbettbar */
const PAGE_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'";

/** Findet die Gemeinde und stellt die Seite auf ihre Sprache (oder die gewählte) um */
async function tenantForToken(req: Request) {
  const token = String(req.params.token);
  if (!/^[A-Za-z0-9_-]{10,40}$/.test(token)) return null;
  const row = await prisma.toolSetting.findFirst({
    where: { tool: 'material', data: { path: '$.reportToken', equals: token }, tenant: LIVE_TENANT },
    include: { tenant: { select: { id: true, name: true, avatarUrl: true, planningProvider: true, ...LANGUAGE_FIELDS } } },
  });
  const data = row?.data as { reportToken?: string; reportEnabled?: boolean } | undefined;
  if (!row || data?.reportToken !== token || data.reportEnabled === false) return null;
  usePageLanguage(row.tenant, requestedLanguage(req) ?? chosenLanguage(req));
  return row.tenant;
}

function page(title: string, churchName: string, content: string) {
  return `<!doctype html>
<html lang="${currentLanguage()}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${esc(title)} – ${esc(churchName)}</title>
<style>
  :root { color-scheme: light dark; --bg: #f6f7f5; --card: #fff; --text: #1d2420; --muted: #5d6a63; --accent: #1f6f5c; --line: #dfe5e1; --field: #fff; --danger: #b42318; --ok-bg: #e7f4ee; }
  @media (prefers-color-scheme: dark) { :root { --bg: #111513; --card: #181d1a; --text: #e8efe9; --muted: #9aa8a0; --accent: #5cb59b; --line: #2a322e; --field: #111513; --danger: #f97066; --ok-bg: #16302a; } }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--text); font: 16px/1.55 system-ui, -apple-system, "Segoe UI", sans-serif; }
  main { max-width: 560px; margin: 0 auto; padding: 32px 16px 56px; }
  .church { color: var(--muted); font-weight: 600; font-size: 0.9rem; }
  h1 { font-size: 1.6rem; line-height: 1.25; margin: 6px 0 18px; }
  .card { background: var(--card); border: 1px solid var(--line); border-radius: 14px; padding: 22px; }
  label { display: block; font-weight: 600; font-size: 0.9rem; margin: 16px 0 6px; }
  label:first-child { margin-top: 0; }
  input, select, textarea { width: 100%; font: inherit; color: var(--text); background: var(--field); border: 1px solid var(--line); border-radius: 9px; padding: 10px 12px; }
  textarea { min-height: 130px; resize: vertical; }
  input[type=file] { padding: 8px; }
  input[type=file]::file-selector-button { font: inherit; font-weight: 600; color: var(--text); background: var(--bg); border: 1px solid var(--line); border-radius: 7px; padding: 6px 12px; margin-right: 10px; cursor: pointer; }
  input:focus, select:focus, textarea:focus { outline: 2px solid var(--accent); outline-offset: 1px; }
  .hint { color: var(--muted); font-size: 0.85rem; margin-top: 4px; }
  button { margin-top: 20px; width: 100%; font: inherit; font-weight: 600; color: #fff; background: var(--accent); border: 0; border-radius: 9px; padding: 12px; cursor: pointer; }
  .article { display: flex; gap: 14px; align-items: center; margin-bottom: 18px; }
  .article img { width: 64px; height: 64px; object-fit: contain; border-radius: 9px; background: #fff; border: 1px solid var(--line); }
  .article b { display: block; }
  .muted { color: var(--muted); font-size: 0.9rem; }
  .error { color: var(--danger); font-weight: 600; margin: 0 0 12px; }
  .ok { background: var(--ok-bg); border-radius: 12px; padding: 18px; }
  .hp { position: absolute; left: -9999px; width: 1px; height: 1px; overflow: hidden; }
  a { color: var(--accent); }
  footer { margin-top: 28px; color: var(--muted); font-size: 0.85rem; display: flex; gap: 16px; }
</style>
</head>
<body>
<main>
<div class="church">${esc(churchName)}</div>
${content}
<footer><span>kahal.tools</span><a href="/datenschutz?lang=${currentLanguage()}">${tr('Datenschutz')}</a><a href="/impressum?lang=${currentLanguage()}">${tr('Impressum')}</a>${currentLanguage() === 'en' ? '<a href="?lang=de" hreflang="de" lang="de">Deutsch</a>' : '<a href="?lang=en" hreflang="en" lang="en">English</a>'}</footer>
</main>
</body>
</html>`;
}

function notFoundPage(res: Response) {
  res.status(404).setHeader('X-Robots-Tag', 'noindex').send(page(tr('Nicht gefunden'), 'kahal.tools', `<h1>${tr('Seite nicht gefunden')}</h1><p class="muted">${tr('Der Link ist ungültig oder nicht mehr aktiv.')}</p>`));
}

interface FormValues {
  item?: string;
  name?: string;
  email?: string;
  phone?: string;
  description?: string;
}

const MAX_PHOTOS = 3;
const MAX_PHOTO_SIZE = 10 * 1024 * 1024;

async function renderForm(req: Request, res: Response, values: FormValues = {}, error?: string, status = 200) {
  const token = String(req.params.token);
  const tenant = await tenantForToken(req);
  if (!tenant) return notFoundPage(res);
  const fixedId = req.params.articleId ? String(req.params.articleId) : undefined;
  // Direkter Link (z.B. QR-Code): Artikel fest vorgegeben; sonst beschreibt die Person das Gerät selbst
  const fixed = fixedId
    ? await prisma.article.findFirst({
        where: { id: fixedId, tenantId: tenant.id, status: { not: 'retired' } },
        select: { id: true, name: true, brand: true, model: true, imageUrl: true, status: true, group: { select: { name: true } } },
      })
    : null;
  if (fixedId && !fixed) return notFoundPage(res);
  // Gespeicherte Bilder sind nur angemeldet abrufbar – hier über die Meldeseite ausliefern
  const imageSrc = (a: { id: string; imageUrl: string | null }) =>
    a.imageUrl?.startsWith('/api/material/files/') ? `/melden/${encodeURIComponent(token)}/bild/${a.id}` : a.imageUrl;

  const articleField = fixed
    ? `<div class="article">${fixed.imageUrl ? `<img src="${esc(imageSrc(fixed)!)}" alt="" referrerpolicy="no-referrer">` : ''}<div><b>${esc(fixed.name)}</b><span class="muted">${esc(
        [[fixed.brand, fixed.model].filter(Boolean).join(' '), fixed.group && tr('Teil von {name}', { name: fixed.group.name })].filter(Boolean).join(' · '),
      )}</span>${STATUS_LABEL[fixed.status] ? `<div class="muted">${esc(tr('Hinweis: {status}', { status: tr(STATUS_LABEL[fixed.status]) }))}</div>` : ''}</div></div>`
    : `<label for="item">${tr('Welches Gerät ist betroffen?')}</label>
<input id="item" name="item" required maxlength="255" placeholder="${esc(tr('z.B. Funkmikrofon 2 im Saal'))}" value="${esc(values.item ?? '')}">`;

  res.status(status);
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Cache-Control', 'no-store');
  res.send(
    page(
      tr('Defekt melden'),
      tenant.name,
      `<h1>${tr('Defekt melden')}</h1>
<form class="card" method="post" enctype="multipart/form-data">
${error ? `<p class="error">${esc(error)}</p>` : ''}
${articleField}
<label for="description">${tr('Was ist defekt?')}</label>
<textarea id="description" name="description" required maxlength="5000" placeholder="${esc(tr('z.B. Mikrofon knackt beim Bewegen des Kabels'))}">${esc(values.description ?? '')}</textarea>
<label for="photos">${tr('Fotos (optional)')}</label>
<input id="photos" name="photos" type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" multiple>
<div class="hint">${tr('Bis zu {n} Fotos, je höchstens {size} MB.', { n: MAX_PHOTOS, size: MAX_PHOTO_SIZE / 1024 / 1024 })}${error ? ` ${tr('Bitte Fotos erneut auswählen.')}` : ''}</div>
<label for="name">${tr('Dein Name')}</label>
<input id="name" name="name" required maxlength="190" autocomplete="name" value="${esc(values.name ?? '')}">
<label for="email">${tr('Deine E-Mail (optional)')}</label>
<input id="email" name="email" type="email" maxlength="190" autocomplete="email" value="${esc(values.email ?? '')}">
<label for="phone">${tr('Deine Telefonnummer (optional)')}</label>
<input id="phone" name="phone" type="tel" maxlength="30" autocomplete="tel" value="${esc(values.phone ?? '')}">
<div class="hint">${tr('Für Rückfragen. Die Meldung geht an die Verantwortlichen der Gemeinde.')}</div>
<div class="hp" aria-hidden="true"><label for="website">${tr('Webseite')}</label><input id="website" name="website" tabindex="-1" autocomplete="off"></div>
<button type="submit">${tr('Meldung senden')}</button>
</form>`,
    ),
  );
}

/** Bild eines Artikels für die Meldeseite */
defectReportRouter.get('/melden/:token/bild/:articleId', async (req, res) => {
  const tenant = await tenantForToken(req);
  const article = tenant ? await prisma.article.findFirst({ where: { id: String(req.params.articleId), tenantId: tenant.id }, select: { imageUrl: true } }) : null;
  const fileId = article?.imageUrl?.startsWith('/api/material/files/') ? article.imageUrl.slice('/api/material/files/'.length) : null;
  const file = fileId ? await prisma.articleFile.findFirst({ where: { id: fileId, tenantId: tenant!.id, kind: 'image' } }) : null;
  if (!file) return void res.status(404).end();
  res.setHeader('Content-Type', file.mimeType);
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.send(Buffer.from(file.data));
});

defectReportRouter.get(['/melden/:token', '/melden/:token/:articleId'], (req, res) => renderForm(req, res));

defectReportRouter.post(['/melden/:token', '/melden/:token/:articleId'], async (req, res) => {
  const tenant = await tenantForToken(req);
  if (!tenant) return notFoundPage(res);
  if (isDemo(tenant)) {
    req.resume();
    return renderForm(req, res, {}, demoReadOnly().message, 403);
  }
  // Vor dem Einlesen der Fotos prüfen, damit niemand massenhaft Uploads schicken kann
  if (rateLimited(req.ip ?? 'unknown')) {
    req.resume();
    return renderForm(req, res, {}, tr('Zu viele Meldungen in kurzer Zeit. Bitte später nochmals versuchen.'), 429);
  }
  if (!req.is('multipart/form-data')) return renderForm(req, res, {}, tr('Das Formular konnte nicht gelesen werden. Bitte erneut versuchen.'), 400);
  const { fields, files, error } = await parseMultipart(req, { maxFiles: MAX_PHOTOS, maxFileSize: MAX_PHOTO_SIZE });
  const fixedId = req.params.articleId ? String(req.params.articleId) : null;
  const values: FormValues = {
    item: String(fields.item ?? '').trim().slice(0, 255),
    name: String(fields.name ?? '').trim().slice(0, 190),
    email: String(fields.email ?? '').trim().slice(0, 190),
    phone: String(fields.phone ?? '').trim().slice(0, 30),
    description: String(fields.description ?? '').trim().slice(0, 5000),
  };
  const done = () =>
    res.send(
      page(
        tr('Danke'),
        tenant.name,
        `<h1>${tr('Danke für deine Meldung')}</h1><div class="ok">${tr('Die Verantwortlichen wurden informiert und kümmern sich darum.')}</div><p><a href="/melden/${esc(String(req.params.token))}?lang=${currentLanguage()}">${tr('Weiteren Defekt melden')}</a></p>`,
      ),
    );
  // Verstecktes Feld ausgefüllt: vermutlich ein Bot – so tun, als hätte es geklappt
  if (fields.website) return done();
  const fail = (message: string) => renderForm(req, res, values, message, 400);
  if (error) return fail(error);
  if (!fixedId && values.item!.length < 2) return fail(tr('Bitte angeben, welches Gerät betroffen ist.'));
  if (values.description!.length < 3) return fail(tr('Bitte den Defekt kurz beschreiben.'));
  if (!values.name) return fail(tr('Bitte deinen Namen angeben.'));
  if (values.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) return fail(tr('Die E-Mail-Adresse ist ungültig.'));
  if (values.phone && !/^\+?[0-9 ()/.-]{6,30}$/.test(values.phone)) return fail(tr('Die Telefonnummer ist ungültig.'));
  // Nur echte Bilder annehmen (Typ anhand des Inhalts, nicht der Angabe des Browsers)
  const photos = [];
  for (const f of files) {
    const type = detectImageType(f.data);
    if (!type) return fail(tr('„{name}“ ist kein unterstütztes Foto (JPEG, PNG, WebP oder HEIC).', { name: f.fileName }));
    photos.push({ fileName: f.fileName, mimeType: type, data: f.data });
  }
  let articleId: string | null = null;
  if (fixedId) {
    const article = await prisma.article.findFirst({ where: { id: fixedId, tenantId: tenant.id, status: { not: 'retired' } }, select: { id: true } });
    if (!article) return notFoundPage(res);
    articleId = article.id;
  }
  await createDefectReport(tenant.id, articleId, {
    reporterName: values.name,
    reporterEmail: values.email || null,
    reporterPhone: values.phone || null,
    description: values.description!,
    itemText: articleId ? null : values.item!,
    photos,
  });
  done();
});

import express, { Router, type Request, type Response } from 'express';
import { prisma } from '../db.js';
import { createLimiter } from '../lib/rateLimit.js';
import { createDefectReport } from '../services/material.js';

/**
 * Öffentliche Meldeseite für Defekte: /melden/<token> (Artikel auswählen) und /melden/<token>/<artikel> (direkt, z.B. per QR-Code).
 * Ohne Anmeldung; der zufällige Token verhindert, dass die Seite gefunden wird.
 * Serverseitig gerendert und ohne JavaScript nutzbar. Schutz vor Spam: verstecktes Feld und Begrenzung pro IP.
 */
export const defectReportRouter = Router();
defectReportRouter.use('/melden', (_req, res, next) => {
  res.setHeader('Content-Security-Policy', PAGE_CSP);
  next();
});

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const STATUS_LABEL: Record<string, string> = { ok: '', defect: 'bereits als defekt gemeldet', repair: 'in Reparatur', retired: 'ausgemustert' };

/** Max. 10 Meldungen pro Stunde und IP */
const rateLimited = createLimiter({ max: 10, windowMs: 3600_000 });

/** Eigene, strenge Policy: kein JavaScript, Bilder und Formular nur von hier, nicht einbettbar */
const PAGE_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'";

async function tenantForToken(token: string) {
  if (!/^[A-Za-z0-9_-]{10,40}$/.test(token)) return null;
  const row = await prisma.toolSetting.findFirst({
    where: { tool: 'material', data: { path: '$.reportToken', equals: token } },
    include: { tenant: { select: { id: true, name: true, avatarUrl: true } } },
  });
  const data = row?.data as { reportToken?: string; reportEnabled?: boolean } | undefined;
  if (!row || data?.reportToken !== token || data.reportEnabled === false) return null;
  return row.tenant;
}

function page(title: string, churchName: string, content: string) {
  return `<!doctype html>
<html lang="de">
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
<footer><span>kahal.tools</span><a href="/datenschutz">Datenschutz</a><a href="/impressum">Impressum</a></footer>
</main>
</body>
</html>`;
}

function notFoundPage(res: Response) {
  res.status(404).setHeader('X-Robots-Tag', 'noindex').send(page('Nicht gefunden', 'kahal.tools', '<h1>Seite nicht gefunden</h1><p class="muted">Der Link ist ungültig oder nicht mehr aktiv.</p>'));
}

interface FormValues {
  articleId?: string;
  name?: string;
  email?: string;
  description?: string;
}

async function renderForm(req: Request, res: Response, values: FormValues = {}, error?: string) {
  const token = String(req.params.token);
  const tenant = await tenantForToken(token);
  if (!tenant) return notFoundPage(res);
  const fixedId = req.params.articleId ? String(req.params.articleId) : undefined;
  const articles = await prisma.article.findMany({
    // Auswahl: nur Hauptartikel (Bestandteile gehören dazu); direkter Link: auch ein Bestandteil
    where: { tenantId: tenant.id, status: { not: 'retired' }, ...(fixedId ? { id: fixedId } : { parentId: null }) },
    select: { id: true, name: true, brand: true, model: true, category: true, subcategory: true, location: true, inventoryNumber: true, imageUrl: true, status: true },
    orderBy: [{ category: 'asc' }, { subcategory: 'asc' }, { name: 'asc' }],
  });
  if (fixedId && !articles.length) return notFoundPage(res);
  const fixed = fixedId ? articles[0] : undefined;
  // Gespeicherte Bilder sind nur angemeldet abrufbar – hier über die Meldeseite ausliefern
  const imageSrc = (a: { id: string; imageUrl: string | null }) =>
    a.imageUrl?.startsWith('/api/material/files/') ? `/melden/${encodeURIComponent(token)}/bild/${a.id}` : a.imageUrl;

  const label = (a: (typeof articles)[number]) =>
    [a.name, a.location ? `(${a.location})` : '', a.inventoryNumber ? `#${a.inventoryNumber}` : ''].filter(Boolean).join(' ');
  const groups = new Map<string, typeof articles>();
  // Gruppen in der Auswahl: "Kategorie › Unterkategorie"
  const groupOf = (a: (typeof articles)[number]) => (a.category ? [a.category, a.subcategory].filter(Boolean).join(' › ') : 'Ohne Kategorie');
  for (const a of articles) groups.set(groupOf(a), [...(groups.get(groupOf(a)) ?? []), a]);

  const articleField = fixed
    ? `<div class="article">${fixed.imageUrl ? `<img src="${esc(imageSrc(fixed)!)}" alt="" referrerpolicy="no-referrer">` : ''}<div><b>${esc(fixed.name)}</b><span class="muted">${esc(
        [[fixed.brand, fixed.model].filter(Boolean).join(' '), fixed.location].filter(Boolean).join(' · '),
      )}</span>${STATUS_LABEL[fixed.status] ? `<div class="muted">Hinweis: ${esc(STATUS_LABEL[fixed.status])}</div>` : ''}</div></div>
<input type="hidden" name="articleId" value="${esc(fixed.id)}">`
    : `<label for="articleId">Welcher Artikel ist defekt?</label>
<select id="articleId" name="articleId" required>
<option value="">– bitte wählen –</option>
${[...groups]
  .map(
    ([cat, list]) =>
      `<optgroup label="${esc(cat)}">${list
        .map((a) => `<option value="${esc(a.id)}"${values.articleId === a.id ? ' selected' : ''}>${esc(label(a))}${STATUS_LABEL[a.status] ? ` – ${esc(STATUS_LABEL[a.status])}` : ''}</option>`)
        .join('')}</optgroup>`,
  )
  .join('\n')}
</select>`;

  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Cache-Control', 'no-store');
  res.send(
    page(
      'Defekt melden',
      tenant.name,
      `<h1>Defekt melden</h1>
<form class="card" method="post">
${error ? `<p class="error">${esc(error)}</p>` : ''}
${articleField}
<label for="description">Was ist defekt?</label>
<textarea id="description" name="description" required maxlength="5000" placeholder="z.B. Mikrofon knackt beim Bewegen des Kabels">${esc(values.description ?? '')}</textarea>
<label for="name">Dein Name</label>
<input id="name" name="name" required maxlength="190" autocomplete="name" value="${esc(values.name ?? '')}">
<label for="email">Deine E-Mail (optional)</label>
<input id="email" name="email" type="email" maxlength="190" autocomplete="email" value="${esc(values.email ?? '')}">
<div class="hint">Für Rückfragen. Die Meldung geht an die Verantwortlichen der Gemeinde.</div>
<div class="hp" aria-hidden="true"><label for="website">Webseite</label><input id="website" name="website" tabindex="-1" autocomplete="off"></div>
<button type="submit">Meldung senden</button>
</form>`,
    ),
  );
}

/** Bild eines Artikels für die Meldeseite */
defectReportRouter.get('/melden/:token/bild/:articleId', async (req, res) => {
  const tenant = await tenantForToken(String(req.params.token));
  const article = tenant ? await prisma.article.findFirst({ where: { id: String(req.params.articleId), tenantId: tenant.id }, select: { imageUrl: true } }) : null;
  const fileId = article?.imageUrl?.startsWith('/api/material/files/') ? article.imageUrl.slice('/api/material/files/'.length) : null;
  const file = fileId ? await prisma.articleFile.findFirst({ where: { id: fileId, tenantId: tenant!.id, kind: 'image' } }) : null;
  if (!file) return void res.status(404).end();
  res.setHeader('Content-Type', file.mimeType);
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.send(Buffer.from(file.data));
});

defectReportRouter.get(['/melden/:token', '/melden/:token/:articleId'], (req, res) => renderForm(req, res));

defectReportRouter.post(['/melden/:token', '/melden/:token/:articleId'], express.urlencoded({ extended: false, limit: '20kb' }), async (req, res) => {
  const tenant = await tenantForToken(String(req.params.token));
  if (!tenant) return notFoundPage(res);
  const body = (req.body ?? {}) as Record<string, string>;
  const values: FormValues = {
    articleId: String(req.params.articleId ?? body.articleId ?? '').trim(),
    name: String(body.name ?? '').trim().slice(0, 190),
    email: String(body.email ?? '').trim().slice(0, 190),
    description: String(body.description ?? '').trim().slice(0, 5000),
  };
  const done = () =>
    res.send(
      page(
        'Danke',
        tenant.name,
        `<h1>Danke für deine Meldung</h1><div class="ok">Die Verantwortlichen wurden informiert und kümmern sich darum.</div><p><a href="/melden/${esc(String(req.params.token))}">Weiteren Defekt melden</a></p>`,
      ),
    );
  // Verstecktes Feld ausgefüllt: vermutlich ein Bot – so tun, als hätte es geklappt
  if (body.website) return done();
  if (rateLimited(req.ip ?? 'unknown')) return renderForm(req, res, values, 'Zu viele Meldungen in kurzer Zeit. Bitte später nochmals versuchen.');
  if (!values.articleId) return renderForm(req, res, values, 'Bitte den Artikel auswählen.');
  if ((values.description ?? '').length < 3) return renderForm(req, res, values, 'Bitte den Defekt kurz beschreiben.');
  if (!values.name) return renderForm(req, res, values, 'Bitte deinen Namen angeben.');
  if (values.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) return renderForm(req, res, values, 'Die E-Mail-Adresse ist ungültig.');
  const article = await prisma.article.findFirst({ where: { id: values.articleId, tenantId: tenant.id, status: { not: 'retired' } }, select: { id: true } });
  if (!article) return renderForm(req, res, { ...values, articleId: '' }, 'Bitte den Artikel auswählen.');
  await createDefectReport(tenant.id, article.id, { reporterName: values.name!, reporterEmail: values.email || null, description: values.description! });
  done();
});

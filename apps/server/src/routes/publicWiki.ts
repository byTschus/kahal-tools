import { tr } from '../lib/i18n.js';
import { Router } from 'express';
import { prisma } from '../db.js';
import { notFound } from '../lib/http.js';
import { WIKI_INLINE_TYPES } from '../services/wikiFiles.js';
import { LIVE_TENANT } from '../services/tenantState.js';

/**
 * Öffentlich geteilte Wiki-Seiten: lesen ohne Anmeldung, nur mit dem Schlüssel aus dem Link.
 * Gezeigt wird immer die aktuelle Fassung; Dateien nur, wenn sie zu dieser Seite gehören.
 */
export const publicWikiRouter = Router();

publicWikiRouter.use('/api/public/wiki', (_req, res, next) => {
  // Nicht in Suchmaschinen und nicht in Zwischenspeichern unterwegs: ein gesperrter Link soll sofort nicht mehr gehen
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});

const TOKEN = /^[A-Za-z0-9_-]{20,64}$/;

async function sharedPage(token: string) {
  if (!TOKEN.test(token)) throw notFound(tr('Seite'));
  const page = await prisma.wikiPage.findFirst({
    where: { shareToken: token, tenant: LIVE_TENANT },
    select: { id: true, title: true, content: true, editedAt: true, tenant: { select: { name: true } }, files: { select: { id: true, fileName: true, size: true }, orderBy: { createdAt: 'asc' } } },
  });
  if (!page) throw notFound(tr('Seite'));
  return page;
}

publicWikiRouter.get('/api/public/wiki/:token', async (req, res) => {
  const page = await sharedPage(String(req.params.token));
  const attachments = page.files.filter((f) => !page.content.includes(`/api/wiki/files/${f.id}`) && !f.fileName.endsWith('.excalidraw.png'));
  res.json({ title: page.title, content: page.content, editedAt: page.editedAt, tenantName: page.tenant.name, attachments });
});

publicWikiRouter.get('/api/public/wiki/:token/files/:fileId', async (req, res) => {
  const page = await sharedPage(String(req.params.token));
  const file = await prisma.wikiFile.findFirst({ where: { id: String(req.params.fileId), pageId: page.id } });
  if (!file) throw notFound(tr('Datei'));
  const inline = WIKI_INLINE_TYPES.includes(file.mimeType) && !req.query.download;
  res.setHeader('Content-Type', WIKI_INLINE_TYPES.includes(file.mimeType) ? file.mimeType : 'application/octet-stream');
  if (file.mimeType === 'application/pdf') res.removeHeader('Content-Security-Policy');
  res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(file.fileName)}`);
  res.send(Buffer.from(file.data));
});

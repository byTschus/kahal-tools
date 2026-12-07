import express, { Router } from 'express';
import type { Article, Prisma } from '@prisma/client';
import { z } from 'zod';
import { requirePerm, tid } from '../auth/middleware.js';
import { prisma } from '../db.js';
import { HttpError, notFound } from '../lib/http.js';
import { fetchImage, readProductMeta } from '../lib/productMeta.js';
import { can } from '../permissions.js';
import { createDefectReport, ensureReportToken, reportRecipients, reportUrl } from '../services/material.js';

/** Material-Verwaltung: Artikel, Quittungen, Defektmeldungen */
export const materialRouter = Router();

const STATUS = ['ok', 'defect', 'repair', 'retired'] as const;
const MAX_FILE = 10 * 1024 * 1024;
const FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic'];

const num = (v: Prisma.Decimal | null) => (v == null ? null : Number(v));
const toJson = (a: Article) => ({ ...a, purchasePrice: num(a.purchasePrice), newPrice: num(a.newPrice) });

/** Adresse eines gespeicherten Bildes (Datei des Artikels) */
export const IMAGE_PREFIX = '/api/material/files/';

/**
 * Externes Bild herunterladen und beim Artikel speichern (ersetzt ein früheres). Klappt das nicht, bleibt die externe Adresse.
 * Nicht mehr verwendete gespeicherte Bilder werden gelöscht.
 */
async function storeImage(article: Article, userId: string): Promise<Article> {
  const url = article.imageUrl ?? '';
  const keepId = url.startsWith(IMAGE_PREFIX) ? url.slice(IMAGE_PREFIX.length) : null;
  if (/^https?:\/\//i.test(url)) {
    try {
      const img = await fetchImage(url);
      const file = await prisma.articleFile.create({
        data: { tenantId: article.tenantId, articleId: article.id, kind: 'image', fileName: 'Bild', mimeType: img.contentType, size: img.data.length, data: new Uint8Array(img.data), createdById: userId },
        select: { id: true },
      });
      await prisma.articleFile.deleteMany({ where: { articleId: article.id, kind: 'image', id: { not: file.id } } });
      return prisma.article.update({ where: { id: article.id }, data: { imageUrl: `${IMAGE_PREFIX}${file.id}` } });
    } catch (err) {
      console.warn(`[material] Bild ${url} konnte nicht gespeichert werden:`, err instanceof Error ? err.message : err);
      return article;
    }
  }
  await prisma.articleFile.deleteMany({ where: { articleId: article.id, kind: 'image', ...(keepId ? { id: { not: keepId } } : {}) } });
  return article;
}

async function findArticle(tenantId: string, id: string) {
  const article = await prisma.article.findFirst({ where: { id, tenantId } });
  if (!article) throw notFound('Artikel');
  return article;
}

// ----- Artikel -----

materialRouter.get('/api/material/articles', requirePerm('material', 'view'), async (req, res) => {
  const tenantId = tid(req);
  const articles = await prisma.article.findMany({
    where: { tenantId },
    orderBy: [{ category: 'asc' }, { name: 'asc' }],
    include: { _count: { select: { files: { where: { kind: { not: 'image' } } }, reports: { where: { status: { not: 'resolved' } } } } } },
  });
  res.json(articles.map(({ _count, ...a }) => ({ ...toJson(a), fileCount: _count.files, openReports: _count.reports })));
});

materialRouter.get('/api/material/articles/:id', requirePerm('material', 'view'), async (req, res) => {
  const tenantId = tid(req);
  const article = await findArticle(tenantId, String(req.params.id));
  const [files, reports, token] = await Promise.all([
    prisma.articleFile.findMany({ where: { articleId: article.id, kind: { not: 'image' } }, select: { id: true, kind: true, fileName: true, mimeType: true, size: true, createdAt: true }, orderBy: { createdAt: 'asc' } }),
    prisma.defectReport.findMany({ where: { articleId: article.id }, orderBy: { createdAt: 'desc' } }),
    ensureReportToken(tenantId),
  ]);
  res.json({ ...toJson(article), files, reports, reportUrl: reportUrl(token, article.id) });
});

const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);
const optDate = z
  .string()
  .nullish()
  .transform((v, ctx) => {
    if (!v) return null;
    const d = new Date(v);
    if (isNaN(d.getTime())) {
      ctx.addIssue({ code: 'custom', message: 'Ungültiges Datum' });
      return z.NEVER;
    }
    return d;
  });
const optPrice = z.coerce.number().min(0).max(99_999_999).nullish().transform((v) => (v == null || isNaN(v) ? null : v));

const articleSchema = z.object({
  name: z.string().trim().min(1, 'Name fehlt').max(255),
  brand: optText(190),
  model: optText(190),
  category: optText(190),
  description: optText(20_000),
  imageUrl: optText(2000),
  productUrl: optText(2000),
  serialNumber: optText(190),
  inventoryNumber: optText(190),
  location: optText(190),
  quantity: z.coerce.number().int().min(0).max(100_000).default(1),
  purchaseDate: optDate,
  purchasePrice: optPrice,
  newPrice: optPrice,
  currency: z.string().trim().max(8).default('CHF').transform((v) => v.toUpperCase() || 'CHF'),
  warrantyUntil: optDate,
  status: z.enum(STATUS).default('ok'),
  notes: optText(20_000),
});

materialRouter.post('/api/material/articles', requirePerm('material', 'create'), async (req, res) => {
  const body = articleSchema.parse(req.body);
  const article = await prisma.article.create({ data: { ...body, tenantId: tid(req), createdById: req.user!.id } });
  res.status(201).json(toJson(await storeImage(article, req.user!.id)));
});

materialRouter.patch('/api/material/articles/:id', requirePerm('material', 'edit'), async (req, res) => {
  const body = articleSchema.partial().parse(req.body);
  const article = await findArticle(tid(req), String(req.params.id));
  const updated = await prisma.article.update({ where: { id: article.id }, data: body });
  res.json(toJson(body.imageUrl !== undefined && body.imageUrl !== article.imageUrl ? await storeImage(updated, req.user!.id) : updated));
});

materialRouter.delete('/api/material/articles/:id', requirePerm('material', 'delete'), async (req, res) => {
  const article = await findArticle(tid(req), String(req.params.id));
  await prisma.article.delete({ where: { id: article.id } });
  res.json({ ok: true });
});

/** Angaben aus einem Shop-/Hersteller-Link lesen (Name, Bild, Beschreibung, Kategorie, Preis …) */
materialRouter.post('/api/material/metadata', requirePerm('material', 'view'), async (req, res) => {
  if (!can(req.perms!, 'material', 'create') && !can(req.perms!, 'material', 'edit')) throw new HttpError(403, 'Keine Berechtigung für diese Aktion');
  const { url } = z.object({ url: z.string().trim().min(1, 'Adresse fehlt').max(2000) }).parse(req.body);
  res.json(await readProductMeta(/^https?:\/\//i.test(url) ? url : `https://${url}`));
});

/** Externes Bild für die Vorschau über den Server laden (Bild-CDNs sperren Abrufe aus dem Browser oft) */
materialRouter.get('/api/material/image', requirePerm('material', 'view'), async (req, res) => {
  const img = await fetchImage(String(req.query.url ?? ''));
  res.setHeader('Content-Type', img.contentType);
  res.setHeader('Cache-Control', 'private, max-age=600');
  res.send(img.data);
});

// ----- Dateien (Quittungen) -----

materialRouter.put(
  '/api/material/articles/:id/files',
  requirePerm('material', 'edit'),
  express.raw({ type: () => true, limit: '11mb' }),
  async (req, res) => {
    const tenantId = tid(req);
    const article = await findArticle(tenantId, String(req.params.id));
    const data = req.body as Buffer;
    const mimeType = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
    if (!Buffer.isBuffer(data) || !data.length) throw new HttpError(400, 'Die Datei ist leer');
    if (data.length > MAX_FILE) throw new HttpError(400, 'Die Datei ist grösser als 10 MB');
    if (!FILE_TYPES.includes(mimeType)) throw new HttpError(400, 'Erlaubt sind PDF, JPG, PNG, WebP und HEIC');
    const fileName = String(req.query.name ?? 'Quittung').replace(/[\\/\r\n"]/g, '_').slice(0, 200) || 'Quittung';
    const kind = req.query.kind === 'other' ? 'other' : 'receipt';
    const file = await prisma.articleFile.create({
      data: { tenantId, articleId: article.id, kind, fileName, mimeType, size: data.length, data: new Uint8Array(data), createdById: req.user!.id },
      select: { id: true, kind: true, fileName: true, mimeType: true, size: true, createdAt: true },
    });
    res.status(201).json(file);
  },
);

materialRouter.get('/api/material/files/:id', requirePerm('material', 'view'), async (req, res) => {
  const file = await prisma.articleFile.findFirst({ where: { id: String(req.params.id), tenantId: tid(req) } });
  if (!file) throw notFound('Datei');
  res.setHeader('Content-Type', file.mimeType);
  res.setHeader('Content-Length', String(file.size));
  res.setHeader('Content-Disposition', `${req.query.download ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(file.fileName)}`);
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.send(Buffer.from(file.data));
});

materialRouter.delete('/api/material/files/:id', requirePerm('material', 'edit'), async (req, res) => {
  const { count } = await prisma.articleFile.deleteMany({ where: { id: String(req.params.id), tenantId: tid(req) } });
  if (!count) throw notFound('Datei');
  res.json({ ok: true });
});

// ----- Defektmeldungen -----

materialRouter.get('/api/material/reports', requirePerm('material', 'view'), async (req, res) => {
  const reports = await prisma.defectReport.findMany({
    where: { tenantId: tid(req) },
    orderBy: { createdAt: 'desc' },
    take: 500,
    include: { article: { select: { id: true, name: true, imageUrl: true, location: true, status: true } } },
  });
  res.json(reports);
});

/** Meldung intern erfassen (z.B. mündlich gemeldet) */
materialRouter.post('/api/material/articles/:id/reports', requirePerm('material', 'view'), async (req, res) => {
  const body = z.object({ description: z.string().trim().min(3, 'Bitte den Defekt beschreiben').max(5000) }).parse(req.body);
  const article = await findArticle(tid(req), String(req.params.id));
  const { report } = await createDefectReport(article.tenantId, article.id, {
    reporterName: req.user!.name,
    reporterEmail: req.user!.email,
    description: body.description,
  });
  res.status(201).json(report);
});

const reportUpdate = z.object({
  status: z.enum(['open', 'in_progress', 'resolved']).optional(),
  note: optText(5000).optional(),
  /** Beim Erledigen den Artikel wieder auf "in Ordnung" setzen */
  articleOk: z.boolean().optional(),
});

materialRouter.patch('/api/material/reports/:id', requirePerm('material', 'edit'), async (req, res) => {
  const body = reportUpdate.parse(req.body);
  const report = await prisma.defectReport.findFirst({ where: { id: String(req.params.id), tenantId: tid(req) } });
  if (!report) throw notFound('Meldung');
  const updated = await prisma.defectReport.update({
    where: { id: report.id },
    data: {
      status: body.status,
      note: body.note,
      resolvedAt: body.status === 'resolved' ? (report.resolvedAt ?? new Date()) : body.status ? null : undefined,
    },
  });
  if (body.articleOk) await prisma.article.update({ where: { id: report.articleId }, data: { status: 'ok' } });
  res.json(updated);
});

materialRouter.delete('/api/material/reports/:id', requirePerm('material', 'delete'), async (req, res) => {
  const { count } = await prisma.defectReport.deleteMany({ where: { id: String(req.params.id), tenantId: tid(req) } });
  if (!count) throw notFound('Meldung');
  res.json({ ok: true });
});

// ----- Öffentliche Meldeseite (Link und Empfänger) -----

materialRouter.get('/api/material/report-link', requirePerm('material', 'view'), async (req, res) => {
  const tenantId = tid(req);
  const [token, recipients] = await Promise.all([ensureReportToken(tenantId), reportRecipients(tenantId)]);
  res.json({ url: reportUrl(token), recipients });
});

/** Neuen Link erzeugen (der bisherige und alle Artikel-Links funktionieren danach nicht mehr) */
materialRouter.post('/api/material/report-link/renew', requirePerm('material', 'settings'), async (req, res) => {
  res.json({ url: reportUrl(await ensureReportToken(tid(req), true)) });
});

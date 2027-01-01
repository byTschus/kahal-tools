import { msg, tr } from '../lib/i18n.js';
import express, { Router } from 'express';
import type { Article, Prisma } from '@prisma/client';
import { z } from 'zod';
import { requirePerm, tid } from '../auth/middleware.js';
import { prisma } from '../db.js';
import { HttpError, notFound } from '../lib/http.js';
import { fetchImage, readProductMeta } from '../lib/productMeta.js';
import { can } from '../permissions.js';
import { createDefectReport, ensureReportToken, reportRecipients, reportUrl } from '../services/material.js';
import { presentArticle, purchasesInclude, replacePurchases, type PurchaseInput } from '../services/materialPurchases.js';
import { analyzeImport, commitImport, exportRows, toCsv, toJson as exportJson } from '../services/materialTransfer.js';

/** Material-Verwaltung: Artikel, Quittungen, Defektmeldungen */
export const materialRouter = Router();

const STATUS = ['ok', 'defect', 'repair', 'retired'] as const;
const MAX_FILE = 10 * 1024 * 1024;
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const FILE_TYPES = ['application/pdf', ...IMAGE_TYPES, 'image/heic'];

/** Artikel mit Käufen laden und für die API aufbereiten */
const loadArticle = async (id: string) => presentArticle(await prisma.article.findUniqueOrThrow({ where: { id }, include: purchasesInclude }));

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
        data: { tenantId: article.tenantId, articleId: article.id, kind: 'image', fileName: tr('Bild'), mimeType: img.contentType, size: img.data.length, data: new Uint8Array(img.data), createdById: userId },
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

/** Hochgeladene Datei aus dem Request-Body (Rohdaten) */
function uploadedFile(req: express.Request, types: string[], typeHint: string) {
  const data = req.body as Buffer;
  const mimeType = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
  if (!Buffer.isBuffer(data) || !data.length) throw new HttpError(400, tr('Die Datei ist leer'));
  if (data.length > MAX_FILE) throw new HttpError(400, tr('Die Datei ist grösser als 10 MB'));
  if (!types.includes(mimeType)) throw new HttpError(400, tr('Erlaubt sind {typeHint}', { typeHint }));
  return { data: new Uint8Array(data), mimeType, size: data.length };
}
const rawBody = express.raw({ type: () => true, limit: '11mb' });

/** Eigenes Bild eines Artikels oder einer Baugruppe speichern; ersetzt das bisherige */
async function saveOwnImage(req: express.Request, owner: { articleId: string } | { groupId: string }) {
  const upload = uploadedFile(req, IMAGE_TYPES, tr('JPG, PNG und WebP'));
  return prisma.$transaction(async (tx) => {
    const file = await tx.articleFile.create({ data: { ...upload, ...owner, tenantId: tid(req), kind: 'image', fileName: tr('Bild'), createdById: req.user!.id }, select: { id: true } });
    await tx.articleFile.deleteMany({ where: { ...owner, kind: 'image', id: { not: file.id } } });
    const imageUrl = `${IMAGE_PREFIX}${file.id}`;
    if ('articleId' in owner) await tx.article.update({ where: { id: owner.articleId }, data: { imageUrl } });
    return imageUrl;
  });
}

async function findArticle(tenantId: string, id: string) {
  const article = await prisma.article.findFirst({ where: { id, tenantId } });
  if (!article) throw notFound(tr('Artikel'));
  return article;
}

// ----- Artikel -----

materialRouter.get('/api/material/articles', requirePerm('material', 'view'), async (req, res) => {
  const tenantId = tid(req);
  const articles = await prisma.article.findMany({
    where: { tenantId },
    orderBy: [{ category: 'asc' }, { subcategory: 'asc' }, { name: 'asc' }],
    include: { ...purchasesInclude, _count: { select: { fileLinks: true, reports: { where: { status: { not: 'resolved' } } } } } },
  });
  res.json(articles.map(({ _count, ...a }) => ({ ...presentArticle(a), fileCount: _count.fileLinks, openReports: _count.reports })));
});

materialRouter.get('/api/material/articles/:id', requirePerm('material', 'view'), async (req, res) => {
  const tenantId = tid(req);
  const article = await findArticle(tenantId, String(req.params.id));
  const [files, reports, token] = await Promise.all([
    prisma.articleFile.findMany({
      where: { tenantId, links: { some: { articleId: article.id } } },
      select: fileSelect,
      orderBy: { createdAt: 'asc' },
    }),
    prisma.defectReport.findMany({ where: { articleId: article.id }, orderBy: { createdAt: 'desc' }, include: { files: reportFiles } }),
    ensureReportToken(tenantId),
  ]);
  res.json({ ...(await loadArticle(article.id)), files: files.map(presentFile), reports, reportUrl: reportUrl(token, article.id) });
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
      ctx.addIssue({ code: 'custom', message: tr('Ungültiges Datum') });
      return z.NEVER;
    }
    return d;
  });
const optPrice = z.coerce.number().min(0).max(99_999_999).nullish().transform((v) => (v == null || isNaN(v) ? null : v));

const purchaseSchema = z.object({
  id: z.string().max(40).nullish(),
  date: optDate,
  quantity: z.coerce.number().int().min(0).max(100_000).default(1),
  price: optPrice,
  currency: z.string().trim().max(8).default('CHF').transform((v) => v.toUpperCase() || 'CHF'),
});

const articleSchema = z.object({
  name: z.string().trim().min(1, msg('Name fehlt')).max(255),
  brand: optText(190),
  model: optText(190),
  category: optText(190),
  subcategory: optText(190),
  description: optText(20_000),
  imageUrl: optText(2000),
  productUrl: optText(2000),
  inventoryNumber: optText(190),
  quantity: z.coerce.number().int().min(0).max(100_000).default(1),
  /** Käufe (ersetzen die bisherigen; mit Käufen ist die Anzahl deren Summe) */
  purchases: z.array(purchaseSchema).max(200).optional(),
  status: z.enum(STATUS).default('ok'),
  notes: optText(20_000),
  /** Eigener Mietpreis pro Stück */
  rentalPrice: optPrice,
  /** Baugruppe, zu der der Artikel gehört */
  groupId: z.string().max(40).nullish().transform((v) => (v === undefined ? undefined : v || null)),
});

/**
 * Nur die mitgeschickten Felder: Zod setzt bei partial() trotzdem die Standardwerte ein,
 * sonst würde z.B. eine reine Statusänderung die Anzahl auf 1 setzen.
 */
const onlySent = <T extends object>(parsed: T, sent: unknown) => Object.fromEntries(Object.entries(parsed).filter(([k]) => k in Object(sent))) as T;

/** Baugruppe muss zur Gemeinde gehören */
async function checkGroup(tenantId: string, groupId: string | null | undefined) {
  if (!groupId) return;
  if (!(await prisma.articleGroup.count({ where: { id: groupId, tenantId } }))) throw new HttpError(400, tr('Baugruppe nicht gefunden'));
}

const fileSelect = {
  id: true,
  kind: true,
  fileName: true,
  mimeType: true,
  size: true,
  createdAt: true,
  links: { select: { article: { select: { id: true, name: true } } } },
  purchaseLinks: { select: { purchaseId: true } },
} as const;

const presentFile = ({ links, purchaseLinks, ...f }: Prisma.ArticleFileGetPayload<{ select: typeof fileSelect }>) => ({
  ...f,
  articles: links.map((l) => l.article),
  /** Käufe, zu denen die Quittung gehört */
  purchaseIds: purchaseLinks.map((l) => l.purchaseId),
});

/** Kauf aus ?purchase=…; muss zum Artikel gehören */
async function purchaseParam(req: express.Request, articleId: string) {
  const id = typeof req.query.purchase === 'string' ? req.query.purchase : '';
  if (!id) return null;
  if (!(await prisma.articlePurchase.count({ where: { id, articleId, tenantId: tid(req) } }))) throw notFound(tr('Kauf'));
  return id;
}

/** Quittungen ohne verknüpften Artikel löschen */
const deleteOrphanFiles = (tenantId: string) => prisma.articleFile.deleteMany({ where: { tenantId, kind: { not: 'image' }, links: { none: {} } } });

materialRouter.post('/api/material/articles', requirePerm('material', 'create'), async (req, res) => {
  const { purchases, ...body } = articleSchema.parse(req.body);
  if (!body.category) body.subcategory = null;
  const tenantId = tid(req);
  await checkGroup(tenantId, body.groupId);
  const { article, purchaseIds } = await prisma.$transaction(async (tx) => {
    const created = await tx.article.create({ data: { ...body, tenantId, createdById: req.user!.id } });
    const ids = purchases?.length ? await replacePurchases(tx, tenantId, created.id, purchases.map((p) => ({ ...p, id: null }) as PurchaseInput)) : [];
    return { article: created, purchaseIds: ids };
  });
  await storeImage(article, req.user!.id);
  // purchaseIds: in der Reihenfolge der Anfrage, um Quittungen den neuen Käufen zuzuordnen
  res.status(201).json({ ...(await loadArticle(article.id)), purchaseIds });
});

materialRouter.patch('/api/material/articles/:id', requirePerm('material', 'edit'), async (req, res) => {
  const { purchases, ...body } = onlySent(articleSchema.partial().parse(req.body), req.body);
  const article = await findArticle(tid(req), String(req.params.id));
  // Ohne Kategorie keine Unterkategorie
  if (body.category === null) body.subcategory = null;
  if (body.groupId !== undefined) await checkGroup(article.tenantId, body.groupId);
  const { updated, purchaseIds } = await prisma.$transaction(async (tx) => {
    const u = await tx.article.update({ where: { id: article.id }, data: body });
    return { updated: u, purchaseIds: purchases ? await replacePurchases(tx, article.tenantId, article.id, purchases as PurchaseInput[]) : undefined };
  });
  if (body.imageUrl !== undefined && body.imageUrl !== article.imageUrl) await storeImage(updated, req.user!.id);
  res.json({ ...(await loadArticle(article.id)), purchaseIds });
});

materialRouter.delete('/api/material/articles/:id', requirePerm('material', 'delete'), async (req, res) => {
  const article = await findArticle(tid(req), String(req.params.id));
  await prisma.article.delete({ where: { id: article.id } });
  await deleteOrphanFiles(article.tenantId);
  res.json({ ok: true });
});

/** Eigenes Bild hochladen (entfernen: PATCH mit leerem imageUrl) */
materialRouter.put('/api/material/articles/:id/image', requirePerm('material', 'edit'), rawBody, async (req, res) => {
  const article = await findArticle(tid(req), String(req.params.id));
  res.json({ imageUrl: await saveOwnImage(req, { articleId: article.id }) });
});

/** Angaben aus einem Shop-/Hersteller-Link lesen (Name, Bild, Beschreibung, Kategorie, Preis …) */
materialRouter.post('/api/material/metadata', requirePerm('material', 'view'), async (req, res) => {
  if (!can(req.perms!, 'material', 'create') && !can(req.perms!, 'material', 'edit')) throw new HttpError(403, tr('Keine Berechtigung für diese Aktion'));
  const { url } = z.object({ url: z.string().trim().min(1, tr('Adresse fehlt')).max(2000) }).parse(req.body);
  res.json(await readProductMeta(/^https?:\/\//i.test(url) ? url : `https://${url}`));
});

/** Externes Bild für die Vorschau über den Server laden (Bild-CDNs sperren Abrufe aus dem Browser oft) */
materialRouter.get('/api/material/image', requirePerm('material', 'view'), async (req, res) => {
  const img = await fetchImage(String(req.query.url ?? ''));
  res.setHeader('Content-Type', img.contentType);
  res.setHeader('Cache-Control', 'private, max-age=600');
  res.send(img.data);
});

// ----- Baugruppen -----

const groupSchema = z.object({
  name: z.string().trim().min(1, msg('Name fehlt')).max(255),
  category: optText(190),
  subcategory: optText(190),
  description: optText(20_000),
  /** Artikel, die zur Baugruppe gehören (ersetzt die bisherige Zusammensetzung) */
  articleIds: z.array(z.string().max(40)).max(500).optional(),
  /** Anzahl je Artikel in der Baugruppe (Artikel-ID → Anzahl) */
  quantities: z.record(z.string().max(40), z.coerce.number().int().min(0).max(100_000)).optional(),
});

/** Artikel der Baugruppe setzen: nur Artikel der Gemeinde; ein Artikel gehört höchstens zu einer Baugruppe */
async function setGroupArticles(tenantId: string, groupId: string, articleIds: string[] | undefined, quantities: Record<string, number> = {}) {
  if (!articleIds) return;
  await prisma.$transaction([
    prisma.article.updateMany({ where: { tenantId, groupId, id: { notIn: articleIds } }, data: { groupId: null } }),
    prisma.article.updateMany({ where: { tenantId, id: { in: articleIds } }, data: { groupId } }),
    // Anzahl nur bei Artikeln dieser Baugruppe ändern
    ...Object.entries(quantities)
      .filter(([id]) => articleIds.includes(id))
      // Mit Käufen ergibt sich die Anzahl aus den Käufen
      .map(([id, quantity]) => prisma.article.updateMany({ where: { tenantId, id, groupId, purchases: { none: {} } }, data: { quantity } })),
  ]);
}

const groupImage = { files: { where: { kind: 'image' }, select: { id: true }, orderBy: { createdAt: 'desc' }, take: 1 } } satisfies Prisma.ArticleGroupInclude;
const presentGroup = ({ files, ...g }: Prisma.ArticleGroupGetPayload<{ include: typeof groupImage }>) => ({ ...g, imageUrl: files[0] ? `${IMAGE_PREFIX}${files[0].id}` : null });

async function findGroup(req: express.Request) {
  const group = await prisma.articleGroup.findFirst({ where: { id: String(req.params.id), tenantId: tid(req) } });
  if (!group) throw notFound(tr('Baugruppe'));
  return group;
}

materialRouter.get('/api/material/groups', requirePerm('material', 'view'), async (req, res) => {
  const groups = await prisma.articleGroup.findMany({ where: { tenantId: tid(req) }, orderBy: { name: 'asc' }, include: groupImage });
  res.json(groups.map(presentGroup));
});

/** Eigenes Bild der Baugruppe */
materialRouter.put('/api/material/groups/:id/image', requirePerm('material', 'edit'), rawBody, async (req, res) => {
  const group = await findGroup(req);
  res.json({ imageUrl: await saveOwnImage(req, { groupId: group.id }) });
});

materialRouter.delete('/api/material/groups/:id/image', requirePerm('material', 'edit'), async (req, res) => {
  const group = await findGroup(req);
  await prisma.articleFile.deleteMany({ where: { groupId: group.id, kind: 'image' } });
  res.json({ ok: true });
});

materialRouter.post('/api/material/groups', requirePerm('material', 'create'), async (req, res) => {
  const { articleIds, quantities, ...body } = groupSchema.parse(req.body);
  if (!body.category) body.subcategory = null;
  const tenantId = tid(req);
  const group = await prisma.articleGroup.create({ data: { ...body, tenantId }, include: groupImage });
  await setGroupArticles(tenantId, group.id, articleIds, quantities);
  res.status(201).json(presentGroup(group));
});

materialRouter.patch('/api/material/groups/:id', requirePerm('material', 'edit'), async (req, res) => {
  const { articleIds, quantities, ...body } = groupSchema.partial().parse(req.body);
  if (body.category === null) body.subcategory = null;
  const tenantId = tid(req);
  const group = await findGroup(req);
  const updated = await prisma.articleGroup.update({ where: { id: group.id }, data: body, include: groupImage });
  await setGroupArticles(tenantId, group.id, articleIds, quantities);
  res.json(presentGroup(updated));
});

/** Baugruppe auflösen: die Artikel bleiben erhalten */
materialRouter.delete('/api/material/groups/:id', requirePerm('material', 'delete'), async (req, res) => {
  const { count } = await prisma.articleGroup.deleteMany({ where: { id: String(req.params.id), tenantId: tid(req) } });
  if (!count) throw notFound(tr('Baugruppe'));
  res.json({ ok: true });
});

// ----- Import / Export -----

/** Alle Artikel als CSV (Excel) oder JSON herunterladen */
materialRouter.get('/api/material/export', requirePerm('material', 'view'), async (req, res) => {
  const format = req.query.format === 'json' ? 'json' : 'csv';
  const rows = await exportRows(tid(req));
  const day = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', format === 'json' ? 'application/json; charset=utf-8' : 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="material-${day}.${format}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(format === 'json' ? exportJson(rows) : toCsv(rows));
});

/** Datei (CSV, Excel oder JSON) als Rohdaten; ohne ?commit=true nur Vorschau */
materialRouter.put('/api/material/import', requirePerm('material', 'create'), express.raw({ type: () => true, limit: '5mb' }), async (req, res) => {
  // Als application/json gesendete Dateien hat der allgemeine JSON-Parser bereits gelesen
  const body: unknown = req.body;
  const file = Buffer.isBuffer(body) ? body : body && typeof body === 'object' && Object.keys(body).length ? Buffer.from(JSON.stringify(body)) : null;
  if (!file?.length) throw new HttpError(400, tr('Keine Datei erhalten'));
  const tenantId = tid(req);
  const analysis = await analyzeImport(tenantId, String(req.query.fileName ?? 'import.csv'), file);
  const { summary } = analysis;
  if (summary.update && !can(req.perms!, 'material', 'edit')) throw new HttpError(403, tr('Die Datei ändert vorhandene Artikel. Dafür fehlt das Recht „Material bearbeiten“.'));
  if (req.query.commit === 'true') {
    if (!analysis.plans.length) throw new HttpError(400, tr('Keine gültigen Artikel zum Importieren'));
    return void res.json(await commitImport(tenantId, req.user!.id, analysis));
  }
  res.json({
    columns: analysis.file.columns,
    ignored: analysis.file.ignored,
    newGroups: analysis.newGroups,
    replacesPurchases: analysis.hasPurchaseColumns,
    ...summary,
    rows: analysis.results.slice(0, 1000),
  });
});

// ----- Dateien (Quittungen) -----

materialRouter.put(
  '/api/material/articles/:id/files',
  requirePerm('material', 'edit'),
  rawBody,
  async (req, res) => {
    const tenantId = tid(req);
    const article = await findArticle(tenantId, String(req.params.id));
    const purchaseId = await purchaseParam(req, article.id);
    const upload = uploadedFile(req, FILE_TYPES, tr('PDF, JPG, PNG, WebP und HEIC'));
    const fileName = String(req.query.name ?? tr('Quittung')).replace(/[\\/\r\n"]/g, '_').slice(0, 200) || tr('Quittung');
    const kind = req.query.kind === 'other' ? 'other' : 'receipt';
    const file = await prisma.articleFile.create({
      data: {
        tenantId,
        kind,
        fileName,
        ...upload,
        createdById: req.user!.id,
        links: { create: { articleId: article.id } },
        purchaseLinks: purchaseId ? { create: { purchaseId } } : undefined,
      },
      select: fileSelect,
    });
    res.status(201).json(presentFile(file));
  },
);

/** Alle Quittungen (zum Verknüpfen einer bereits hochgeladenen Quittung mit weiteren Artikeln) */
materialRouter.get('/api/material/files', requirePerm('material', 'view'), async (req, res) => {
  const files = await prisma.articleFile.findMany({ where: { tenantId: tid(req), kind: { not: 'image' } }, select: fileSelect, orderBy: { createdAt: 'desc' }, take: 1000 });
  res.json(files.map(presentFile));
});

/** Vorhandene Quittung mit einem Artikel und (mit ?purchase=…) einem seiner Käufe verknüpfen */
materialRouter.post('/api/material/articles/:id/files/:fileId', requirePerm('material', 'edit'), async (req, res) => {
  const tenantId = tid(req);
  const article = await findArticle(tenantId, String(req.params.id));
  const file = await prisma.articleFile.findFirst({ where: { id: String(req.params.fileId), tenantId, kind: { not: 'image' } }, select: { id: true } });
  if (!file) throw notFound(tr('Datei'));
  const purchaseId = await purchaseParam(req, article.id);
  await prisma.articleFileLink.upsert({ where: { fileId_articleId: { fileId: file.id, articleId: article.id } }, create: { fileId: file.id, articleId: article.id }, update: {} });
  if (purchaseId) await prisma.purchaseFileLink.upsert({ where: { fileId_purchaseId: { fileId: file.id, purchaseId } }, create: { fileId: file.id, purchaseId }, update: {} });
  res.json({ ok: true });
});

/**
 * Quittung vom Artikel lösen, mit ?purchase=… nur von diesem Kauf (gehört sie noch zu einem anderen Kauf des Artikels, bleibt sie dort).
 * Gehört sie danach zu keinem Artikel mehr, wird sie gelöscht.
 */
materialRouter.delete('/api/material/articles/:id/files/:fileId', requirePerm('material', 'edit'), async (req, res) => {
  const tenantId = tid(req);
  const article = await findArticle(tenantId, String(req.params.id));
  const fileId = String(req.params.fileId);
  const purchaseId = await purchaseParam(req, article.id);
  if (purchaseId) {
    const { count } = await prisma.purchaseFileLink.deleteMany({ where: { fileId, purchaseId } });
    if (!count) throw notFound(tr('Datei'));
    if (await prisma.purchaseFileLink.count({ where: { fileId, purchase: { articleId: article.id } } })) return void res.json({ ok: true, deleted: false });
  }
  const [, { count }] = await prisma.$transaction([
    prisma.purchaseFileLink.deleteMany({ where: { fileId, purchase: { articleId: article.id } } }),
    prisma.articleFileLink.deleteMany({ where: { articleId: article.id, fileId, file: { tenantId } } }),
  ]);
  if (!count) throw notFound(tr('Datei'));
  const deleted = await deleteOrphanFiles(tenantId);
  res.json({ ok: true, deleted: deleted.count > 0 });
});

materialRouter.get('/api/material/files/:id', requirePerm('material', 'view'), async (req, res) => {
  const file = await prisma.articleFile.findFirst({ where: { id: String(req.params.id), tenantId: tid(req) } });
  if (!file) throw notFound(tr('Datei'));
  res.setHeader('Content-Type', file.mimeType);
  res.setHeader('Content-Length', String(file.size));
  // PDF-Betrachter der Browser vertragen die App-Policy nicht; erlaubt sind ohnehin nur PDF und Bilder (nosniff)
  if (file.mimeType === 'application/pdf') res.removeHeader('Content-Security-Policy');
  res.setHeader('Content-Disposition', `${req.query.download ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(file.fileName)}`);
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.send(Buffer.from(file.data));
});

materialRouter.delete('/api/material/files/:id', requirePerm('material', 'edit'), async (req, res) => {
  const { count } = await prisma.articleFile.deleteMany({ where: { id: String(req.params.id), tenantId: tid(req) } });
  if (!count) throw notFound(tr('Datei'));
  res.json({ ok: true });
});

// ----- Defektmeldungen -----

/** Fotos einer Meldung (ohne Inhalt) */
const reportFiles = { select: { id: true, fileName: true, mimeType: true, size: true }, orderBy: { createdAt: 'asc' as const } };

materialRouter.get('/api/material/reports', requirePerm('material', 'view'), async (req, res) => {
  const reports = await prisma.defectReport.findMany({
    where: { tenantId: tid(req) },
    orderBy: { createdAt: 'desc' },
    take: 500,
    include: { article: { select: { id: true, name: true, imageUrl: true, status: true, group: { select: { id: true, name: true } } } }, files: reportFiles },
  });
  res.json(reports);
});

/** Foto einer Meldung */
materialRouter.get('/api/material/report-files/:id', requirePerm('material', 'view'), async (req, res) => {
  const file = await prisma.defectReportFile.findFirst({ where: { id: String(req.params.id), tenantId: tid(req) } });
  if (!file) throw notFound(tr('Foto'));
  res.setHeader('Content-Type', file.mimeType);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(file.fileName)}"`);
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.send(Buffer.from(file.data));
});

/** Meldung intern erfassen (z.B. mündlich gemeldet) */
materialRouter.post('/api/material/articles/:id/reports', requirePerm('material', 'view'), async (req, res) => {
  const body = z.object({ description: z.string().trim().min(3, tr('Bitte den Defekt beschreiben')).max(5000) }).parse(req.body);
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
  /** Meldung einem Artikel zuordnen (null = Zuordnung entfernen) */
  articleId: z.string().max(40).nullable().optional(),
  /** Beim Erledigen den Artikel wieder auf "in Ordnung" setzen */
  articleOk: z.boolean().optional(),
});

materialRouter.patch('/api/material/reports/:id', requirePerm('material', 'edit'), async (req, res) => {
  const body = reportUpdate.parse(req.body);
  const tenantId = tid(req);
  const report = await prisma.defectReport.findFirst({ where: { id: String(req.params.id), tenantId } });
  if (!report) throw notFound(tr('Meldung'));
  let articleId: string | null | undefined = undefined;
  if (body.articleId !== undefined) {
    articleId = body.articleId ? (await findArticle(tenantId, body.articleId)).id : null;
  }
  const updated = await prisma.defectReport.update({
    where: { id: report.id },
    data: {
      status: body.status,
      note: body.note,
      articleId,
      resolvedAt: body.status === 'resolved' ? (report.resolvedAt ?? new Date()) : body.status ? null : undefined,
    },
    include: { article: { select: { id: true, name: true, imageUrl: true, status: true, group: { select: { id: true, name: true } } } }, files: reportFiles },
  });
  // Neu zugeordneter Artikel einer offenen Meldung gilt als defekt
  if (articleId && articleId !== report.articleId && updated.status !== 'resolved') {
    await prisma.article.updateMany({ where: { id: articleId, status: 'ok' }, data: { status: 'defect' } });
  }
  if (body.articleOk && updated.articleId) await prisma.article.update({ where: { id: updated.articleId }, data: { status: 'ok' } });
  res.json(updated);
});

materialRouter.delete('/api/material/reports/:id', requirePerm('material', 'delete'), async (req, res) => {
  const { count } = await prisma.defectReport.deleteMany({ where: { id: String(req.params.id), tenantId: tid(req) } });
  if (!count) throw notFound(tr('Meldung'));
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

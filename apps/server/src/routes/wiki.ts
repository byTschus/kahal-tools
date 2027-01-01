import { currentLanguage, msg, tr } from '../lib/i18n.js';
import { randomBytes } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import express, { Router, type Request } from 'express';
import { Prisma, type WikiPage, type WikiSpace } from '@prisma/client';
import { z } from 'zod';
import { requirePerm, tid } from '../auth/middleware.js';
import { prisma } from '../db.js';
import { HttpError, notFound } from '../lib/http.js';
import { rateLimit } from '../lib/rateLimit.js';
import { can } from '../permissions.js';
import { config } from '../config.js';
import { WIKI_INLINE_TYPES as INLINE_TYPES } from '../services/wikiFiles.js';
import { wikiExportEntries, zipEntries } from '../services/wikiExport.js';
import { searchPage, searchTerms, subtreeIds } from '../services/wikiTree.js';

/**
 * Wiki für Dokumentationen: Seiten (Markdown) in Bereichen, beliebig verschachtelt, mit Verlauf, Anhängen und Verknüpfung zum Material.
 * Ein Bereich kann auf Gruppen eingeschränkt sein; das gilt für seine Seiten, Fassungen, Dateien und Suchtreffer.
 */
export const wikiRouter = Router();

const MAX_FILE = 10 * 1024 * 1024;
const MAX_CONTENT = 400_000;

// ----- Zugriff -----

const groupIdsOf = (s: Pick<WikiSpace, 'groupIds'>): string[] => (Array.isArray(s.groupIds) ? (s.groupIds as unknown[]).filter((g): g is string => typeof g === 'string') : []);

function canAccess(req: Request, space: Pick<WikiSpace, 'groupIds'>) {
  if (req.user!.isAdmin) return true;
  const groups = groupIdsOf(space);
  if (!groups.length) return true;
  const mine = new Set(req.user!.groups.map((g) => g.groupId));
  return groups.some((g) => mine.has(g));
}

async function accessibleSpaces(req: Request) {
  const spaces = await prisma.wikiSpace.findMany({ where: { tenantId: tid(req) }, orderBy: { name: 'asc' } });
  return spaces.filter((s) => canAccess(req, s));
}

async function findSpace(req: Request, id: string) {
  const space = await prisma.wikiSpace.findFirst({ where: { id, tenantId: tid(req) } });
  if (!space || !canAccess(req, space)) throw notFound(tr('Bereich'));
  return space;
}

async function findPage(req: Request, id: string): Promise<WikiPage> {
  const page = await prisma.wikiPage.findFirst({ where: { id, tenantId: tid(req) }, include: { space: true } });
  if (!page || !canAccess(req, page.space)) throw notFound(tr('Seite'));
  const { space: _space, ...rest } = page;
  return rest;
}

/** Übergeordnete Seite muss im selben Bereich liegen */
async function checkParent(tenantId: string, spaceId: string, parentId: string | null | undefined) {
  if (!parentId) return null;
  if (!(await prisma.wikiPage.count({ where: { id: parentId, tenantId, spaceId } }))) throw new HttpError(400, tr('Übergeordnete Seite nicht gefunden'));
  return parentId;
}

// ----- Übersicht und Suche -----

wikiRouter.get('/api/wiki', requirePerm('wiki', 'view'), async (req, res) => {
  const tenantId = tid(req);
  const spaces = await accessibleSpaces(req);
  const manage = can(req.perms!, 'wiki', 'settings');
  const [pages, groups] = await Promise.all([
    prisma.wikiPage.findMany({
      where: { tenantId, spaceId: { in: spaces.map((s) => s.id) } },
      select: { id: true, spaceId: true, parentId: true, title: true, position: true, editedAt: true, updatedBy: true, shareToken: true },
      orderBy: [{ position: 'asc' }, { title: 'asc' }],
    }),
    manage ? prisma.group.findMany({ where: { tenantId }, select: { id: true, name: true }, orderBy: { name: 'asc' } }) : [],
  ]);
  res.json({
    // Ob eine Seite öffentlich geteilt ist; den Schlüssel selbst gibt es nur auf der Seite für Personen, die teilen dürfen
    pages: pages.map(({ shareToken, ...p }) => ({ ...p, shared: Boolean(shareToken) })),
    spaces: spaces.map((s) => ({ id: s.id, name: s.name, restricted: groupIdsOf(s).length > 0, groupIds: manage ? groupIdsOf(s) : [] })),
    groups,
  });
});

wikiRouter.get('/api/wiki/search', requirePerm('wiki', 'view'), async (req, res) => {
  const terms = searchTerms(String(req.query.q ?? '').slice(0, 200));
  if (!terms.length) return void res.json([]);
  const spaces = await accessibleSpaces(req);
  // Die Datenbank sucht vor (Gross-/Kleinschreibung egal); genau geprüft wird danach im lesbaren Text.
  // Wörter mit Sonderzeichen nicht vorfiltern: im Markdown können sie anders stehen (z.B. snake\_case).
  const plainTerms = terms.filter((t) => /^[\p{L}\p{N}]+$/u.test(t));
  const pages = await prisma.wikiPage.findMany({
    where: {
      tenantId: tid(req),
      spaceId: { in: spaces.map((s) => s.id) },
      AND: plainTerms.map((t) => ({ OR: [{ title: { contains: t } }, { content: { contains: t } }] })),
    },
    select: { id: true, title: true, content: true, spaceId: true },
  });
  const hits = pages.flatMap(({ content, ...p }) => {
    const hit = searchPage({ title: p.title, content }, terms);
    return hit ? [{ ...p, ...hit }] : [];
  });
  hits.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title, currentLanguage()));
  res.json(hits.slice(0, 50).map(({ score: _score, ...h }) => h));
});

// ----- Export -----

/** Grössere ZIP-Dateien bräuchten ein Format, das fflate nicht schreibt */
const MAX_EXPORT = 3 * 1024 ** 3;

const exportLimit = rateLimit({ max: 10, windowMs: 60 * 60_000, key: (req) => `wiki-export:${req.user!.id}:${req.ip}` });

/** Alle sichtbaren Bereiche als ZIP mit Markdown-Dateien, Bildern und Anhängen (aktuelle Fassungen) */
wikiRouter.get('/api/wiki/export', requirePerm('wiki', 'settings'), exportLimit, async (req, res) => {
  const tenantId = tid(req);
  const spaces = await accessibleSpaces(req);
  const where = { tenantId, spaceId: { in: spaces.map((s) => s.id) } };
  const size = await prisma.wikiFile.aggregate({ where: { tenantId, page: where }, _sum: { size: true } });
  if ((size._sum.size ?? 0) > MAX_EXPORT) throw new HttpError(413, tr('Das Wiki ist zu gross für eine ZIP-Datei.'));
  const pages = await prisma.wikiPage.findMany({
    where,
    select: { id: true, spaceId: true, parentId: true, title: true, content: true, editedAt: true, files: { select: { id: true, fileName: true, createdAt: true }, orderBy: { createdAt: 'asc' } } },
    orderBy: [{ position: 'asc' }, { title: 'asc' }],
  });
  const entries = wikiExportEntries(spaces, pages, config.appUrl);
  const loadFile = async (id: string) => (await prisma.wikiFile.findFirst({ where: { id, tenantId }, select: { data: true } }))?.data ?? null;
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="wiki-${new Date().toISOString().slice(0, 10)}.zip"`);
  res.setHeader('Cache-Control', 'no-store');
  try {
    await pipeline(Readable.from(zipEntries(entries, loadFile)), res);
  } catch (err) {
    // Die Antwort läuft schon: pipeline hat die Verbindung getrennt, damit der Browser den Download als fehlgeschlagen zeigt
    if ((err as NodeJS.ErrnoException).code !== 'ERR_STREAM_PREMATURE_CLOSE') console.error('Wiki-Export abgebrochen:', err);
  }
});

/** Seiten zu einem Material-Artikel */
wikiRouter.get('/api/wiki/by-article/:id', requirePerm('wiki', 'view'), async (req, res) => {
  const spaces = await accessibleSpaces(req);
  res.json(
    await prisma.wikiPage.findMany({
      where: { tenantId: tid(req), spaceId: { in: spaces.map((s) => s.id) }, articles: { some: { articleId: String(req.params.id) } } },
      select: { id: true, title: true },
      orderBy: { title: 'asc' },
    }),
  );
});

// ----- Seiten -----

const title = z.string().trim().min(1, msg('Titel fehlt')).max(190);
const content = z.string().max(MAX_CONTENT, msg('Die Seite ist zu lang. Bitte auf mehrere Seiten aufteilen.'));

const shareUrl = (token: string) => `${config.appUrl}/anleitung/${token}`;

/** Öffentlich teilen: Recht "bearbeiten", bei Bereichen nur für bestimmte Gruppen zusätzlich "Einstellungen" */
const canShare = (req: Request, space: Pick<WikiSpace, 'groupIds'>) => can(req.perms!, 'wiki', 'edit') && (groupIdsOf(space).length === 0 || can(req.perms!, 'wiki', 'settings'));

async function presentPage(req: Request, id: string) {
  const { tenantId: _tenantId, createdById: _createdById, shareToken, articles, space, ...page } = await prisma.wikiPage.findUniqueOrThrow({
    where: { id },
    include: {
      space: { select: { groupIds: true } },
      files: { select: { id: true, fileName: true, mimeType: true, size: true, createdAt: true }, orderBy: { createdAt: 'asc' } },
      articles: { select: { article: { select: { id: true, name: true, imageUrl: true } } } },
    },
  });
  // Artikelnamen nur für Personen, die das Material sehen dürfen
  const share = canShare(req, space)
    ? { canShare: true, shareUrl: shareToken ? shareUrl(shareToken) : null }
    : { canShare: false, shareUrl: null, sharedBy: shareToken ? page.sharedBy : null };
  return { ...page, ...share, shared: Boolean(shareToken), articles: can(req.perms!, 'material', 'view') ? articles.map((a) => a.article).sort((a, b) => a.name.localeCompare(b.name, currentLanguage())) : [] };
}

wikiRouter.get('/api/wiki/pages/:id', requirePerm('wiki', 'view'), async (req, res) => {
  const page = await findPage(req, String(req.params.id));
  res.json(await presentPage(req, page.id));
});

wikiRouter.post('/api/wiki/pages', requirePerm('wiki', 'create'), async (req, res) => {
  const body = z.object({ spaceId: z.string(), parentId: z.string().nullish(), title, content: content.default('') }).parse(req.body);
  const tenantId = tid(req);
  const space = await findSpace(req, body.spaceId);
  const parentId = await checkParent(tenantId, space.id, body.parentId);
  const last = await prisma.wikiPage.aggregate({ where: { tenantId, spaceId: space.id, parentId }, _max: { position: true } });
  const user = { userId: req.user!.id, userName: req.user!.name };
  const page = await prisma.wikiPage.create({
    data: {
      tenantId,
      spaceId: space.id,
      parentId,
      title: body.title,
      content: body.content,
      position: (last._max.position ?? -1) + 1,
      createdById: user.userId,
      updatedBy: user.userName,
      revisions: { create: { version: 1, title: body.title, content: body.content, ...user } },
    },
  });
  res.status(201).json(await presentPage(req, page.id));
});

/** Neue Fassung speichern. Hat inzwischen jemand anderes gespeichert, wird nichts überschrieben (409). */
async function saveVersion(req: Request, page: WikiPage, baseVersion: number, next: { title: string; content: string }) {
  if (next.title === page.title && next.content === page.content) return;
  const user = { userId: req.user!.id, userName: req.user!.name };
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.wikiPage.updateMany({
      where: { id: page.id, version: baseVersion },
      data: { ...next, version: baseVersion + 1, updatedBy: user.userName, editedAt: new Date() },
    });
    if (!count) {
      const current = await tx.wikiPage.findUnique({ where: { id: page.id }, select: { updatedBy: true } });
      throw new HttpError(409, tr('{updatedBy} hat die Seite inzwischen geändert.', { updatedBy: current?.updatedBy ?? tr('Jemand') }), 'conflict');
    }
    await tx.wikiRevision.create({ data: { pageId: page.id, version: baseVersion + 1, ...next, ...user } });
  });
}

wikiRouter.patch('/api/wiki/pages/:id', requirePerm('wiki', 'edit'), async (req, res) => {
  const body = z.object({ title: title.optional(), content: content.optional(), baseVersion: z.number().int() }).parse(req.body);
  const page = await findPage(req, String(req.params.id));
  await saveVersion(req, page, body.baseVersion, { title: body.title ?? page.title, content: body.content ?? page.content });
  res.json(await presentPage(req, page.id));
});

/** Verschieben: Bereich, übergeordnete Seite und Reihenfolge; Unterseiten kommen mit */
wikiRouter.post('/api/wiki/pages/:id/move', requirePerm('wiki', 'edit'), async (req, res) => {
  const body = z.object({ spaceId: z.string(), parentId: z.string().nullable(), afterId: z.string().nullable() }).parse(req.body);
  const tenantId = tid(req);
  const page = await findPage(req, String(req.params.id));
  const space = await findSpace(req, body.spaceId);
  const parentId = await checkParent(tenantId, space.id, body.parentId);
  const all = await prisma.wikiPage.findMany({ where: { tenantId, spaceId: page.spaceId }, select: { id: true, parentId: true } });
  const moved = subtreeIds(all, page.id);
  if (parentId && moved.includes(parentId)) throw new HttpError(400, tr('Eine Seite kann nicht unter sich selbst oder eine ihrer Unterseiten verschoben werden'));
  const siblings = await prisma.wikiPage.findMany({ where: { tenantId, spaceId: space.id, parentId, id: { not: page.id } }, select: { id: true }, orderBy: [{ position: 'asc' }, { title: 'asc' }] });
  const order = siblings.map((s) => s.id);
  // Ohne "nach Seite …" ganz nach oben
  order.splice(body.afterId ? order.indexOf(body.afterId) + 1 : 0, 0, page.id);
  await prisma.$transaction([
    prisma.wikiPage.updateMany({ where: { tenantId, id: { in: moved } }, data: { spaceId: space.id } }),
    prisma.wikiPage.update({ where: { id: page.id }, data: { parentId } }),
    ...order.map((id, position) => prisma.wikiPage.update({ where: { id }, data: { position } })),
  ]);
  res.json({ ok: true });
});

/** Seite mit Verlauf und Anhängen löschen; Unterseiten rücken eine Ebene nach oben */
wikiRouter.delete('/api/wiki/pages/:id', requirePerm('wiki', 'delete'), async (req, res) => {
  const page = await findPage(req, String(req.params.id));
  await prisma.$transaction([prisma.wikiPage.updateMany({ where: { parentId: page.id }, data: { parentId: page.parentId } }), prisma.wikiPage.delete({ where: { id: page.id } })]);
  res.json({ ok: true });
});

// ----- Verlauf -----

wikiRouter.get('/api/wiki/pages/:id/revisions', requirePerm('wiki', 'view'), async (req, res) => {
  const page = await findPage(req, String(req.params.id));
  res.json(await prisma.wikiRevision.findMany({ where: { pageId: page.id }, select: { version: true, title: true, userName: true, createdAt: true }, orderBy: { version: 'desc' }, take: 200 }));
});

async function findRevision(req: Request) {
  const page = await findPage(req, String(req.params.id));
  const revision = await prisma.wikiRevision.findFirst({ where: { pageId: page.id, version: Number(req.params.version) || 0 } });
  if (!revision) throw notFound(tr('Fassung'));
  return { page, revision };
}

wikiRouter.get('/api/wiki/pages/:id/revisions/:version', requirePerm('wiki', 'view'), async (req, res) => {
  const { revision } = await findRevision(req);
  res.json({ version: revision.version, title: revision.title, content: revision.content, userName: revision.userName, createdAt: revision.createdAt });
});

/** Frühere Fassung wiederherstellen (als neue Fassung, der Verlauf bleibt vollständig) */
wikiRouter.post('/api/wiki/pages/:id/revisions/:version/restore', requirePerm('wiki', 'edit'), async (req, res) => {
  const { page, revision } = await findRevision(req);
  await saveVersion(req, page, page.version, { title: revision.title, content: revision.content });
  res.json(await presentPage(req, page.id));
});

// ----- Dateien -----

wikiRouter.put('/api/wiki/pages/:id/files', requirePerm('wiki', 'edit'), express.raw({ type: () => true, limit: '11mb' }), async (req, res) => {
  const page = await findPage(req, String(req.params.id));
  const data = req.body as Buffer;
  if (!Buffer.isBuffer(data) || !data.length) throw new HttpError(400, tr('Die Datei ist leer'));
  if (data.length > MAX_FILE) throw new HttpError(400, tr('Die Datei ist grösser als 10 MB'));
  const mimeType = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase().slice(0, 100) || 'application/octet-stream';
  const fileName = String(req.query.name ?? tr('Datei')).replace(/[\\/\r\n"]/g, '_').slice(0, 200) || tr('Datei');
  const file = await prisma.wikiFile.create({
    data: { tenantId: tid(req), pageId: page.id, fileName, mimeType, size: data.length, data: new Uint8Array(data), createdById: req.user!.id },
    select: { id: true, fileName: true, mimeType: true, size: true, createdAt: true },
  });
  res.status(201).json(file);
});

wikiRouter.get('/api/wiki/files/:id', requirePerm('wiki', 'view'), async (req, res) => {
  const file = await prisma.wikiFile.findFirst({ where: { id: String(req.params.id), tenantId: tid(req) }, include: { page: { select: { space: { select: { groupIds: true } } } } } });
  if (!file || !canAccess(req, file.page.space)) throw notFound(tr('Datei'));
  const inline = INLINE_TYPES.includes(file.mimeType) && !req.query.download;
  // Andere Typen (z.B. HTML, SVG) nie als Seite von uns ausliefern
  res.setHeader('Content-Type', INLINE_TYPES.includes(file.mimeType) ? file.mimeType : 'application/octet-stream');
  // PDF-Betrachter der Browser vertragen die App-Policy nicht
  if (file.mimeType === 'application/pdf') res.removeHeader('Content-Security-Policy');
  res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(file.fileName)}`);
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.send(Buffer.from(file.data));
});

wikiRouter.delete('/api/wiki/files/:id', requirePerm('wiki', 'edit'), async (req, res) => {
  const file = await prisma.wikiFile.findFirst({ where: { id: String(req.params.id), tenantId: tid(req) }, select: { id: true, page: { select: { space: { select: { groupIds: true } } } } } });
  if (!file || !canAccess(req, file.page.space)) throw notFound(tr('Datei'));
  await prisma.wikiFile.delete({ where: { id: file.id } });
  res.json({ ok: true });
});

// ----- Material -----

wikiRouter.put('/api/wiki/pages/:id/articles', requirePerm('wiki', 'edit'), async (req, res) => {
  if (!can(req.perms!, 'material', 'view')) throw new HttpError(403, tr('Dafür fehlt das Recht „Material ansehen“.'));
  const { articleIds } = z.object({ articleIds: z.array(z.string().max(40)).max(200) }).parse(req.body);
  const page = await findPage(req, String(req.params.id));
  const articles = await prisma.article.findMany({ where: { tenantId: tid(req), id: { in: articleIds } }, select: { id: true } });
  await prisma.$transaction([
    prisma.wikiPageArticle.deleteMany({ where: { pageId: page.id } }),
    prisma.wikiPageArticle.createMany({ data: articles.map((a) => ({ pageId: page.id, articleId: a.id })) }),
  ]);
  res.json(await presentPage(req, page.id));
});

// ----- Bereiche (Recht "Einstellungen") -----

const spaceSchema = z.object({ name: z.string().trim().min(1, msg('Name fehlt')).max(100), groupIds: z.array(z.string()).max(100) });

async function spaceData(req: Request) {
  const body = spaceSchema.parse(req.body);
  const groups = body.groupIds.length ? await prisma.group.findMany({ where: { tenantId: tid(req), id: { in: body.groupIds } }, select: { id: true } }) : [];
  // Sonst wäre ein eingeschränkter Bereich plötzlich für alle offen
  if (body.groupIds.length && !groups.length) throw new HttpError(400, tr('Die gewählten Gruppen gibt es nicht mehr'));
  return { name: body.name, groupIds: groups.map((g) => g.id) };
}

const uniqueName = (err: unknown): never => {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new HttpError(409, tr('Einen Bereich mit diesem Namen gibt es schon'));
  throw err;
};

wikiRouter.post('/api/wiki/spaces', requirePerm('wiki', 'settings'), async (req, res) => {
  const space = await prisma.wikiSpace.create({ data: { ...(await spaceData(req)), tenantId: tid(req) } }).catch(uniqueName);
  res.status(201).json({ id: space.id });
});

wikiRouter.put('/api/wiki/spaces/:id', requirePerm('wiki', 'settings'), async (req, res) => {
  const space = await findSpace(req, String(req.params.id));
  await prisma.wikiSpace.update({ where: { id: space.id }, data: await spaceData(req) }).catch(uniqueName);
  res.json({ ok: true });
});

wikiRouter.delete('/api/wiki/spaces/:id', requirePerm('wiki', 'settings'), async (req, res) => {
  const space = await findSpace(req, String(req.params.id));
  if (await prisma.wikiPage.count({ where: { spaceId: space.id } })) throw new HttpError(409, tr('Der Bereich enthält noch Seiten. Bitte zuerst verschieben oder löschen.'));
  await prisma.wikiSpace.delete({ where: { id: space.id } });
  res.json({ ok: true });
});

// ----- Öffentlicher Link -----

async function findShareablePage(req: Request) {
  const page = await findPage(req, String(req.params.id));
  const space = await prisma.wikiSpace.findUniqueOrThrow({ where: { id: page.spaceId } });
  if (!canShare(req, space)) throw new HttpError(403, groupIdsOf(space).length ? tr('Seiten aus Bereichen für bestimmte Gruppen darf nur teilen, wer das Recht „Wiki → Einstellungen“ hat.') : tr('Keine Berechtigung für diese Aktion'));
  return page;
}

/** Link erstellen; mit ?renew=1 einen neuen (der bisherige gilt dann nicht mehr) */
wikiRouter.put('/api/wiki/pages/:id/share', requirePerm('wiki', 'edit'), async (req, res) => {
  const page = await findShareablePage(req);
  if (!page.shareToken || req.query.renew) {
    await prisma.wikiPage.update({ where: { id: page.id }, data: { shareToken: randomBytes(24).toString('base64url'), sharedBy: req.user!.name, sharedAt: new Date() } });
  }
  res.json(await presentPage(req, page.id));
});

wikiRouter.delete('/api/wiki/pages/:id/share', requirePerm('wiki', 'edit'), async (req, res) => {
  const page = await findShareablePage(req);
  await prisma.wikiPage.update({ where: { id: page.id }, data: { shareToken: null, sharedBy: null, sharedAt: null } });
  res.json(await presentPage(req, page.id));
});

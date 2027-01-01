import { msg, tr } from '../lib/i18n.js';
import { Router, type Request } from 'express';
import type { PasswordCategory } from '@prisma/client';
import { z } from 'zod';
import { requireAdmin, requirePerm, requireUser, tid } from '../auth/middleware.js';
import { prisma } from '../db.js';
import { passwordsToCsv } from '../services/passwordExport.js';
import { isDemo } from '../services/tenantState.js';
import { decryptJson, encryptJson } from '../lib/crypto.js';
import { HttpError, notFound } from '../lib/http.js';
import { can } from '../permissions.js';
import { rateLimit } from '../lib/rateLimit.js';

/**
 * Einfacher Passwortmanager. Passwort und Notizen werden mit dem Server-Schlüssel (ENCRYPTION_KEY) verschlüsselt gespeichert
 * und nur einzeln auf Anfrage entschlüsselt (wird protokolliert). Kategorien können auf Gruppen eingeschränkt werden.
 */
export const passwordsRouter = Router();

// Antworten nie zwischenspeichern (Browser, Proxys)
passwordsRouter.use('/api/passwords', requireUser, (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

interface Secret {
  password: string;
  notes: string;
}

const COLORS = ['blue', 'green', 'yellow', 'red', 'gray'] as const;

const groupIdsOf = (c: Pick<PasswordCategory, 'groupIds'>): string[] => (Array.isArray(c.groupIds) ? (c.groupIds as unknown[]).filter((g): g is string => typeof g === 'string') : []);

/** Darf der Benutzer die Einträge dieser Kategorie sehen? */
function canAccess(req: Request, category: Pick<PasswordCategory, 'groupIds'> | null) {
  if (!category || req.user!.isAdmin) return true;
  const groups = groupIdsOf(category);
  if (!groups.length) return true;
  const mine = new Set(req.user!.groups.map((g) => g.groupId));
  return groups.some((g) => mine.has(g));
}

async function accessibleCategories(req: Request) {
  const categories = await prisma.passwordCategory.findMany({ where: { tenantId: tid(req) }, orderBy: { name: 'asc' } });
  return categories.filter((c) => canAccess(req, c));
}

/** Eintrag laden und Zugriff prüfen */
async function findEntry(req: Request, id: string) {
  const entry = await prisma.passwordEntry.findFirst({ where: { id, tenantId: tid(req) }, include: { category: true } });
  if (!entry || !canAccess(req, entry.category)) throw notFound(tr('Eintrag'));
  return entry;
}

/** Kategorie prüfen, in die ein Eintrag gelegt werden soll */
async function checkCategory(req: Request, categoryId: string | null | undefined) {
  if (!categoryId) return null;
  const category = await prisma.passwordCategory.findFirst({ where: { id: categoryId, tenantId: tid(req) } });
  if (!category || !canAccess(req, category)) throw new HttpError(400, tr('Kategorie nicht gefunden'));
  return category.id;
}

async function log(req: Request, entry: { id: string; title: string } | null, title: string, action: 'reveal' | 'create' | 'update' | 'delete' | 'export') {
  await prisma.passwordLog.create({
    data: { tenantId: tid(req), entryId: entry?.id ?? null, title, userId: req.user!.id, userName: req.user!.name, action },
  });
}

const present = (e: { id: string; title: string; username: string | null; url: string | null; categoryId: string | null; passwordChangedAt: Date; updatedAt: Date; createdAt: Date }) => ({
  id: e.id,
  title: e.title,
  username: e.username,
  url: e.url,
  categoryId: e.categoryId,
  passwordChangedAt: e.passwordChangedAt,
  updatedAt: e.updatedAt,
  createdAt: e.createdAt,
});

// ----- Übersicht -----

passwordsRouter.get('/api/passwords', requirePerm('passwords', 'view'), async (req, res) => {
  const tenantId = tid(req);
  const categories = await accessibleCategories(req);
  const ids = categories.map((c) => c.id);
  const entries = await prisma.passwordEntry.findMany({
    where: { tenantId, OR: [{ categoryId: null }, { categoryId: { in: ids } }] },
    orderBy: { title: 'asc' },
  });
  const manage = can(req.perms!, 'passwords', 'settings');
  const groups = manage ? await prisma.group.findMany({ where: { tenantId }, select: { id: true, name: true }, orderBy: { name: 'asc' } }) : [];
  const counts = new Map<string, number>();
  for (const e of entries) if (e.categoryId) counts.set(e.categoryId, (counts.get(e.categoryId) ?? 0) + 1);
  res.json({
    categories: categories.map((c) => ({ id: c.id, name: c.name, color: c.color, groupIds: groupIdsOf(c), count: counts.get(c.id) ?? 0 })),
    entries: entries.map(present),
    groups,
  });
});

// ----- Einträge -----

/** Leerer Text = löschen (null), nicht angegeben = unverändert (undefined) */
const emptyToNull = (v: string | null | undefined) => (v === undefined ? undefined : v || null);

const entrySchema = z.object({
  title: z.string().trim().min(1, msg('Titel fehlt')).max(190),
  username: z.string().trim().max(255).nullish().transform(emptyToNull),
  url: z.string().trim().max(2000).nullish().transform(emptyToNull),
  categoryId: z.string().nullish().transform(emptyToNull),
  password: z.string().max(5000),
  notes: z.string().max(20000).optional(),
});

passwordsRouter.post('/api/passwords', requirePerm('passwords', 'create'), async (req, res) => {
  const body = entrySchema.parse(req.body);
  const categoryId = await checkCategory(req, body.categoryId);
  const entry = await prisma.passwordEntry.create({
    data: {
      tenantId: tid(req),
      title: body.title,
      username: body.username,
      url: body.url,
      categoryId,
      secret: encryptJson({ password: body.password, notes: body.notes ?? '' } satisfies Secret),
      createdById: req.user!.id,
      updatedById: req.user!.id,
    },
  });
  await log(req, entry, entry.title, 'create');
  res.status(201).json(present(entry));
});

/** Massenhaftes Auslesen bremsen (z.B. mit einer gestohlenen Sitzung): höchstens 60 Passwörter in 10 Minuten pro Person */
const secretLimit = rateLimit({
  max: 60,
  windowMs: 10 * 60_000,
  // In der Demo teilen sich alle dieselbe Person
  key: (req) => `pw:${req.user!.id}${isDemo(req.user!.tenant) ? `:${req.ip}` : ''}`,
  message: msg('Zu viele Passwörter in kurzer Zeit abgerufen. Bitte in ein paar Minuten erneut versuchen.'),
});

const exportLimit = rateLimit({
  max: 5,
  windowMs: 60 * 60_000,
  key: (req) => `pw-export:${req.user!.id}`,
  message: msg('Die Passwörter wurden gerade mehrmals exportiert. Bitte in einer Stunde erneut versuchen.'),
});

/**
 * Alle Passwörter lesbar als CSV. Nur für Administratoren, weil das Limit oben hier nicht greift; jeder Export steht im Protokoll.
 * POST, damit kein Link und kein Vorausladen des Browsers den Export auslöst (und die Demo ihn sperrt).
 */
passwordsRouter.post('/api/passwords/export', requireAdmin, exportLimit, async (req, res) => {
  const entries = await prisma.passwordEntry.findMany({ where: { tenantId: tid(req) }, include: { category: { select: { name: true } } }, orderBy: { title: 'asc' } });
  // Einträge, die sich nicht entschlüsseln lassen, nicht still mit leerem Passwort ausgeben
  const unreadable: string[] = [];
  const rows = entries.flatMap((e) => {
    try {
      const secret = decryptJson<Secret>(e.secret) ?? { password: '', notes: '' };
      return [{ category: e.category?.name ?? null, title: e.title, url: e.url, username: e.username, password: secret.password, notes: secret.notes }];
    } catch {
      unreadable.push(e.title);
      return [];
    }
  });
  await log(req, null, tr('Alle Einträge ({count})', { count: rows.length }), 'export');
  res.json({ fileName: `${tr('passwoerter')}-${new Date().toISOString().slice(0, 10)}.csv`, csv: passwordsToCsv(rows), unreadable });
});

/** Passwort und Notizen eines Eintrags (wird protokolliert) */
passwordsRouter.get('/api/passwords/:id/secret', requirePerm('passwords', 'view'), secretLimit, async (req, res) => {
  const entry = await findEntry(req, String(req.params.id));
  const secret = decryptJson<Secret>(entry.secret) ?? { password: '', notes: '' };
  // Besuche in der Demo nicht festhalten
  if (isDemo(req.user!.tenant)) return void res.json(secret);
  // Mehrfaches Anzeigen innert 10 Minuten nur einmal protokollieren
  const recent = await prisma.passwordLog.findFirst({
    where: { entryId: entry.id, userId: req.user!.id, action: 'reveal', createdAt: { gt: new Date(Date.now() - 10 * 60_000) } },
    select: { id: true },
  });
  if (!recent) await log(req, entry, entry.title, 'reveal');
  res.json(secret);
});

passwordsRouter.patch('/api/passwords/:id', requirePerm('passwords', 'edit'), async (req, res) => {
  const entry = await findEntry(req, String(req.params.id));
  const body = entrySchema.partial().parse(req.body);
  const categoryId = body.categoryId === undefined ? undefined : await checkCategory(req, body.categoryId);
  const old = decryptJson<Secret>(entry.secret) ?? { password: '', notes: '' };
  const next: Secret = { password: body.password ?? old.password, notes: body.notes ?? old.notes };
  const updated = await prisma.passwordEntry.update({
    where: { id: entry.id },
    data: {
      title: body.title,
      username: body.username,
      url: body.url,
      categoryId,
      secret: encryptJson(next),
      passwordChangedAt: next.password !== old.password ? new Date() : undefined,
      updatedById: req.user!.id,
    },
  });
  await log(req, updated, updated.title, 'update');
  res.json(present(updated));
});

passwordsRouter.delete('/api/passwords/:id', requirePerm('passwords', 'delete'), async (req, res) => {
  const entry = await findEntry(req, String(req.params.id));
  await prisma.passwordEntry.delete({ where: { id: entry.id } });
  await log(req, null, entry.title, 'delete');
  res.json({ ok: true });
});

/** Verlauf eines Eintrags */
passwordsRouter.get('/api/passwords/:id/log', requirePerm('passwords', 'view'), async (req, res) => {
  const entry = await findEntry(req, String(req.params.id));
  res.json(await prisma.passwordLog.findMany({ where: { entryId: entry.id }, orderBy: { createdAt: 'desc' }, take: 30, select: { id: true, userName: true, action: true, createdAt: true } }));
});

// ----- Kategorien (Recht "Einstellungen") -----

const categorySchema = z.object({
  name: z.string().trim().min(1, msg('Name fehlt')).max(100),
  color: z.enum(COLORS).default('blue'),
  groupIds: z.array(z.string()).max(100).default([]),
});

async function validGroupIds(tenantId: string, ids: string[]) {
  if (!ids.length) return [];
  const groups = await prisma.group.findMany({ where: { tenantId, id: { in: ids } }, select: { id: true } });
  return groups.map((g) => g.id);
}

passwordsRouter.post('/api/passwords-categories', requirePerm('passwords', 'settings'), async (req, res) => {
  const body = categorySchema.parse(req.body);
  const tenantId = tid(req);
  const category = await prisma.passwordCategory.create({ data: { tenantId, name: body.name, color: body.color, groupIds: await validGroupIds(tenantId, body.groupIds) } });
  res.status(201).json({ ...category, groupIds: groupIdsOf(category), count: 0 });
});

passwordsRouter.patch('/api/passwords-categories/:id', requirePerm('passwords', 'settings'), async (req, res) => {
  const body = categorySchema.partial().parse(req.body);
  const tenantId = tid(req);
  const category = await prisma.passwordCategory.findFirst({ where: { id: String(req.params.id), tenantId } });
  if (!category || !canAccess(req, category)) throw notFound(tr('Kategorie'));
  const updated = await prisma.passwordCategory.update({
    where: { id: category.id },
    data: { name: body.name, color: body.color, groupIds: body.groupIds ? await validGroupIds(tenantId, body.groupIds) : undefined },
  });
  res.json({ ...updated, groupIds: groupIdsOf(updated) });
});

passwordsRouter.delete('/api/passwords-categories/:id', requirePerm('passwords', 'settings'), async (req, res) => {
  const category = await prisma.passwordCategory.findFirst({ where: { id: String(req.params.id), tenantId: tid(req) }, include: { _count: { select: { entries: true } } } });
  if (!category || !canAccess(req, category)) throw notFound(tr('Kategorie'));
  // Sonst würden eingeschränkte Einträge plötzlich für alle sichtbar
  if (category._count.entries) throw new HttpError(409, tr('Die Kategorie enthält noch Einträge. Bitte zuerst verschieben oder löschen.'));
  await prisma.passwordCategory.delete({ where: { id: category.id } });
  res.json({ ok: true });
});

/** Protokoll der ganzen Gemeinde (nur sichtbare Einträge bzw. gelöschte) */
passwordsRouter.get('/api/passwords-log', requirePerm('passwords', 'settings'), async (req, res) => {
  const tenantId = tid(req);
  const logs = await prisma.passwordLog.findMany({
    where: { tenantId },
    orderBy: { createdAt: 'desc' },
    take: 200,
    include: { entry: { select: { category: { select: { groupIds: true } } } } },
  });
  res.set('Cache-Control', 'no-store');
  res.json(
    logs
      .filter((l) => !l.entry || canAccess(req, l.entry.category))
      .map((l) => ({ id: l.id, entryId: l.entryId, title: l.title, userName: l.userName, action: l.action, createdAt: l.createdAt })),
  );
});

import { msg, tr } from '../lib/i18n.js';
import express, { Router, type Request } from 'express';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { requirePerm, requireUser, tid } from '../auth/middleware.js';
import { prisma } from '../db.js';
import { HttpError, notFound } from '../lib/http.js';
import { safeFetchImage } from '../lib/safeFetch.js';
import { can } from '../permissions.js';
import type { PlanningContact } from '../providers/planning/index.js';
import { mailEnabled } from '../services/mail.js';
import { reportRecipients } from '../services/material.js';
import { planningClientFor } from '../services/planning.js';
import { rentalPriceOf } from '../services/rentalMath.js';
import { checkLogo } from '../services/rentalPdf.js';
import { findRental, issueDocument, materialKey, notifyRental, presentRental, previewDocument, rentalInclude, rentedIn, shortages, type FullRental } from '../services/rentals.js';
import { getSettings } from '../settings.js';

/** Vermietung von Material: Kunden, Materiallisten, Offerten, Rechnungen, Kalender */
export const rentalsRouter = Router();

const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);

const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, msg('Ungültiges Datum'))
  .transform((v, ctx) => {
    const d = new Date(`${v}T00:00:00Z`);
    if (isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) {
      ctx.addIssue({ code: 'custom', message: tr('Ungültiges Datum') });
      return z.NEVER;
    }
    return d;
  });

const DAY = 86_400_000;
const rangeSchema = z.object({ from: day, to: day }).refine((r) => r.to >= r.from && r.to.getTime() - r.from.getTime() <= 800 * DAY, msg('Ungültiger Zeitraum'));

// ----- Material mit Mietpreis und Verfügbarkeit -----

rentalsRouter.get('/api/rental/catalog', requirePerm('rental', 'view'), async (req, res) => {
  const tenantId = tid(req);
  const [articles, groups, settings] = await Promise.all([
    prisma.article.findMany({
      where: { tenantId, status: { not: 'retired' } },
      select: { id: true, name: true, brand: true, model: true, category: true, subcategory: true, imageUrl: true, quantity: true, status: true, groupId: true, rentalPrice: true, purchases: { select: { date: true, price: true, currency: true } } },
      orderBy: [{ category: 'asc' }, { subcategory: 'asc' }, { name: 'asc' }],
    }),
    prisma.articleGroup.findMany({ where: { tenantId }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    getSettings(tenantId, 'rental'),
  ]);
  // Bilder liegen beim Material und brauchen dessen Recht
  const images = can(req.perms!, 'material', 'view');
  res.json({
    priceMode: settings.priceMode,
    vatRate: settings.vatRate,
    groups,
    articles: articles.map(({ purchases, rentalPrice, imageUrl, ...a }) => ({
      ...a,
      imageUrl: images ? imageUrl : null,
      ...rentalPriceOf({ rentalPrice: rentalPrice == null ? null : Number(rentalPrice), purchases: purchases.map((p) => ({ ...p, price: p.price == null ? null : Number(p.price) })) }, settings.percent),
    })),
  });
});

/** Schon vermietete Anzahl pro Artikel im Zeitraum */
rentalsRouter.get('/api/rental/availability', requirePerm('rental', 'view'), async (req, res) => {
  const { from, to } = rangeSchema.parse(req.query);
  const used = await rentedIn(tid(req), from, to, typeof req.query.except === 'string' ? req.query.except : undefined);
  res.json({ confirmed: Object.fromEntries(used.confirmed), offered: Object.fromEntries(used.offered) });
});

/** Kalender: wann welches Material weg ist. Auch für Personen, die nur das Material sehen (darum ohne Kunden und Preise). */
rentalsRouter.get('/api/rental/calendar', requireUser, async (req, res) => {
  if (!can(req.perms!, 'material', 'view') && !can(req.perms!, 'rental', 'view')) throw new HttpError(403, tr('Keine Berechtigung'));
  const { from, to } = rangeSchema.parse(req.query);
  const article = typeof req.query.article === 'string' ? req.query.article : undefined;
  const rentals = await prisma.rental.findMany({
    where: { tenantId: tid(req), status: { in: ['offered', 'confirmed'] }, startDate: { lte: to }, endDate: { gte: from }, ...(article ? { items: { some: { articleId: article } } } : {}) },
    select: { id: true, title: true, status: true, startDate: true, endDate: true, items: { where: { articleId: article ?? { not: null } }, select: { articleId: true, name: true, quantity: true }, orderBy: { position: 'asc' } } },
    orderBy: { startDate: 'asc' },
    take: 1000,
  });
  res.json(rentals.map((r) => ({ ...r, startDate: r.startDate.toISOString().slice(0, 10), endDate: r.endDate.toISOString().slice(0, 10) })));
});

// ----- Kunden -----

const customerSchema = z.object({
  externalId: optText(190),
  name: z.string().trim().min(1, msg('Name fehlt')).max(190),
  contact: optText(190),
  address: optText(190),
  zip: optText(16),
  city: optText(100),
  country: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/, msg('Ländercode mit zwei Buchstaben, z.B. CH'))
    .default('CH'),
  email: optText(190),
  phone: optText(60),
  notes: optText(5000),
});

async function findCustomer(req: Request) {
  const customer = await prisma.customer.findFirst({ where: { id: String(req.params.id), tenantId: tid(req) } });
  if (!customer) throw notFound(tr('Kunde'));
  return customer;
}

rentalsRouter.get('/api/rental/customers', requirePerm('rental', 'view'), async (req, res) => {
  const customers = await prisma.customer.findMany({ where: { tenantId: tid(req) }, orderBy: { name: 'asc' }, include: { _count: { select: { rentals: true } } } });
  res.json(customers.map(({ _count, ...c }) => ({ ...c, rentalCount: _count.rentals })));
});

rentalsRouter.post('/api/rental/customers', requirePerm('rental', 'create'), async (req, res) => {
  res.status(201).json(await prisma.customer.create({ data: { ...customerSchema.parse(req.body), tenantId: tid(req) } }));
});

rentalsRouter.put('/api/rental/customers/:id', requirePerm('rental', 'edit'), async (req, res) => {
  const customer = await findCustomer(req);
  res.json(await prisma.customer.update({ where: { id: customer.id }, data: customerSchema.parse(req.body) }));
});

rentalsRouter.delete('/api/rental/customers/:id', requirePerm('rental', 'delete'), async (req, res) => {
  const customer = await findCustomer(req);
  if (await prisma.rental.count({ where: { customerId: customer.id } })) throw new HttpError(409, tr('Zu diesem Kunden gibt es Vermietungen'));
  await prisma.customer.delete({ where: { id: customer.id } });
  res.json({ ok: true });
});

const COUNTRIES: Record<string, string> = { schweiz: 'CH', suisse: 'CH', svizzera: 'CH', switzerland: 'CH', liechtenstein: 'LI', deutschland: 'DE', germany: 'DE', österreich: 'AT', austria: 'AT', frankreich: 'FR', france: 'FR', italien: 'IT', italia: 'IT', italy: 'IT' };
const countryCode = (v: string | undefined) => {
  const s = (v ?? '').trim();
  return /^[a-z]{2}$/i.test(s) ? s.toUpperCase() : (COUNTRIES[s.toLowerCase()] ?? 'CH');
};
const presentContact = ({ logoUrl, ...c }: PlanningContact) => ({ ...c, country: countryCode(c.country), hasLogo: Boolean(logoUrl) });

/** Personen im Planungstool suchen (mit den Rechten der angemeldeten Person) */
rentalsRouter.get('/api/rental/people', requirePerm('rental', 'create'), async (req, res) => {
  const q = String(req.query.q ?? '').trim();
  if (q.length < 2) return void res.json([]);
  const people = await (await planningClientFor(req.user!)).searchPeople(q);
  res.json(people.map(({ externalId, name, email }) => ({ externalId, name, email })));
});

rentalsRouter.get('/api/rental/people/:id', requirePerm('rental', 'create'), async (req, res) => {
  const client = await planningClientFor(req.user!);
  res.json(presentContact(await client.getPersonContact(String(req.params.id))));
});

// ----- Absender (Einstellungen) -----

rentalsRouter.get('/api/rental/org-contact', requirePerm('rental', 'settings'), async (req, res) => {
  res.json(presentContact(await (await planningClientFor(req.user!)).getOrgContact()));
});

const LOGO_TYPES = ['image/png', 'image/jpeg'];
const MAX_LOGO = 2 * 1024 * 1024;

async function saveLogo(tenantId: string, data: Buffer, mimeType: string) {
  if (!LOGO_TYPES.includes(mimeType)) throw new HttpError(400, tr('Das Logo muss ein PNG oder JPG sein'));
  try {
    checkLogo(data);
  } catch {
    throw new HttpError(400, tr('Dieses Bild lässt sich nicht in ein PDF einfügen. Bitte als normales PNG oder JPG speichern.'));
  }
  const file = { mimeType, data: new Uint8Array(data) };
  await prisma.rentalLogo.upsert({ where: { tenantId }, create: { tenantId, ...file }, update: file });
}

rentalsRouter.get('/api/rental/logo', requirePerm('rental', 'view'), async (req, res) => {
  const logo = await prisma.rentalLogo.findUnique({ where: { tenantId: tid(req) } });
  if (!logo) throw notFound(tr('Logo'));
  res.setHeader('Content-Type', logo.mimeType);
  res.setHeader('Cache-Control', 'private, no-cache');
  res.send(Buffer.from(logo.data));
});

rentalsRouter.put('/api/rental/logo', requirePerm('rental', 'settings'), express.raw({ type: () => true, limit: MAX_LOGO }), async (req, res) => {
  const data = req.body as Buffer;
  if (!Buffer.isBuffer(data) || !data.length) throw new HttpError(400, tr('Die Datei ist leer'));
  await saveLogo(tid(req), data, String(req.headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase());
  res.json({ ok: true });
});

rentalsRouter.post('/api/rental/logo/from-planning', requirePerm('rental', 'settings'), async (req, res) => {
  const { logoUrl } = await (await planningClientFor(req.user!)).getOrgContact();
  if (!logoUrl) throw new HttpError(404, tr('Im Planungstool ist kein Logo hinterlegt'));
  const img = await safeFetchImage(logoUrl, { maxBytes: MAX_LOGO });
  await saveLogo(tid(req), img.data, img.contentType);
  res.json({ ok: true });
});

rentalsRouter.delete('/api/rental/logo', requirePerm('rental', 'settings'), async (req, res) => {
  await prisma.rentalLogo.deleteMany({ where: { tenantId: tid(req) } });
  res.json({ ok: true });
});

rentalsRouter.get('/api/rental/recipients', requirePerm('rental', 'view'), async (req, res) => {
  res.json({ ...(await reportRecipients(tid(req), 'rental')), mailEnabled: mailEnabled() });
});

// ----- Vermietungen -----

const itemSchema = z.object({
  articleId: z.string().max(40).nullish().transform((v) => v || null),
  name: z.string().trim().min(1, msg('Bezeichnung fehlt')).max(255),
  description: optText(500),
  quantity: z.coerce.number().int().min(1, msg('Die Anzahl muss mindestens 1 sein')).max(100_000),
  unitPrice: z.coerce.number().min(0).max(1_000_000),
  perDay: z.boolean(),
});

const rentalSchema = z
  .object({
    title: z.string().trim().min(1, msg('Titel fehlt')).max(190),
    customerId: z.string().max(40).nullish().transform((v) => v || null),
    startDate: day,
    endDate: day,
    days: z.coerce.number().int().min(1).max(3650),
    discountPercent: z.coerce.number().min(0).max(100).default(0),
    notes: optText(10_000),
    items: z.array(itemSchema).max(500),
  })
  .refine((r) => r.endDate >= r.startDate, { message: msg('Das Ende liegt vor dem Beginn'), path: ['endDate'] });

/** Kunde und Artikel müssen zur Gemeinde gehören */
async function checkRefs(tenantId: string, body: z.output<typeof rentalSchema>) {
  if (body.customerId && !(await prisma.customer.count({ where: { id: body.customerId, tenantId } }))) throw new HttpError(400, tr('Kunde nicht gefunden'));
  const ids = [...new Set(body.items.map((i) => i.articleId).filter((id): id is string => Boolean(id)))];
  if (ids.length && (await prisma.article.count({ where: { tenantId, id: { in: ids } } })) !== ids.length) throw new HttpError(400, tr('Ein Artikel der Liste existiert nicht mehr'));
}

const present = async (r: FullRental) => ({ ...presentRental(r, await getSettings(r.tenantId, 'rental')), shortages: r.status === 'cancelled' ? [] : await shortages(r) });

rentalsRouter.get('/api/rental/rentals', requirePerm('rental', 'view'), async (req, res) => {
  const [rentals, settings] = await Promise.all([
    prisma.rental.findMany({ where: { tenantId: tid(req) }, include: rentalInclude, orderBy: { startDate: 'desc' }, take: 1000 }),
    getSettings(tid(req), 'rental'),
  ]);
  res.json(
    rentals.map((r) => {
      const { id, title, status, startDate, endDate, total, offerNumber, invoiceNumber, invoiceDue, paidAt } = presentRental(r, settings);
      return { id, title, status, startDate, endDate, total, offerNumber, invoiceNumber, invoiceDue, paidAt, customer: r.customer?.name ?? null, itemCount: r.items.length };
    }),
  );
});

rentalsRouter.get('/api/rental/rentals/:id', requirePerm('rental', 'view'), async (req, res) => {
  res.json(await present(await findRental(tid(req), String(req.params.id))));
});

rentalsRouter.post('/api/rental/rentals', requirePerm('rental', 'create'), async (req, res) => {
  const body = rentalSchema.parse(req.body);
  const tenantId = tid(req);
  await checkRefs(tenantId, body);
  const { items, ...data } = body;
  const { id } = await prisma.rental.create({ data: { ...data, tenantId, createdById: req.user!.id, items: { create: items.map((i, position) => ({ ...i, position })) } }, select: { id: true } });
  res.status(201).json(await present(await findRental(tenantId, id)));
});

rentalsRouter.put('/api/rental/rentals/:id', requirePerm('rental', 'edit'), async (req, res) => {
  const body = rentalSchema.parse(req.body);
  const tenantId = tid(req);
  const before = await findRental(tenantId, String(req.params.id));
  await checkRefs(tenantId, body);
  const { items, ...data } = body;
  await prisma.$transaction(async (tx) => {
    // Bedingung in derselben Abfrage: eine gleichzeitig erstellte Rechnung bleibt unverändert
    const { count } = await tx.rental.updateMany({ where: { id: before.id, tenantId, invoiceNumber: null }, data });
    if (!count) throw new HttpError(409, tr('Die Rechnung ist schon erstellt. Zum Ändern bitte zuerst die Rechnung stornieren.'));
    await tx.rentalItem.deleteMany({ where: { rentalId: before.id } });
    await tx.rentalItem.createMany({ data: items.map((i, position) => ({ ...i, position, rentalId: before.id })) });
  });
  const after = await findRental(tenantId, before.id);
  // Bei einer definitiven Vermietung betrifft ein anderer Zeitraum oder anderes Material die Verantwortlichen
  const notified = after.status === 'confirmed' && materialKey(before) !== materialKey(after) ? await notifyRental(after, 'changed') : null;
  res.json({ ...(await present(after)), notified });
});

/** Texte für Offerte oder Rechnung dieser Vermietung (null = Standardtext) */
rentalsRouter.patch('/api/rental/rentals/:id/texts', requirePerm('rental', 'edit'), async (req, res) => {
  const text = z.string().max(5000).nullable().optional();
  const data = z.object({ offerIntro: text, offerTerms: text, invoiceIntro: text, invoiceTerms: text }).parse(req.body);
  const rental = await findRental(tid(req), String(req.params.id));
  if (rental.invoiceNumber) throw new HttpError(409, tr('Die Rechnung ist schon erstellt'));
  await prisma.rental.update({ where: { id: rental.id }, data });
  res.json(await present(await findRental(rental.tenantId, rental.id)));
});

rentalsRouter.post('/api/rental/rentals/:id/status', requirePerm('rental', 'edit'), async (req, res) => {
  const { status, force } = z.object({ status: z.enum(['draft', 'confirmed', 'cancelled']), force: z.boolean().default(false) }).parse(req.body);
  const rental = await findRental(tid(req), String(req.params.id));
  if (rental.status === status) return void res.json({ ...(await present(rental)), notified: null });
  if (rental.invoiceNumber) throw new HttpError(409, tr('Bitte zuerst die Rechnung stornieren'));
  if (status === 'confirmed') {
    if (!rental.items.length) throw new HttpError(400, tr('Die Materialliste ist leer'));
    const missing = await shortages(rental);
    if (missing.length && !force) throw new HttpError(409, tr('Nicht genug vorhanden: {value}', { value: missing.map((m) => tr('{name} ({wanted} gewünscht, {free} frei)', { name: m.name, wanted: m.wanted, free: m.free })).join(', ') }), 'shortage');
  }
  // Nur wer den Status wirklich ändert, löst die E-Mail aus (Doppelklick)
  const { count } = await prisma.rental.updateMany({ where: { id: rental.id, status: rental.status, invoiceNumber: null }, data: { status: status === 'draft' && rental.offerNumber ? 'offered' : status } });
  const after = await findRental(rental.tenantId, rental.id);
  const event = !count ? null : status === 'confirmed' ? 'confirmed' : rental.status === 'confirmed' ? (status === 'cancelled' ? 'cancelled' : 'released') : null;
  res.json({ ...(await present(after)), notified: event ? await notifyRental(after, event) : null });
});

rentalsRouter.delete('/api/rental/rentals/:id', requirePerm('rental', 'delete'), async (req, res) => {
  const rental = await findRental(tid(req), String(req.params.id));
  if (rental.documents.some((d) => d.kind === 'invoice')) throw new HttpError(409, tr('Zu dieser Vermietung gibt es eine Rechnung. Rechnungen müssen aufbewahrt werden; die Vermietung lässt sich stattdessen absagen.'));
  await prisma.rental.delete({ where: { id: rental.id } });
  if (rental.status === 'confirmed') await notifyRental(rental, 'cancelled');
  res.json({ ok: true });
});

const kindSchema = z.enum(['offer', 'invoice']);

function sendPdf(res: express.Response, pdf: Buffer, name: string) {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${name}.pdf"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(pdf);
}

rentalsRouter.get('/api/rental/rentals/:id/preview', requirePerm('rental', 'view'), async (req, res) => {
  const kind = kindSchema.parse(req.query.kind);
  sendPdf(res, await previewDocument(await findRental(tid(req), String(req.params.id)), kind), tr('Vorschau'));
});

rentalsRouter.post('/api/rental/rentals/:id/documents', requirePerm('rental', 'edit'), async (req, res) => {
  const { kind } = z.object({ kind: kindSchema }).parse(req.body);
  await issueDocument(tid(req), String(req.params.id), kind, req.user!.id);
  res.status(201).json(await present(await findRental(tid(req), String(req.params.id))));
});

rentalsRouter.get('/api/rental/documents/:id', requirePerm('rental', 'view'), async (req, res) => {
  const doc = await prisma.rentalDocument.findFirst({ where: { id: String(req.params.id), tenantId: tid(req) } });
  if (!doc) throw notFound(tr('Dokument'));
  sendPdf(res, Buffer.from(doc.data), doc.number);
});

/** Rechnung stornieren: das PDF bleibt erhalten, danach lässt sich alles wieder ändern und neu verrechnen */
rentalsRouter.post('/api/rental/rentals/:id/void-invoice', requirePerm('rental', 'edit'), async (req, res) => {
  const rental = await findRental(tid(req), String(req.params.id));
  if (!rental.invoiceNumber) throw new HttpError(409, tr('Es gibt keine gültige Rechnung'));
  if (rental.paidAt) throw new HttpError(409, tr('Die Rechnung ist als bezahlt markiert'));
  await prisma.$transaction([
    prisma.rentalDocument.updateMany({ where: { rentalId: rental.id, kind: 'invoice', voidedAt: null }, data: { voidedAt: new Date() } }),
    prisma.rental.update({ where: { id: rental.id }, data: { invoiceNumber: null, invoiceDue: null } }),
  ]);
  res.json(await present(await findRental(rental.tenantId, rental.id)));
});

rentalsRouter.post('/api/rental/rentals/:id/paid', requirePerm('rental', 'edit'), async (req, res) => {
  const { paid } = z.object({ paid: z.boolean() }).parse(req.body);
  const rental = await findRental(tid(req), String(req.params.id));
  if (!rental.invoiceNumber) throw new HttpError(409, tr('Es gibt keine gültige Rechnung'));
  await prisma.rental.update({ where: { id: rental.id }, data: { paidAt: paid ? new Date() : null } satisfies Prisma.RentalUpdateInput });
  res.json(await present(await findRental(rental.tenantId, rental.id)));
});

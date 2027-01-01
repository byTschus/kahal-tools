import { msg, tr, withLanguage } from '../lib/i18n.js';
import { LANGUAGE_FIELDS, tenantLanguage, userLanguage } from './language.js';
import type { Prisma } from '@prisma/client';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { HttpError, notFound } from '../lib/http.js';
import { render } from '../lib/template.js';
import { getSettings, type Settings } from '../settings.js';
import { mailEnabled, sendMail } from './mail.js';
import { composeMail, firstNameOf } from './mailTemplates.js';
import { reportRecipients } from './material.js';
import { documentNumber, peakUsage, rentalTotals, type Booking } from './rentalMath.js';
import { fmtDay, renderRentalPdf, type PdfAddress } from './rentalPdf.js';

/** Vermietungen: laden, Verfügbarkeit prüfen, Offerten und Rechnungen erstellen, Verantwortliche benachrichtigen */

const DAY = 86_400_000;

export type DocumentKind = 'offer' | 'invoice';

export const rentalInclude = {
  customer: true,
  items: { orderBy: { position: 'asc' } },
  documents: { select: { id: true, kind: true, number: true, total: true, createdAt: true, voidedAt: true }, orderBy: { createdAt: 'desc' } },
} satisfies Prisma.RentalInclude;
export type FullRental = Prisma.RentalGetPayload<{ include: typeof rentalInclude }>;

export async function findRental(tenantId: string, id: string): Promise<FullRental> {
  const rental = await prisma.rental.findFirst({ where: { id, tenantId }, include: rentalInclude });
  if (!rental) throw notFound(tr('Vermietung'));
  return rental;
}

const pricedItems = (r: Pick<FullRental, 'items'>) => r.items.map((i) => ({ name: i.name, description: i.description, quantity: i.quantity, unitPrice: Number(i.unitPrice), perDay: i.perDay }));

export const totalsOf = (r: Pick<FullRental, 'items' | 'days' | 'discountPercent'>, settings: Settings<'rental'>) => rentalTotals(pricedItems(r), r.days, Number(r.discountPercent), settings.vatRate);

const isoDay = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

export function presentRental(r: FullRental, settings: Settings<'rental'>) {
  const invoice = r.invoiceNumber ? r.documents.find((d) => d.kind === 'invoice' && !d.voidedAt) : undefined;
  return {
    ...r,
    startDate: isoDay(r.startDate)!,
    endDate: isoDay(r.endDate)!,
    invoiceDue: isoDay(r.invoiceDue),
    discountPercent: Number(r.discountPercent),
    items: r.items.map((i) => ({ ...i, unitPrice: Number(i.unitPrice) })),
    documents: r.documents.map((d) => ({ ...d, total: Number(d.total) })),
    // Nach der Rechnung zählt deren Betrag (die Einstellungen können sich ändern)
    total: invoice ? Number(invoice.total) : totalsOf(r, settings).total,
  };
}

// ----- Verfügbarkeit -----

/** Vermietetes Material im Zeitraum. "offered" sind Offerten, die noch nicht bestätigt sind. */
export async function rentedIn(tenantId: string, from: Date, to: Date, exceptRental?: string) {
  const items = await prisma.rentalItem.findMany({
    where: {
      articleId: { not: null },
      rental: { tenantId, status: { in: ['confirmed', 'offered'] }, startDate: { lte: to }, endDate: { gte: from }, ...(exceptRental ? { id: { not: exceptRental } } : {}) },
    },
    select: { articleId: true, quantity: true, rental: { select: { status: true, startDate: true, endDate: true } } },
  });
  const bookings = (status: string): Booking[] =>
    items.filter((i) => i.rental.status === status).map((i) => ({ articleId: i.articleId!, quantity: i.quantity, from: i.rental.startDate, to: i.rental.endDate }));
  return { confirmed: peakUsage(bookings('confirmed'), from, to), offered: peakUsage(bookings('offered'), from, to) };
}

/** Material, von dem für diese Vermietung nicht genug vorhanden ist */
export async function shortages(rental: FullRental) {
  const wanted = new Map<string, number>();
  for (const i of rental.items) if (i.articleId) wanted.set(i.articleId, (wanted.get(i.articleId) ?? 0) + i.quantity);
  if (!wanted.size) return [];
  const [articles, used] = await Promise.all([
    prisma.article.findMany({ where: { tenantId: rental.tenantId, id: { in: [...wanted.keys()] } }, select: { id: true, name: true, quantity: true } }),
    rentedIn(rental.tenantId, rental.startDate, rental.endDate, rental.id),
  ]);
  return articles
    .map((a) => ({ name: a.name, wanted: wanted.get(a.id)!, free: Math.max(0, a.quantity - (used.confirmed.get(a.id) ?? 0)) }))
    .filter((a) => a.wanted > a.free);
}

// ----- Offerte und Rechnung -----

/** Heute in der Zeitzone der Gemeinde, als Datum ohne Uhrzeit */
export const todayIn = (timeZone: string) => new Date(`${new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())}T00:00:00Z`);

/** Was für ein Dokument noch fehlt, verständlich formuliert */
function checkComplete(rental: FullRental, settings: Settings<'rental'>, kind: DocumentKind) {
  const { sender } = settings;
  if (!sender.name || !sender.address || !sender.zip || !sender.city) throw new HttpError(400, tr('In den Einstellungen unter „Vermietung“ fehlen Name oder Adresse der Gemeinde'), 'rental-settings');
  if (kind === 'invoice' && !settings.iban) throw new HttpError(400, tr('In den Einstellungen unter „Vermietung“ fehlt die IBAN für die QR-Rechnung'), 'rental-settings');
  if (!rental.customer) throw new HttpError(400, tr('Bitte zuerst eine Kundin oder einen Kunden wählen'));
  if (!rental.items.length) throw new HttpError(400, tr('Die Materialliste ist leer'));
  if (kind === 'invoice' && totalsOf(rental, settings).total <= 0) throw new HttpError(400, tr('Der Rechnungsbetrag ist 0. Bitte zuerst Preise eintragen.'));
}

async function buildPdf(rental: FullRental, kind: DocumentKind, number: string, preview: boolean, settings: Settings<'rental'>) {
  const [tenant, logo] = await Promise.all([
    prisma.tenant.findUniqueOrThrow({ where: { id: rental.tenantId }, select: { name: true, ...LANGUAGE_FIELDS } }),
    prisma.rentalLogo.findUnique({ where: { tenantId: rental.tenantId } }),
  ]);
  const date = todayIn(tenant.timeZone);
  const dueDate = new Date(date.getTime() + (kind === 'offer' ? settings.offerValidDays : settings.paymentDays) * DAY);
  const customer = rental.customer as PdfAddress;
  const vars = {
    kunde: customer.contact || customer.name,
    gemeinde: settings.sender.name || tenant.name,
    titel: rental.title,
    von: fmtDay(rental.startDate),
    bis: fmtDay(rental.endDate),
    tage: String(rental.days),
    nummer: number,
    gueltigBis: fmtDay(dueDate),
    zahlbarBis: fmtDay(dueDate),
  };
  const [intro, terms] = kind === 'offer' ? [rental.offerIntro ?? settings.offerIntro, rental.offerTerms ?? settings.offerTerms] : [rental.invoiceIntro ?? settings.invoiceIntro, rental.invoiceTerms ?? settings.invoiceTerms];
  // Offerte und Rechnung gehen an Kunden: immer in der Sprache der Gemeinde
  const pdf = await withLanguage(tenantLanguage(tenant), () => renderRentalPdf({
    kind,
    number,
    preview,
    title: rental.title,
    date,
    dueDate,
    from: rental.startDate,
    to: rental.endDate,
    days: rental.days,
    customer,
    items: pricedItems(rental),
    discountPercent: Number(rental.discountPercent),
    intro: render(intro, vars),
    terms: render(terms, vars),
    settings,
    logo: logo ? Buffer.from(logo.data) : null,
  }));
  return { pdf, date, dueDate };
}

export async function previewDocument(rental: FullRental, kind: DocumentKind) {
  const settings = await getSettings(rental.tenantId, 'rental');
  checkComplete(rental, settings, kind);
  return (await buildPdf(rental, kind, tr('Vorschau'), true, settings)).pdf;
}

/**
 * Offerte oder Rechnung erstellen: vergibt die Nummer und bewahrt das PDF unverändert auf.
 * Eine Offerte kann mehrmals erstellt werden (gleiche Nummer), eine Rechnung nur einmal, bis sie storniert ist.
 */
export async function issueDocument(tenantId: string, id: string, kind: DocumentKind, userId: string) {
  const settings = await getSettings(tenantId, 'rental');
  await prisma.$transaction(
    async (tx) => {
      // Sperrt die Vermietung: zwei gleichzeitige Klicks ergeben nicht zwei Rechnungen
      await tx.$queryRaw`SELECT id FROM Rental WHERE id = ${id} AND tenantId = ${tenantId} FOR UPDATE`;
      const rental = await tx.rental.findFirst({ where: { id, tenantId }, include: rentalInclude });
      if (!rental) throw notFound(tr('Vermietung'));
      if (rental.status === 'cancelled') throw new HttpError(409, tr('Die Vermietung ist abgesagt'));
      if (rental.invoiceNumber) throw new HttpError(409, tr('Es gibt schon die Rechnung {invoiceNumber}', { invoiceNumber: rental.invoiceNumber }));
      if (kind === 'invoice' && rental.status !== 'confirmed') throw new HttpError(409, tr('Eine Rechnung gibt es erst, wenn die Vermietung definitiv ist'));
      checkComplete(rental, settings, kind);
      let number = kind === 'offer' ? rental.offerNumber : null;
      if (!number) {
        const { timeZone } = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { timeZone: true } });
        const year = todayIn(timeZone).getUTCFullYear();
        // In einem Schritt erhöhen, damit keine Nummer doppelt vergeben wird
        await tx.$executeRaw`INSERT INTO RentalCounter (tenantId, kind, year, last) VALUES (${tenantId}, ${kind}, ${year}, 1) ON DUPLICATE KEY UPDATE last = last + 1`;
        const { last } = await tx.rentalCounter.findUniqueOrThrow({ where: { tenantId_kind_year: { tenantId, kind, year } } });
        number = documentNumber(kind, year, last);
      }
      const { pdf, dueDate } = await buildPdf(rental, kind, number, false, settings);
      await tx.rentalDocument.create({ data: { tenantId, rentalId: id, kind, number, total: totalsOf(rental, settings).total, data: new Uint8Array(pdf), createdById: userId } });
      await tx.rental.update({
        where: { id },
        data: kind === 'offer' ? { offerNumber: number, ...(rental.status === 'draft' ? { status: 'offered' } : {}) } : { invoiceNumber: number, invoiceDue: dueDate },
      });
    },
    { timeout: 30_000 },
  );
}

// ----- Benachrichtigung -----

const EVENTS = { confirmed: msg('Material ist vermietet'), changed: msg('Vermietung geändert'), cancelled: msg('Vermietung abgesagt'), released: msg('Vermietung nicht mehr definitiv') } as const;

/** Material und Zeitraum als Text: daran erkennt man, ob eine Änderung die Verantwortlichen betrifft */
export const materialKey = (r: FullRental) => JSON.stringify([isoDay(r.startDate), isoDay(r.endDate), r.items.filter((i) => i.articleId).map((i) => `${i.articleId}:${i.quantity}`).sort()]);

/** E-Mail an alle mit dem Recht "Vermietung → Meldungen erhalten"; liefert die Anzahl der Empfänger */
export async function notifyRental(rental: FullRental, event: keyof typeof EVENTS): Promise<number> {
  if (!mailEnabled()) return 0;
  const [tenant, { users }] = await Promise.all([prisma.tenant.findUniqueOrThrow({ where: { id: rental.tenantId }, select: { name: true, ...LANGUAGE_FIELDS } }), reportRecipients(rental.tenantId, 'rental')]);
  const material = rental.items.filter((i) => i.articleId).map((i) => `- ${i.quantity} × ${i.name}`);
  const from = fmtDay(rental.startDate);
  const to = fmtDay(rental.endDate);
  let notified = 0;
  for (const u of users) {
    if (!u.email) continue;
    try {
      const mail = await withLanguage(userLanguage(u, tenant), () => composeMail(
        'rental',
        { vorname: firstNameOf(u.name), gemeinde: tenant.name, was: tr(EVENTS[event]), titel: rental.title, kunde: rental.customer?.name ?? '–', zeitraum: from === to ? from : tr('{from} bis {to}', { from, to }), material: material.join('\n') || tr('- Kein Material aus dem Bestand') },
        `${config.appUrl}/material?tab=rentals&rental=${rental.id}`,
      ));
      await sendMail({ to: u.email, ...mail });
      notified++;
    } catch (err) {
      console.warn(`[vermietung] Nachricht an ${u.email} fehlgeschlagen:`, err instanceof Error ? err.message : err);
    }
  }
  return notified;
}

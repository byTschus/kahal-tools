/** Berechnungen zu Vermietungen: Preise, Summen, Verfügbarkeit, Referenznummern. Ohne Datenbank, damit sie sich testen lassen. */
import { calculateQRReferenceChecksum, calculateSCORReferenceChecksum, isQRIBAN } from 'swissqrbill/utils';

const DAY = 86_400_000;

/** Auf 5 Rappen runden (über ganze Rappen, um Rundungsfehler von Kommazahlen zu vermeiden) */
export const round05 = (v: number) => Math.round(Math.round(v * 1000) / 50) / 20;
const round01 = (v: number) => Math.round(Math.round(v * 1000) / 10) / 100;

/** Tage eines Zeitraums, erster und letzter Tag eingeschlossen */
export const daysBetween = (from: Date, to: Date) => Math.round((to.getTime() - from.getTime()) / DAY) + 1;

interface Purchase {
  date: Date | null;
  price: number | null;
  currency: string;
}

/** Neupreis: Stückpreis des neusten Kaufs in Franken */
export function newPriceOf(purchases: Purchase[]): number | null {
  const priced = purchases.filter((p) => p.price != null && p.currency === 'CHF');
  return priced.sort((a, b) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0))[0]?.price ?? null;
}

/** Mietpreis pro Stück: eigener Preis des Artikels, sonst Prozentsatz des Neupreises; null = kein Preis bekannt */
export function rentalPriceOf(article: { rentalPrice: number | null; purchases: Purchase[] }, percent: number): { price: number | null; source: 'own' | 'percent' | null; newPrice: number | null } {
  const newPrice = newPriceOf(article.purchases);
  if (article.rentalPrice != null) return { price: article.rentalPrice, source: 'own', newPrice };
  if (newPrice == null) return { price: null, source: null, newPrice };
  return { price: round05((newPrice * percent) / 100), source: 'percent', newPrice };
}

export interface PricedItem {
  quantity: number;
  unitPrice: number;
  perDay: boolean;
}

export const lineTotal = (i: PricedItem, days: number) => round05(i.quantity * i.unitPrice * (i.perDay ? days : 1));

export function rentalTotals(items: PricedItem[], days: number, discountPercent: number, vatRate: number) {
  const subtotal = round01(items.reduce((sum, i) => sum + lineTotal(i, days), 0));
  const discount = round05((subtotal * discountPercent) / 100);
  const net = round01(subtotal - discount);
  const vat = round01((net * vatRate) / 100);
  return { subtotal, discount, net, vat, total: round01(net + vat) };
}

export interface Booking {
  articleId: string;
  quantity: number;
  from: Date;
  to: Date;
}

/** Höchste gleichzeitig vermietete Anzahl je Artikel im Zeitraum (zwei Vermietungen nacheinander zählen nicht zusammen) */
export function peakUsage(bookings: Booking[], from: Date, to: Date): Map<string, number> {
  const byArticle = new Map<string, Booking[]>();
  for (const b of bookings) if (b.from <= to && b.to >= from) byArticle.set(b.articleId, [...(byArticle.get(b.articleId) ?? []), b]);
  const out = new Map<string, number>();
  for (const [id, list] of byArticle) {
    // Ein Höchststand beginnt immer am ersten Tag des Zeitraums oder mit dem Beginn einer Vermietung
    const starts = [from, ...list.map((b) => b.from).filter((d) => d > from)];
    out.set(id, Math.max(...starts.map((d) => list.filter((b) => b.from <= d && b.to >= d).reduce((sum, b) => sum + b.quantity, 0))));
  }
  return out;
}

export const documentNumber = (kind: 'offer' | 'invoice', year: number, n: number) => `${kind === 'offer' ? 'OF' : 'RE'}-${year}-${String(n).padStart(3, '0')}`;

/** Referenz der QR-Rechnung: mit QR-IBAN eine QR-Referenz (27 Ziffern), sonst eine Creditor Reference (RF…) */
export function paymentReference(iban: string, invoiceNumber: string, prefix = ''): string {
  if (isQRIBAN(iban)) {
    const body = prefix + invoiceNumber.replace(/\D/g, '').padStart(26 - prefix.length, '0');
    return body + calculateQRReferenceChecksum(body);
  }
  const body = invoiceNumber.replace(/[^0-9A-Z]/gi, '').toUpperCase();
  return `RF${calculateSCORReferenceChecksum(body)}${body}`;
}

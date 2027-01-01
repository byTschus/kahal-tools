/** Summen einer Vermietung für die Anzeige beim Bearbeiten. Massgebend rechnet der Server (services/rentalMath.ts), gleiche Rundung. */
export const round05 = (v: number) => Math.round(Math.round(v * 1000) / 50) / 20;
const round01 = (v: number) => Math.round(Math.round(v * 1000) / 10) / 100;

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

/** Tage eines Zeitraums (JJJJ-MM-TT), erster und letzter Tag eingeschlossen */
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;

/** Heute als JJJJ-MM-TT */
export const today = () => new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

/** QR-IBAN: Die Bank verlangt dann eine QR-Referenz */
export const isQrIban = (iban: string) => /^(CH|LI)\d{2}3[01]\d{3}/.test(iban.replace(/\s/g, '').toUpperCase());

interface Span {
  startDate: string;
  endDate: string;
}

/** Verteilt sich überschneidende Balken des Kalenders auf Zeilen; liefert die Zeile je Eintrag */
export function lanes(list: Span[]): number[] {
  const ends: string[] = [];
  return list.map((s) => {
    const free = ends.findIndex((end) => end < s.startDate);
    const lane = free < 0 ? ends.length : free;
    ends[lane] = s.endDate;
    return lane;
  });
}

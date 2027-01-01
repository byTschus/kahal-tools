import { locale, tr } from '../../lib/i18n';
export type RentalStatus = 'draft' | 'offered' | 'confirmed' | 'cancelled';
export type DocumentKind = 'offer' | 'invoice';

export interface Customer {
  id: string;
  externalId: string | null;
  name: string;
  contact: string | null;
  address: string | null;
  zip: string | null;
  city: string | null;
  country: string;
  email: string | null;
  phone: string | null;
  notes: string | null;
  rentalCount?: number;
}

export interface RentalSummary {
  id: string;
  title: string;
  status: RentalStatus;
  startDate: string;
  endDate: string;
  total: number;
  offerNumber: string | null;
  invoiceNumber: string | null;
  invoiceDue: string | null;
  paidAt: string | null;
  customer: string | null;
  itemCount: number;
}

export interface Rental extends Omit<RentalSummary, 'customer' | 'itemCount'> {
  customerId: string | null;
  customer: Customer | null;
  days: number;
  discountPercent: number;
  notes: string | null;
  offerIntro: string | null;
  offerTerms: string | null;
  invoiceIntro: string | null;
  invoiceTerms: string | null;
  items: { id: string; articleId: string | null; name: string; description: string | null; quantity: number; unitPrice: number; perDay: boolean }[];
  documents: { id: string; kind: DocumentKind; number: string; total: number; createdAt: string; voidedAt: string | null }[];
  /** Material, von dem im Zeitraum nicht genug vorhanden ist */
  shortages: { name: string; wanted: number; free: number }[];
  /** Anzahl benachrichtigter Personen (null = keine Nachricht nötig) */
  notified?: number | null;
}

export interface CatalogArticle {
  id: string;
  name: string;
  brand: string | null;
  model: string | null;
  category: string | null;
  subcategory: string | null;
  imageUrl: string | null;
  quantity: number;
  status: 'ok' | 'defect' | 'repair';
  groupId: string | null;
  price: number | null;
  source: 'own' | 'percent' | null;
  newPrice: number | null;
}

export interface Catalog {
  priceMode: 'day' | 'rental';
  vatRate: number;
  groups: { id: string; name: string }[];
  articles: CatalogArticle[];
}

export interface CalendarRental {
  id: string;
  title: string;
  status: 'offered' | 'confirmed';
  startDate: string;
  endDate: string;
  items: { articleId: string | null; name: string; quantity: number }[];
}

/** Adresse aus dem Planungstool */
export interface PlanningContact {
  name: string;
  email?: string;
  phone?: string;
  address?: string;
  zip?: string;
  city?: string;
  country: string;
  website?: string;
  hasLogo: boolean;
}

export interface RentalSettingsData {
  priceMode: 'day' | 'rental';
  percent: number;
  vatRate: number;
  vatNumber: string;
  offerValidDays: number;
  paymentDays: number;
  sender: { name: string; address: string; zip: string; city: string; country: string; email: string; phone: string; website: string };
  iban: string;
  referencePrefix: string;
  offerIntro: string;
  offerTerms: string;
  invoiceIntro: string;
  invoiceTerms: string;
}

/** Stand einer Vermietung in einem Wort, inklusive Rechnung */
export function rentalState(r: Pick<RentalSummary, 'status' | 'invoiceNumber' | 'invoiceDue' | 'paidAt'>, today: string): { label: string; color?: 'green' | 'red' | 'blue' | 'yellow' } {
  if (r.status === 'cancelled') return { label: tr('Abgesagt') };
  if (r.paidAt) return { label: tr('Bezahlt'), color: 'green' };
  if (r.invoiceNumber) return r.invoiceDue && r.invoiceDue < today ? { label: tr('Überfällig'), color: 'red' } : { label: tr('Rechnung offen'), color: 'yellow' };
  if (r.status === 'confirmed') return { label: tr('Definitiv'), color: 'green' };
  return r.status === 'offered' ? { label: tr('Offerte'), color: 'blue' } : { label: tr('Entwurf') };
}

export const chf = (v: number) => v.toLocaleString(locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const short = (d: string) => d.slice(0, 10).split('-').reverse().join('.');
export const period = (from: string, to: string) => (from === to ? short(from) : from.slice(0, 4) === to.slice(0, 4) ? `${short(from).slice(0, 6)} – ${short(to)}` : `${short(from)} – ${short(to)}`);

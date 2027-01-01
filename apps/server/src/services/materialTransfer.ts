import { currentLanguage, msg, tr } from '../lib/i18n.js';
import type { ArticleGroup, Prisma } from '@prisma/client';
import { prisma } from '../db.js';
import { HttpError } from '../lib/http.js';
import { replacePurchases, type PurchaseInput } from './materialPurchases.js';
import { readTable, type Cell } from './visitorImport.js';

/**
 * Import und Export von Material als CSV (Excel-tauglich) oder JSON.
 * Eine Zeile pro Kauf: Ein Artikel mit mehreren Käufen erscheint in mehreren Zeilen (gleiche ID).
 * Beim Import werden Zeilen desselben Artikels zusammengeführt – über die ID, sonst über Name + Marke + Modell.
 * Ein Export lässt sich unverändert wieder importieren. Quittungen und gespeicherte Bilder sind nicht enthalten.
 */

const STATUS_LABELS: Record<string, string> = { ok: msg('In Ordnung'), defect: msg('Defekt'), repair: msg('In Reparatur'), retired: msg('Ausgemustert') };

/** Spalten: Schlüssel (JSON), Überschrift (CSV) und weitere erkannte Überschriften */
export const COLUMNS = [
  { key: 'id', label: msg('ID'), aliases: [] },
  { key: 'name', label: msg('Name'), aliases: ['artikel', 'bezeichnung', 'gerät', 'geraet', 'item', 'article'] },
  { key: 'brand', label: msg('Marke'), aliases: ['hersteller', 'manufacturer'] },
  { key: 'model', label: msg('Modell'), aliases: ['artikelnummer', 'modell / artikelnummer'] },
  { key: 'category', label: msg('Kategorie'), aliases: [] },
  { key: 'subcategory', label: msg('Unterkategorie'), aliases: [] },
  { key: 'group', label: msg('Baugruppe'), aliases: ['gruppe', 'group'] },
  { key: 'inventoryNumber', label: msg('Inventar-Nr.'), aliases: ['inventarnummer', 'inventar-nr', 'inventar nr', 'inventar', 'inventory number', 'inventory no'] },
  { key: 'quantity', label: msg('Anzahl'), aliases: ['menge', 'stück', 'stk', 'qty'] },
  { key: 'status', label: msg('Status'), aliases: ['zustand'] },
  { key: 'purchaseDate', label: msg('Kaufdatum'), aliases: ['gekauft am', 'datum'] },
  { key: 'purchasePrice', label: msg('Kaufpreis'), aliases: ['preis'] },
  { key: 'currency', label: msg('Währung'), aliases: ['waehrung'] },
  { key: 'rentalPrice', label: msg('Mietpreis'), aliases: [] },
  { key: 'productUrl', label: msg('Link'), aliases: ['link zum artikel', 'url', 'produktlink', 'product link'] },
  { key: 'imageUrl', label: msg('Bild'), aliases: ['bild (url)', 'bild-url', 'image'] },
  { key: 'description', label: msg('Beschreibung'), aliases: [] },
  { key: 'notes', label: msg('Notizen'), aliases: ['notizen (intern)', 'bemerkung', 'internal notes'] },
] as const;

/** Spalten, die zu einem Kauf gehören */
const PURCHASE_KEYS = ['purchaseDate', 'purchasePrice'] as const;

export type ColumnKey = (typeof COLUMNS)[number]['key'];
type Row = Partial<Record<ColumnKey, Cell>>;

const MAX_ROWS = 2000;

// ----- Export -----

const isoDate = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : '');

/** Eine Zeile pro Kauf (Artikel ohne Käufe: eine Zeile); gespeicherte Bilder sind nur angemeldet abrufbar und fehlen deshalb */
export async function exportRows(tenantId: string) {
  const articles = await prisma.article.findMany({
    where: { tenantId },
    include: { group: { select: { name: true } }, purchases: { orderBy: [{ date: 'asc' }, { createdAt: 'asc' }] } },
    orderBy: [{ category: 'asc' }, { subcategory: 'asc' }, { name: 'asc' }],
  });
  return articles.flatMap((a) => {
    const base = {
      id: a.id,
      name: a.name,
      brand: a.brand ?? '',
      model: a.model ?? '',
      category: a.category ?? '',
      subcategory: a.subcategory ?? '',
      group: a.group?.name ?? '',
      inventoryNumber: a.inventoryNumber ?? '',
      status: a.status,
      rentalPrice: a.rentalPrice == null ? null : Number(a.rentalPrice),
      productUrl: a.productUrl ?? '',
      imageUrl: a.imageUrl && /^https?:\/\//i.test(a.imageUrl) ? a.imageUrl : '',
      description: a.description ?? '',
      notes: a.notes ?? '',
    };
    if (!a.purchases.length) return [{ ...base, quantity: a.quantity, purchaseDate: '', purchasePrice: null as number | null, currency: 'CHF' }];
    return a.purchases.map((p) => ({
      ...base,
      quantity: p.quantity,
      purchaseDate: isoDate(p.date),
      purchasePrice: p.price == null ? null : Number(p.price),
      currency: p.currency,
    }));
  });
}

type ExportRow = Awaited<ReturnType<typeof exportRows>>[number];

/** CSV mit BOM, damit Excel Umlaute richtig erkennt; Trennzeichen: Semikolon (Excel auf Deutsch) bzw. Komma (Englisch) */
export function toCsv(rows: ExportRow[]) {
  const separator = currentLanguage() === 'en' ? ',' : ';';
  const quote = (v: unknown) => {
    let s = v == null ? '' : String(v);
    // Schutz vor Formeln beim Öffnen in Excel (CSV-Injection)
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d/.test(s)) s = `'${s}`;
    return /[;,"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [COLUMNS.map((c) => tr(c.label)).join(separator), ...rows.map((r) => COLUMNS.map((c) => quote(r[c.key])).join(separator))];
  return `﻿${lines.join('\r\n')}\r\n`;
}

export function toJson(rows: ExportRow[]) {
  return JSON.stringify({ format: 'kahal.tools/material', version: 1, exportedAt: new Date().toISOString(), articles: rows }, null, 2);
}

// ----- Import: Datei lesen -----

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

function columnFor(header: string): ColumnKey | null {
  const h = norm(header);
  const col = COLUMNS.find((c) => norm(c.key) === h || norm(c.label) === h || norm(tr(c.label, undefined, 'en')) === h || (c.aliases as readonly string[]).includes(h));
  return col?.key ?? null;
}

/** Datei in Zeilen umwandeln; liefert auch, welche Spalten vorhanden sind (nur diese werden beim Aktualisieren geändert) */
export async function readImportFile(fileName: string, buf: Buffer): Promise<{ rows: { line: number; data: Row }[]; columns: ColumnKey[]; ignored: string[] }> {
  if (/\.json$/i.test(fileName) || /^\s*[[{]/.test(buf.subarray(0, 200).toString('utf8').replace(/^﻿/, ''))) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(buf.toString('utf8').replace(/^﻿/, ''));
    } catch {
      throw new HttpError(400, tr('Die JSON-Datei ist ungültig'));
    }
    const list = Array.isArray(parsed) ? parsed : (parsed as { articles?: unknown })?.articles;
    if (!Array.isArray(list)) throw new HttpError(400, tr('Die JSON-Datei enthält keine Artikel (erwartet: Liste oder { "articles": [...] })'));
    const columns = new Set<ColumnKey>();
    const ignored = new Set<string>();
    const rows = list.map((item, i) => {
      const data: Row = {};
      if (item && typeof item === 'object') {
        for (const [k, v] of Object.entries(item as Record<string, unknown>)) {
          const key = columnFor(k);
          if (!key) {
            ignored.add(k);
            continue;
          }
          columns.add(key);
          data[key] = v == null ? null : typeof v === 'number' ? v : String(v);
        }
      }
      return { line: i + 1, data };
    });
    return { rows, columns: [...columns], ignored: [...ignored] };
  }
  const table = await readTable(fileName, buf);
  const headerIndex = table.findIndex((r) => r.some((c) => c != null && String(c).trim()));
  if (headerIndex < 0) throw new HttpError(400, tr('Die Datei ist leer'));
  const header = table[headerIndex].map((c) => String(c ?? ''));
  const keys = header.map(columnFor);
  if (!keys.includes('name')) throw new HttpError(400, tr('Spalte „Name“ fehlt. Tipp: zuerst exportieren und die Datei als Vorlage verwenden.'));
  const rows = table
    .slice(headerIndex + 1)
    .map((r, i) => {
      const data: Row = {};
      keys.forEach((k, ci) => {
        // Beim Export entschärfte Formeln ('=…) wieder herstellen
        if (k) data[k] = typeof r[ci] === 'string' ? (r[ci] as string).replace(/^'(?=[=+\-@])/, '') : (r[ci] ?? null);
      });
      return { line: headerIndex + i + 2, data, empty: r.every((c) => c == null || !String(c).trim()) };
    })
    .filter((r) => !r.empty)
    .map(({ line, data }) => ({ line, data }));
  return { rows, columns: [...new Set(keys.filter((k): k is ColumnKey => Boolean(k)))], ignored: header.filter((h, i) => h.trim() && !keys[i]) };
}

// ----- Import: Werte prüfen -----

const text = (c: Cell | undefined, max: number) => {
  if (c == null) return null;
  const s = (c instanceof Date ? isoDate(c) : String(c)).trim();
  return s ? s.slice(0, max) : null;
};

/** "1'680.50", "1680,50", "CHF 1680.–" → 1680.5 */
export function parsePrice(c: Cell | undefined): number | null | 'invalid' {
  if (c == null || c === '') return null;
  if (typeof c === 'number') return c >= 0 && c < 100_000_000 ? Math.round(c * 100) / 100 : 'invalid';
  let s = String(c).trim().replace(/^[A-Za-z]{3}\s*/, '').replace(/[.,]–$/, '').replace(/['’\s]/g, '');
  if (!s) return null;
  // "1.680,50" bzw. "1,680.50": das letzte Trennzeichen ist das Dezimalzeichen
  const last = Math.max(s.lastIndexOf(','), s.lastIndexOf('.'));
  if (last >= 0) s = s.slice(0, last).replace(/[.,]/g, '') + '.' + s.slice(last + 1);
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 && n < 100_000_000 ? Math.round(n * 100) / 100 : 'invalid';
}

/** Datum aus "2025-12-31", "31.12.2025", Excel-Datum */
export function parseDay(c: Cell | undefined): Date | null | 'invalid' {
  if (c == null || c === '') return null;
  if (c instanceof Date) return isNaN(c.getTime()) ? 'invalid' : new Date(Date.UTC(c.getUTCFullYear(), c.getUTCMonth(), c.getUTCDate()));
  if (typeof c === 'number') return c > 20000 && c < 80000 ? parseDay(new Date(Math.round((c - 25569) * 86400_000))) : 'invalid';
  const s = String(c).trim();
  if (!s) return null;
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  let y: number, mo: number, d: number;
  if (m) [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  else if ((m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2,4})$/))) [y, mo, d] = [Number(m[3]) < 100 ? 2000 + Number(m[3]) : Number(m[3]), Number(m[2]), Number(m[1])];
  else return 'invalid';
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCMonth() === mo - 1 && date.getUTCDate() === d && y > 1900 && y < 2200 ? date : 'invalid';
}

export function parseStatus(c: Cell | undefined): string | null | 'invalid' {
  const s = text(c, 50);
  if (!s) return null;
  const v = norm(s);
  for (const [key, label] of Object.entries(STATUS_LABELS)) if (v === key || v === norm(label) || v === norm(tr(label, undefined, 'en'))) return key;
  if (['defekt', 'kaputt'].includes(v)) return 'defect';
  if (['reparatur'].includes(v)) return 'repair';
  return 'invalid';
}

/** Felder eines Artikels und ggf. ein Kauf aus einer Zeile; nur vorhandene Spalten */
export function rowToArticle(data: Row, columns: ColumnKey[]) {
  const errors: string[] = [];
  const out: Prisma.ArticleUncheckedUpdateInput & { name?: string; quantity?: number } = {};
  const has = (k: ColumnKey) => columns.includes(k);
  if (has('name')) {
    const name = text(data.name, 255);
    if (!name) errors.push(tr('Name fehlt'));
    else out.name = name;
  }
  for (const [key, max] of [
    ['brand', 190],
    ['model', 190],
    ['category', 190],
    ['subcategory', 190],
    ['inventoryNumber', 190],
    ['description', 20_000],
    ['notes', 20_000],
  ] as const)
    if (has(key)) out[key] = text(data[key], max);
  for (const key of ['productUrl', 'imageUrl'] as const) {
    if (!has(key)) continue;
    const url = text(data[key], 2000);
    // Nur Web-Adressen (keine javascript:- oder internen Links)
    if (url && !/^https?:\/\/[^\s]+$/i.test(url)) errors.push(tr('{text} ist keine http(s)-Adresse', { text: key === 'imageUrl' ? tr('Bild') : tr('Link') }));
    else out[key] = url;
  }
  if (has('quantity')) {
    const raw = data.quantity == null || data.quantity === '' ? 1 : Number(String(data.quantity).trim());
    if (!Number.isInteger(raw) || raw < 0 || raw > 100_000) errors.push(tr('Anzahl ist keine ganze Zahl'));
    else out.quantity = raw;
  }
  if (has('status')) {
    const status = parseStatus(data.status);
    if (status === 'invalid') errors.push(tr('Status „{status}“ unbekannt (In Ordnung, Defekt, In Reparatur, Ausgemustert)', { status: text(data.status, 50) }));
    else out.status = status ?? 'ok';
  }
  if (has('rentalPrice')) {
    const rentalPrice = parsePrice(data.rentalPrice);
    if (rentalPrice === 'invalid') errors.push(tr('Mietpreis ist keine Zahl'));
    else out.rentalPrice = rentalPrice;
  }
  // Kauf: nur wenn die Zeile Kaufangaben enthält
  const date = has('purchaseDate') ? parseDay(data.purchaseDate) : null;
  if (date === 'invalid') errors.push(tr('Kaufdatum ist kein Datum (z.B. 31.12.2025)'));
  const price = has('purchasePrice') ? parsePrice(data.purchasePrice) : null;
  if (price === 'invalid') errors.push(tr('Kaufpreis ist keine Zahl'));
  const purchase: PurchaseInput | null =
    PURCHASE_KEYS.some((k) => has(k) && text(data[k], 500) != null) && date !== 'invalid' && price !== 'invalid'
      ? { date, price, quantity: out.quantity ?? 1, currency: (text(data.currency, 8) ?? 'CHF').toUpperCase() }
      : null;
  // Ohne Kategorie keine Unterkategorie
  if (has('category') && !out.category) out.subcategory = null;
  return { data: out, purchase, errors };
}

// ----- Import: Vorschau und Ausführen -----

export interface ImportRowResult {
  line: number;
  name: string;
  action: 'create' | 'update' | 'error';
  group: string | null;
  /** Zeile gehört zum selben Artikel wie diese frühere Zeile (weiterer Kauf) */
  sameAs: number | null;
  errors: string[];
}

/** Gleicher Artikel: Name, Marke und Modell (ohne Gross-/Kleinschreibung) */
const identity = (a: { name?: unknown; brand?: unknown; model?: unknown }) => [a.name, a.brand, a.model].map((v) => norm(String(v ?? ''))).join('\u0000');

interface ArticlePlan {
  key: string;
  targetId: string | null;
  /** Hat der vorhandene Artikel Käufe? (dann ergibt sich die Anzahl daraus) */
  hasPurchases: boolean;
  lines: number[];
  data: Prisma.ArticleUncheckedUpdateInput & { name?: string; quantity?: number };
  purchases: PurchaseInput[];
  notes: string[];
  group: string | null | undefined;
}

export async function analyzeImport(tenantId: string, fileName: string, buf: Buffer) {
  const file = await readImportFile(fileName, buf);
  if (!file.rows.length) throw new HttpError(400, tr('Die Datei enthält keine Artikel'));
  if (file.rows.length > MAX_ROWS) throw new HttpError(400, tr('Höchstens {MAX_ROWS} Zeilen pro Import', { MAX_ROWS }));
  const [existing, groups] = await Promise.all([
    prisma.article.findMany({ where: { tenantId }, select: { id: true, name: true, brand: true, model: true, inventoryNumber: true, _count: { select: { purchases: true } } } }),
    prisma.articleGroup.findMany({ where: { tenantId }, select: { id: true, name: true } }),
  ]);
  const byId = new Map(existing.map((a) => [a.id, a]));
  // Inventar-Nr. bzw. Name + Marke + Modell nur verwenden, wenn eindeutig
  const unique = (key: (a: (typeof existing)[number]) => string | null) => {
    const map = new Map<string, string | null>();
    for (const a of existing) {
      const k = key(a);
      if (k) map.set(k, map.has(k) ? null : a.id);
    }
    return map;
  };
  const byInventory = unique((a) => (a.inventoryNumber ? norm(a.inventoryNumber) : null));
  const byIdentity = unique((a) => identity(a));
  const hasPurchaseColumns = PURCHASE_KEYS.some((k) => file.columns.includes(k));

  const plans = new Map<string, ArticlePlan>();
  const results: ImportRowResult[] = [];
  for (const { line, data } of file.rows) {
    const parsed = rowToArticle(data, file.columns);
    const idText = text(data.id, 40);
    const inv = text(data.inventoryNumber, 190);
    const name = parsed.data.name ?? (idText && byId.get(idText)?.name) ?? '';
    const targetId =
      (idText && byId.has(idText) ? idText : null) ??
      (inv ? (byInventory.get(norm(inv)) ?? null) : null) ??
      (parsed.data.name ? (byIdentity.get(identity(parsed.data)) ?? null) : null);
    if (!targetId && !parsed.data.name && !parsed.errors.includes(tr('Name fehlt'))) parsed.errors.push(tr('Name fehlt'));
    const group = file.columns.includes('group') ? text(data.group, 255) : undefined;
    const result: ImportRowResult = { line, name: String(name), action: 'error', group: group ?? null, sameAs: null, errors: parsed.errors };
    results.push(result);
    if (parsed.errors.length) continue;
    // Zeilen desselben Artikels zusammenführen (vorhandener Artikel, sonst Name + Marke + Modell)
    const key = targetId ? `id:${targetId}` : `new:${identity(parsed.data)}`;
    let plan = plans.get(key);
    if (!plan) {
      plan = { key, targetId, hasPurchases: Boolean(targetId && byId.get(targetId)!._count.purchases), lines: [], data: { ...parsed.data }, purchases: [], notes: [], group };
      plans.set(key, plan);
    } else {
      result.sameAs = plan.lines[0];
      // Leere Angaben mit denen späterer Zeilen ergänzen
      for (const [k, v] of Object.entries(parsed.data)) if (v != null && v !== '' && (plan.data as Record<string, unknown>)[k] == null) (plan.data as Record<string, unknown>)[k] = v;
      if (plan.group == null && group) plan.group = group;
      if (parsed.data.quantity != null && !parsed.purchase) plan.data.quantity = (plan.data.quantity ?? 0) + parsed.data.quantity;
    }
    plan.lines.push(line);
    if (parsed.purchase) plan.purchases.push(parsed.purchase);
    const notes = text(data.notes, 20_000);
    plan.notes.push(notes ?? '');
    result.action = targetId ? 'update' : 'create';
  }

  for (const plan of plans.values()) {
    // Mehrere Zeilen mit unterschiedlichen Notizen: alle in die Notizen des Artikels übernehmen
    const distinct = [...new Set(plan.notes.filter(Boolean))];
    if (distinct.length > 1) plan.data.notes = distinct.join('\n').slice(0, 20_000);
    if (plan.purchases.length) delete plan.data.quantity;
    // Vorhandener Artikel mit Käufen: Anzahl nur über Käufe
    else if (plan.hasPurchases) delete plan.data.quantity;
    // Der Export enthält keine gespeicherten Bilder: ein leeres Feld darf das Bild nicht entfernen
    if (plan.targetId && !plan.data.imageUrl) delete plan.data.imageUrl;
  }

  const groupNames = new Set(groups.map((g) => norm(g.name)));
  const newGroups = [...new Set([...plans.values()].map((p) => p.group).filter((g): g is string => Boolean(g) && !groupNames.has(norm(g!))))];
  const list = [...plans.values()];
  return {
    file,
    plans: list,
    results,
    groups,
    newGroups,
    hasPurchaseColumns,
    summary: {
      create: list.filter((p) => !p.targetId).length,
      update: list.filter((p) => p.targetId).length,
      purchases: list.reduce((sum, p) => sum + p.purchases.length, 0),
      merged: results.filter((r) => r.sameAs != null).length,
      errors: results.filter((r) => r.action === 'error').length,
    },
  };
}

export async function commitImport(tenantId: string, userId: string, analysis: Awaited<ReturnType<typeof analyzeImport>>) {
  return prisma.$transaction(
    async (tx) => {
      // Baugruppen anhand des Namens finden oder anlegen
      const groupIds = new Map(analysis.groups.map((g: Pick<ArticleGroup, 'id' | 'name'>) => [norm(g.name), g.id]));
      for (const name of analysis.newGroups) {
        const g = await tx.articleGroup.create({ data: { tenantId, name }, select: { id: true } });
        groupIds.set(norm(name), g.id);
      }
      let created = 0;
      let updated = 0;
      for (const plan of analysis.plans) {
        const groupId = plan.group === undefined ? undefined : plan.group ? groupIds.get(norm(plan.group)) : null;
        let articleId: string;
        if (plan.targetId) {
          await tx.article.update({ where: { id: plan.targetId }, data: { ...plan.data, groupId } });
          articleId = plan.targetId;
          updated++;
        } else {
          const a = await tx.article.create({
            data: { ...(plan.data as Omit<Prisma.ArticleUncheckedCreateInput, 'tenantId'>), name: plan.data.name!, tenantId, groupId: groupId ?? null, createdById: userId },
            select: { id: true },
          });
          articleId = a.id;
          created++;
        }
        // Käufe aus der Datei ersetzen die bisherigen (ein Export enthält alle Käufe)
        if (plan.purchases.length) await replacePurchases(tx, tenantId, articleId, plan.purchases);
      }
      return { created, updated, purchases: analysis.summary.purchases, skipped: analysis.summary.errors };
    },
    { timeout: 60_000 },
  );
}

import type { ArticleGroup, Prisma } from '@prisma/client';
import { prisma } from '../db.js';
import { HttpError } from '../lib/http.js';
import { readTable, type Cell } from './visitorImport.js';

/**
 * Import und Export von Material als CSV (Excel-tauglich) oder JSON.
 * Ein Export lässt sich unverändert wieder importieren: Zeilen mit bekannter ID (oder Inventar-Nr.) aktualisieren
 * den vorhandenen Artikel, alle anderen werden neu erstellt. Quittungen und gespeicherte Bilder sind nicht enthalten.
 */

const STATUS_LABELS: Record<string, string> = { ok: 'In Ordnung', defect: 'Defekt', repair: 'In Reparatur', retired: 'Ausgemustert' };

/** Spalten: Schlüssel (JSON), Überschrift (CSV) und weitere erkannte Überschriften */
export const COLUMNS = [
  { key: 'id', label: 'ID', aliases: [] },
  { key: 'name', label: 'Name', aliases: ['artikel', 'bezeichnung', 'gerät', 'geraet'] },
  { key: 'brand', label: 'Marke', aliases: ['hersteller'] },
  { key: 'model', label: 'Modell', aliases: ['artikelnummer', 'modell / artikelnummer'] },
  { key: 'category', label: 'Kategorie', aliases: [] },
  { key: 'subcategory', label: 'Unterkategorie', aliases: [] },
  { key: 'group', label: 'Baugruppe', aliases: ['gruppe'] },
  { key: 'inventoryNumber', label: 'Inventar-Nr.', aliases: ['inventarnummer', 'inventar-nr', 'inventar nr', 'inventar'] },
  { key: 'quantity', label: 'Anzahl', aliases: ['menge', 'stück', 'stk'] },
  { key: 'status', label: 'Status', aliases: ['zustand'] },
  { key: 'purchaseDate', label: 'Kaufdatum', aliases: ['gekauft am', 'datum'] },
  { key: 'purchasePrice', label: 'Kaufpreis', aliases: ['preis'] },
  { key: 'currency', label: 'Währung', aliases: ['waehrung'] },
  { key: 'warrantyUntil', label: 'Garantie bis', aliases: ['garantie'] },
  { key: 'productUrl', label: 'Link', aliases: ['link zum artikel', 'url', 'produktlink'] },
  { key: 'imageUrl', label: 'Bild', aliases: ['bild (url)', 'bild-url', 'image'] },
  { key: 'description', label: 'Beschreibung', aliases: [] },
  { key: 'notes', label: 'Notizen', aliases: ['notizen (intern)', 'bemerkung'] },
] as const;

export type ColumnKey = (typeof COLUMNS)[number]['key'];
type Row = Partial<Record<ColumnKey, Cell>>;

const MAX_ROWS = 2000;

// ----- Export -----

const isoDate = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : '');

/** Artikel als Zeilen (gespeicherte Bilder sind nur angemeldet abrufbar und werden deshalb weggelassen) */
export async function exportRows(tenantId: string) {
  const articles = await prisma.article.findMany({
    where: { tenantId },
    include: { group: { select: { name: true } } },
    orderBy: [{ category: 'asc' }, { subcategory: 'asc' }, { name: 'asc' }],
  });
  return articles.map((a) => ({
    id: a.id,
    name: a.name,
    brand: a.brand ?? '',
    model: a.model ?? '',
    category: a.category ?? '',
    subcategory: a.subcategory ?? '',
    group: a.group?.name ?? '',
    inventoryNumber: a.inventoryNumber ?? '',
    quantity: a.quantity,
    status: a.status,
    purchaseDate: isoDate(a.purchaseDate),
    purchasePrice: a.purchasePrice == null ? null : Number(a.purchasePrice),
    currency: a.currency,
    warrantyUntil: isoDate(a.warrantyUntil),
    productUrl: a.productUrl ?? '',
    imageUrl: a.imageUrl && /^https?:\/\//i.test(a.imageUrl) ? a.imageUrl : '',
    description: a.description ?? '',
    notes: a.notes ?? '',
  }));
}

type ExportRow = Awaited<ReturnType<typeof exportRows>>[number];

/** CSV mit Semikolon und BOM, damit Excel (de-CH) Umlaute und Spalten richtig erkennt */
export function toCsv(rows: ExportRow[]) {
  const quote = (v: unknown) => {
    let s = v == null ? '' : String(v);
    // Schutz vor Formeln beim Öffnen in Excel (CSV-Injection)
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d/.test(s)) s = `'${s}`;
    return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [COLUMNS.map((c) => c.label).join(';'), ...rows.map((r) => COLUMNS.map((c) => quote(r[c.key])).join(';'))];
  return `﻿${lines.join('\r\n')}\r\n`;
}

export function toJson(rows: ExportRow[]) {
  return JSON.stringify({ format: 'kahal.tools/material', version: 1, exportedAt: new Date().toISOString(), articles: rows }, null, 2);
}

// ----- Import: Datei lesen -----

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

function columnFor(header: string): ColumnKey | null {
  const h = norm(header);
  const col = COLUMNS.find((c) => norm(c.key) === h || norm(c.label) === h || (c.aliases as readonly string[]).includes(h));
  return col?.key ?? null;
}

/** Datei in Zeilen umwandeln; liefert auch, welche Spalten vorhanden sind (nur diese werden beim Aktualisieren geändert) */
export async function readImportFile(fileName: string, buf: Buffer): Promise<{ rows: { line: number; data: Row }[]; columns: ColumnKey[]; ignored: string[] }> {
  if (/\.json$/i.test(fileName) || /^\s*[[{]/.test(buf.subarray(0, 200).toString('utf8').replace(/^﻿/, ''))) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(buf.toString('utf8').replace(/^﻿/, ''));
    } catch {
      throw new HttpError(400, 'Die JSON-Datei ist ungültig');
    }
    const list = Array.isArray(parsed) ? parsed : (parsed as { articles?: unknown })?.articles;
    if (!Array.isArray(list)) throw new HttpError(400, 'Die JSON-Datei enthält keine Artikel (erwartet: Liste oder { "articles": [...] })');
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
  if (headerIndex < 0) throw new HttpError(400, 'Die Datei ist leer');
  const header = table[headerIndex].map((c) => String(c ?? ''));
  const keys = header.map(columnFor);
  if (!keys.includes('name')) throw new HttpError(400, 'Spalte „Name“ fehlt. Tipp: zuerst exportieren und die Datei als Vorlage verwenden.');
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
  for (const [key, label] of Object.entries(STATUS_LABELS)) if (v === key || v === norm(label)) return key;
  if (['defekt', 'kaputt'].includes(v)) return 'defect';
  if (['reparatur'].includes(v)) return 'repair';
  return 'invalid';
}

/** Felder eines Artikels aus einer Zeile; nur vorhandene Spalten */
export function rowToArticle(data: Row, columns: ColumnKey[]) {
  const errors: string[] = [];
  const out: Prisma.ArticleUncheckedUpdateInput & { name?: string } = {};
  const has = (k: ColumnKey) => columns.includes(k);
  if (has('name')) {
    const name = text(data.name, 255);
    if (!name) errors.push('Name fehlt');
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
    if (url && !/^https?:\/\/[^\s]+$/i.test(url)) errors.push(`${key === 'imageUrl' ? 'Bild' : 'Link'} ist keine http(s)-Adresse`);
    else out[key] = url;
  }
  if (has('quantity')) {
    const raw = data.quantity == null || data.quantity === '' ? 1 : Number(String(data.quantity).trim());
    if (!Number.isInteger(raw) || raw < 0 || raw > 100_000) errors.push('Anzahl ist keine ganze Zahl');
    else out.quantity = raw;
  }
  if (has('status')) {
    const status = parseStatus(data.status);
    if (status === 'invalid') errors.push(`Status „${text(data.status, 50)}“ unbekannt (In Ordnung, Defekt, In Reparatur, Ausgemustert)`);
    else out.status = status ?? 'ok';
  }
  for (const [key, label] of [
    ['purchaseDate', 'Kaufdatum'],
    ['warrantyUntil', 'Garantie bis'],
  ] as const) {
    if (!has(key)) continue;
    const d = parseDay(data[key]);
    if (d === 'invalid') errors.push(`${label} ist kein Datum (z.B. 31.12.2025)`);
    else out[key] = d;
  }
  if (has('purchasePrice')) {
    const p = parsePrice(data.purchasePrice);
    if (p === 'invalid') errors.push('Kaufpreis ist keine Zahl');
    else out.purchasePrice = p;
  }
  if (has('currency')) out.currency = (text(data.currency, 8) ?? 'CHF').toUpperCase();
  // Ohne Kategorie keine Unterkategorie
  if (has('category') && !out.category) out.subcategory = null;
  return { data: out, errors };
}

// ----- Import: Vorschau und Ausführen -----

export interface ImportRowResult {
  line: number;
  name: string;
  action: 'create' | 'update' | 'error';
  group: string | null;
  errors: string[];
}

export async function analyzeImport(tenantId: string, fileName: string, buf: Buffer) {
  const file = await readImportFile(fileName, buf);
  if (!file.rows.length) throw new HttpError(400, 'Die Datei enthält keine Artikel');
  if (file.rows.length > MAX_ROWS) throw new HttpError(400, `Höchstens ${MAX_ROWS} Artikel pro Import`);
  const [existing, groups] = await Promise.all([
    prisma.article.findMany({ where: { tenantId }, select: { id: true, inventoryNumber: true } }),
    prisma.articleGroup.findMany({ where: { tenantId }, select: { id: true, name: true } }),
  ]);
  const ids = new Set(existing.map((a) => a.id));
  // Inventar-Nr. nur verwenden, wenn sie eindeutig ist
  const byInventory = new Map<string, string | null>();
  for (const a of existing) if (a.inventoryNumber) byInventory.set(norm(a.inventoryNumber), byInventory.has(norm(a.inventoryNumber)) ? null : a.id);
  const seen = new Set<string>();

  const rows = file.rows.map(({ line, data }) => {
    const parsed = rowToArticle(data, file.columns);
    const idText = text(data.id, 40);
    const inv = text(data.inventoryNumber, 190);
    const targetId = (idText && ids.has(idText) ? idText : null) ?? (inv ? (byInventory.get(norm(inv)) ?? null) : null);
    if (!targetId && !parsed.data.name && !parsed.errors.includes('Name fehlt')) parsed.errors.push('Name fehlt');
    if (targetId) {
      if (seen.has(targetId)) parsed.errors.push('Derselbe Artikel kommt mehrfach in der Datei vor');
      seen.add(targetId);
    }
    const group = file.columns.includes('group') ? text(data.group, 255) : undefined;
    return {
      line,
      targetId,
      data: parsed.data,
      group,
      result: {
        line,
        name: String(parsed.data.name ?? idText ?? ''),
        action: parsed.errors.length ? 'error' : targetId ? 'update' : 'create',
        group: group ?? null,
        errors: parsed.errors,
      } as ImportRowResult,
    };
  });
  const groupNames = new Set(groups.map((g) => norm(g.name)));
  const newGroups = [...new Set(rows.map((r) => r.group).filter((g): g is string => Boolean(g) && !groupNames.has(norm(g!))))];
  return { file, rows, groups, newGroups };
}

export async function commitImport(tenantId: string, userId: string, analysis: Awaited<ReturnType<typeof analyzeImport>>) {
  const valid = analysis.rows.filter((r) => r.result.action !== 'error');
  return prisma.$transaction(
    async (tx) => {
      // Baugruppen anhand des Namens finden oder anlegen
      const groupIds = new Map(analysis.groups.map((g: Pick<ArticleGroup, 'id' | 'name'>) => [norm(g.name), g.id]));
      for (const name of analysis.newGroups) {
        if (!valid.some((r) => r.group && norm(r.group) === norm(name))) continue;
        const g = await tx.articleGroup.create({ data: { tenantId, name }, select: { id: true } });
        groupIds.set(norm(name), g.id);
      }
      let created = 0;
      let updated = 0;
      for (const r of valid) {
        const groupId = r.group === undefined ? undefined : r.group ? groupIds.get(norm(r.group)) : null;
        if (r.targetId) {
          await tx.article.update({ where: { id: r.targetId }, data: { ...r.data, groupId } });
          updated++;
        } else {
          await tx.article.create({
            data: { ...(r.data as Omit<Prisma.ArticleUncheckedCreateInput, 'tenantId'>), name: r.data.name!, tenantId, groupId: groupId ?? null, createdById: userId },
          });
          created++;
        }
      }
      return { created, updated, skipped: analysis.rows.length - valid.length };
    },
    { timeout: 60_000 },
  );
}


import { locale, tr } from '../../lib/i18n';
import { matchValues, SuggestInput } from '../../components/SuggestInput';
import { ChevronRight, Package, type LucideIcon } from 'lucide-react';
import { Collapse } from '../../components/Collapse';
import { useMemo, useState, type ReactNode } from 'react';
import { Badge, Field } from '../../components/ui';

export type ArticleStatus = 'ok' | 'defect' | 'repair' | 'retired';
export type ReportStatus = 'open' | 'in_progress' | 'resolved';

export interface Article {
  id: string;
  name: string;
  brand: string | null;
  model: string | null;
  category: string | null;
  subcategory: string | null;
  description: string | null;
  imageUrl: string | null;
  productUrl: string | null;
  inventoryNumber: string | null;
  /** Anzahl; mit Käufen die Summe der Käufe */
  quantity: number;
  /** Käufe (derselbe Artikel kann mehrmals gekauft werden) */
  purchases: Purchase[];
  status: ArticleStatus;
  notes: string | null;
  /** Eigener Mietpreis pro Stück (null = Prozentsatz des Neupreises) */
  rentalPrice: number | null;
  /** Baugruppe, zu der der Artikel gehört */
  groupId: string | null;
  fileCount?: number;
  openReports?: number;
}

/** Ein Kauf eines Artikels; Preis pro Stück */
export interface Purchase {
  id: string;
  date: string | null;
  quantity: number;
  price: number | null;
  currency: string;
  /** Anzahl Quittungen zu diesem Kauf */
  fileCount: number;
}

/** Baugruppe: fasst einzeln erfasste Artikel zusammen (z.B. Stagebox + Case) */
export interface ArticleGroup {
  id: string;
  name: string;
  category: string | null;
  subcategory: string | null;
  description: string | null;
  /** Eigenes Bild; ohne eines zeigt die Liste das Bild eines Artikels */
  imageUrl: string | null;
}

export interface ArticleFile {
  id: string;
  kind: string;
  fileName: string;
  mimeType: string;
  size: number;
  createdAt: string;
  /** Artikel, zu denen die Datei gehört */
  articles: { id: string; name: string }[];
  /** Käufe, zu denen die Quittung gehört */
  purchaseIds: string[];
}

export interface DefectReport {
  id: string;
  articleId: string | null;
  /** Gerät, wie es die meldende Person beschrieben hat (Meldung ohne Artikel) */
  itemText: string | null;
  reporterName: string;
  reporterEmail: string | null;
  reporterPhone: string | null;
  description: string;
  status: ReportStatus;
  note: string | null;
  resolvedAt: string | null;
  createdAt: string;
  article?: { id: string; name: string; imageUrl: string | null; status: ArticleStatus; group: { id: string; name: string } | null } | null;
  files?: { id: string; fileName: string; mimeType: string; size: number }[];
}

export interface ArticleDetail extends Article {
  files: ArticleFile[];
  reports: DefectReport[];
  reportUrl: string;
}

export interface ProductMeta {
  name?: string;
  description?: string;
  imageUrl?: string;
  category?: string;
  brand?: string;
  model?: string;
  price?: number;
  currency?: string;
  url: string;
}

export const ARTICLE_STATUS: Record<ArticleStatus, { label: string; color?: 'green' | 'red' | 'blue' | 'yellow' }> = {
  ok: { label: tr('In Ordnung'), color: 'green' },
  defect: { label: tr('Defekt'), color: 'red' },
  repair: { label: tr('In Reparatur'), color: 'yellow' },
  retired: { label: tr('Ausgemustert') },
};

export const REPORT_STATUS: Record<ReportStatus, { label: string; color?: 'green' | 'red' | 'blue' | 'yellow' }> = {
  open: { label: tr('Offen'), color: 'red' },
  in_progress: { label: tr('In Bearbeitung'), color: 'yellow' },
  resolved: { label: tr('Erledigt'), color: 'green' },
};

export const fmtMoney = (v: number | null, currency: string) =>
  v == null ? '–' : `${currency} ${v.toLocaleString(locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** Kaufwert pro Währung (Stückpreis × Anzahl aller Käufe) */
export function totals(list: Article[]) {
  const byCurrency = new Map<string, number>();
  for (const p of list.flatMap((a) => a.purchases)) {
    if (p.price != null) byCurrency.set(p.currency, (byCurrency.get(p.currency) ?? 0) + p.price * p.quantity);
  }
  return [...byCurrency].map(([c, v]) => fmtMoney(v, c)).join(' + ');
}

/** Datum des letzten Kaufs */
export const lastPurchaseOf = (a: Article) => a.purchases.reduce<string | null>((max, p) => (p.date && (!max || p.date > max) ? p.date : max), null);

/** [Kategorie, Unterkategorien[]] sortiert; Einträge ohne Kategorie unter "" */
export function categoryTree(items: { category: string | null; subcategory: string | null }[]): [string, string[]][] {
  const map = new Map<string, Set<string>>();
  for (const a of items) {
    const cat = a.category ?? '';
    if (!map.has(cat)) map.set(cat, new Set());
    if (a.category && a.subcategory) map.get(cat)!.add(a.subcategory);
  }
  const sort = (x: string, y: string) => x.localeCompare(y, locale());
  return [...map].sort(([x], [y]) => sort(x, y)).map(([c, subs]) => [c, [...subs].sort(sort)]);
}

/** Status einer Baugruppe: der "schlechteste" ihrer Artikel (ausgemustert nur, wenn alle ausgemustert sind) */
export function groupStatus(members: Article[]): ArticleStatus {
  const active = members.filter((m) => m.status !== 'retired');
  if (!active.length) return members.length ? 'retired' : 'ok';
  if (active.some((m) => m.status === 'defect')) return 'defect';
  if (active.some((m) => m.status === 'repair')) return 'repair';
  return 'ok';
}

/** Externe Bilder über den Server laden (Bild-CDNs sperren Abrufe aus dem Browser oft) */
export const imageSrc = (url: string | null | undefined) => (url && /^https?:\/\//i.test(url) ? `/api/material/image?url=${encodeURIComponent(url)}` : (url ?? undefined));

/** Datum ohne Wochentag und Uhrzeit (21.03.2024) */
export const dateOnly = (iso: string | null | undefined) => (iso ? iso.slice(0, 10).split('-').reverse().join('.') : '–');

export const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, locale());

/** Kategorie und Unterkategorie mit Vorschlägen aus dem bestehenden Material */
export function CategoryFields({
  category,
  subcategory,
  onChange,
  articles,
  groups,
  disabled,
}: {
  category: string;
  subcategory: string;
  onChange: (category: string, subcategory: string) => void;
  articles: Article[];
  groups: ArticleGroup[];
  disabled: boolean;
}) {
  const all = useMemo(() => [...articles, ...groups], [articles, groups]);
  const categories = useMemo(() => [...new Set(all.map((a) => a.category).filter((c): c is string => Boolean(c)))].sort(), [all]);
  /** Vorschläge: Unterkategorien, die es in der gewählten Kategorie schon gibt */
  const subcategories = useMemo(
    () => [...new Set(all.filter((a) => a.category && a.category === category.trim()).map((a) => a.subcategory).filter((c): c is string => Boolean(c)))].sort(),
    [all, category],
  );
  return (
    <>
      <Field label={tr('Kategorie')}>
        <SuggestInput
          value={category}
          onChange={(v) => onChange(v, subcategory)}
          suggestions={matchValues(categories, category).map((c) => ({ key: c, label: c }))}
          onPick={(c) => onChange(c, c === category ? subcategory : '')}
          openOnFocus
          disabled={disabled}
          aria-label={tr('Kategorie')}
        />
      </Field>
      <Field label={tr('Unterkategorie')}>
        <SuggestInput
          value={subcategory}
          onChange={(v) => onChange(category, v)}
          suggestions={matchValues(subcategories, subcategory).map((c) => ({ key: c, label: c }))}
          onPick={(c) => onChange(category, c)}
          openOnFocus
          disabled={disabled || !category.trim()}
          placeholder={category.trim() ? 'z.B. Mikrofone' : tr('Zuerst eine Kategorie wählen')}
          aria-label={tr('Unterkategorie')}
        />
      </Field>
    </>
  );
}

export function Thumb({ url, icon: Icon = Package, small }: { url: string | null | undefined; icon?: LucideIcon; small?: boolean }) {
  const cls = `thumb square ${small ? 'small' : ''}`;
  if (url) return <img className={cls} src={imageSrc(url)} alt="" loading="lazy" />;
  return (
    <span className={`${cls} placeholder`}>
      <Icon size={small ? 15 : 18} />
    </span>
  );
}

/** "In Ordnung" bleibt unauffällig, damit nur Probleme ins Auge springen */
export function StatusLabel({ status, openReports = 0 }: { status: ArticleStatus; openReports?: number }) {
  const { label, color } = ARTICLE_STATUS[status];
  return (
    <span className="status-label">
      {status === 'ok' ? <span className="status-ok">{label}</span> : <Badge color={color}>{label}</Badge>}
      {openReports > 0 && (
        <small className="danger-text">
          {tr('{n} offene {n|Meldung|Meldungen}', { n: openReports })}
        </small>
      )}
    </span>
  );
}

/** Aufklappbarer Abschnitt; zugeklappt zeigt er, was drin steht */
export function Disclosure({ title, summary, defaultOpen = false, children }: { title: string; summary?: ReactNode; defaultOpen?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="disclosure">
      <button type="button" className="disclosure-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <ChevronRight size={16} className={`chevron ${open ? 'open' : ''}`} />
        <b>{title}</b>
        {!open && summary && <span className="muted truncate">{summary}</span>}
      </button>
      <Collapse open={open}>
        <div className="disclosure-body">{children}</div>
      </Collapse>
    </div>
  );
}

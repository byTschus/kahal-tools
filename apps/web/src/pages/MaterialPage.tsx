import { AlertTriangle, ArrowUpDown, Boxes, Download, ExternalLink, FileText, Link2, Package, Paperclip, Plus, Search, Trash2, Unlink, Upload, Wand2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CopyField } from '../components/CopyField';
import { Alert, Badge, Button, Card, ConfirmButton, Empty, Field, Modal, PageHeader, Spinner, Tabs } from '../components/ui';
import { api, useAction, useApi } from '../lib/api';
import { useCan } from '../lib/auth';
import { fmtBytes, fmtDate } from '../lib/format';
import { MaterialTransferModal } from './MaterialTransfer';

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
  warrantyUntil: string | null;
  note: string | null;
}

/** Baugruppe: fasst einzeln erfasste Artikel zusammen (z.B. Stagebox + Case) */
export interface ArticleGroup {
  id: string;
  name: string;
  category: string | null;
  subcategory: string | null;
  description: string | null;
}

interface ArticleFile {
  id: string;
  kind: string;
  fileName: string;
  mimeType: string;
  size: number;
  createdAt: string;
  /** Artikel, zu denen die Datei gehört */
  articles: { id: string; name: string }[];
}

interface DefectReport {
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

interface ArticleDetail extends Article {
  files: ArticleFile[];
  reports: DefectReport[];
  reportUrl: string;
}

interface ProductMeta {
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
  ok: { label: 'In Ordnung', color: 'green' },
  defect: { label: 'Defekt', color: 'red' },
  repair: { label: 'In Reparatur', color: 'yellow' },
  retired: { label: 'Ausgemustert' },
};

const REPORT_STATUS: Record<ReportStatus, { label: string; color?: 'green' | 'red' | 'blue' | 'yellow' }> = {
  open: { label: 'Offen', color: 'red' },
  in_progress: { label: 'In Bearbeitung', color: 'yellow' },
  resolved: { label: 'Erledigt', color: 'green' },
};

const fmtMoney = (v: number | null, currency: string) =>
  v == null ? '–' : `${currency} ${v.toLocaleString('de-CH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** Kaufwert pro Währung (Stückpreis × Anzahl aller Käufe) */
function totals(list: Article[]) {
  const byCurrency = new Map<string, number>();
  for (const p of list.flatMap((a) => a.purchases)) {
    if (p.price != null) byCurrency.set(p.currency, (byCurrency.get(p.currency) ?? 0) + p.price * p.quantity);
  }
  return [...byCurrency].map(([c, v]) => fmtMoney(v, c)).join(' + ');
}

/** Späteste Garantie der Käufe */
const warrantyOf = (a: Article) => a.purchases.reduce<string | null>((max, p) => (p.warrantyUntil && (!max || p.warrantyUntil > max) ? p.warrantyUntil : max), null);

/** [Kategorie, Unterkategorien[]] sortiert; Einträge ohne Kategorie unter "" */
function categoryTree(items: { category: string | null; subcategory: string | null }[]): [string, string[]][] {
  const map = new Map<string, Set<string>>();
  for (const a of items) {
    const cat = a.category ?? '';
    if (!map.has(cat)) map.set(cat, new Set());
    if (a.category && a.subcategory) map.get(cat)!.add(a.subcategory);
  }
  const sort = (x: string, y: string) => x.localeCompare(y, 'de');
  return [...map].sort(([x], [y]) => sort(x, y)).map(([c, subs]) => [c, [...subs].sort(sort)]);
}

/** Status einer Baugruppe: der "schlechteste" ihrer Artikel (ausgemustert nur, wenn alle ausgemustert sind) */
function groupStatus(members: Article[]): ArticleStatus {
  const active = members.filter((m) => m.status !== 'retired');
  if (!active.length) return members.length ? 'retired' : 'ok';
  if (active.some((m) => m.status === 'defect')) return 'defect';
  if (active.some((m) => m.status === 'repair')) return 'repair';
  return 'ok';
}

/** Externe Bilder über den Server laden (Bild-CDNs sperren Abrufe aus dem Browser oft) */
export const imageSrc = (url: string | null | undefined) => (url && /^https?:\/\//i.test(url) ? `/api/material/image?url=${encodeURIComponent(url)}` : (url ?? undefined));

const dateOnly = (iso: string | null) => (iso ? fmtDate(iso, false) : '–');

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'de');

/**
 * Was gerade bearbeitet wird: Artikel-ID, "new" (neuer Artikel), "new:<baugruppe>" (neuer Artikel in einer Baugruppe),
 * "group:<id>" bzw. "group:new" (Baugruppe)
 */
type Editing = string;

export function MaterialPage() {
  const can = useCan();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'reports' ? 'reports' : 'articles';
  const { data: articles, loading, error, reload } = useApi<Article[]>('/api/material/articles');
  const { data: groups, reload: reloadGroups } = useApi<ArticleGroup[]>('/api/material/groups');
  const { data: reports, reload: reloadReports } = useApi<DefectReport[]>('/api/material/reports');
  const [editing, setEditing] = useState<Editing | null>(params.get('article'));
  const [transfer, setTransfer] = useState(false);
  const openCount = reports?.filter((r) => r.status !== 'resolved').length ?? 0;
  const entryCount = articles && groups ? groups.length + articles.filter((a) => !a.groupId).length : null;

  const setTab = (t: string) => setParams(t === 'reports' ? { tab: t } : {});
  const close = () => {
    setEditing(null);
    if (params.get('article')) setParams(tab === 'reports' ? { tab } : {});
  };
  const refresh = () => {
    void reload();
    void reloadGroups();
    void reloadReports();
  };

  return (
    <>
      <PageHeader title="Material" description="Technik-Material erfassen, Quittungen hinterlegen und Defekte verwalten.">
        <Button icon={ArrowUpDown} onClick={() => setTransfer(true)}>
          Import / Export
        </Button>
        {can('material', 'create') && (
          <>
            <Button icon={Boxes} onClick={() => setEditing('group:new')}>
              Neue Baugruppe
            </Button>
            <Button variant="primary" icon={Plus} onClick={() => setEditing('new')}>
              Neuer Artikel
            </Button>
          </>
        )}
      </PageHeader>
      <Tabs
        variant="underline"
        tabs={[
          { key: 'articles', label: `Material${entryCount != null ? ` (${entryCount})` : ''}` },
          { key: 'reports', label: openCount ? `Meldungen (${openCount} offen)` : 'Meldungen' },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === 'articles' ? (
        <ArticleList articles={articles} groups={groups} loading={loading} error={error?.message} onOpen={setEditing} />
      ) : (
        <ReportList reports={reports} articles={articles ?? []} groups={groups ?? []} highlight={params.get('report')} onChanged={refresh} onOpenArticle={setEditing} />
      )}
      {transfer && <MaterialTransferModal onClose={() => setTransfer(false)} onImported={refresh} />}
      {editing?.startsWith('group:') ? (
        // Erst anzeigen, wenn Baugruppen und Artikel geladen sind (Startwerte des Dialogs)
        groups &&
        articles && (
          <GroupModal
          key={editing}
          id={editing === 'group:new' ? null : editing.slice(6)}
          groups={groups}
          articles={articles}
          onOpen={setEditing}
          onClose={close}
          onSaved={(id) => {
            refresh();
            setEditing(`group:${id}`);
          }}
          onDeleted={() => {
            refresh();
            close();
          }}
          />
        )
      ) : (
        editing && (
          <ArticleModal
            key={editing}
            id={editing.startsWith('new') ? null : editing}
            initialGroupId={editing.startsWith('new:') ? editing.slice(4) : null}
            articles={articles ?? []}
            groups={groups ?? []}
            onOpen={setEditing}
            onClose={close}
            onSaved={(id) => {
              refresh();
              setEditing(id);
            }}
            onDeleted={() => {
              refresh();
              close();
            }}
          />
        )
      )}
    </>
  );
}

/** Eine Zeile der Liste: einzelner Artikel oder Baugruppe mit ihren Artikeln */
type Entry =
  | { kind: 'article'; id: string; article: Article }
  | { kind: 'group'; id: string; group: ArticleGroup; members: Article[]; status: ArticleStatus };

function ArticleList({
  articles,
  groups,
  loading,
  error,
  onOpen,
}: {
  articles?: Article[];
  groups?: ArticleGroup[];
  loading: boolean;
  error?: string;
  onOpen: (id: Editing) => void;
}) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [status, setStatus] = useState<'' | ArticleStatus | 'active'>('active');

  /** Baugruppen (mit ihren Artikeln) und Artikel ohne Baugruppe */
  const entries = useMemo<Entry[]>(() => {
    const list: Entry[] = (groups ?? []).map((g) => {
      const members = (articles ?? []).filter((a) => a.groupId === g.id).sort(byName);
      return { kind: 'group', id: g.id, group: g, members, status: groupStatus(members) };
    });
    for (const a of articles ?? []) if (!a.groupId) list.push({ kind: 'article', id: a.id, article: a });
    const info = (e: Entry) => (e.kind === 'group' ? e.group : e.article);
    return list.sort(
      (x, y) =>
        (info(x).category ?? '').localeCompare(info(y).category ?? '', 'de') ||
        (info(x).subcategory ?? '').localeCompare(info(y).subcategory ?? '', 'de') ||
        byName(info(x), info(y)),
    );
  }, [articles, groups]);
  const categories = useMemo(() => categoryTree(entries.map((e) => (e.kind === 'group' ? e.group : e.article))), [entries]);

  const q = query.trim().toLowerCase();
  const matches = (a: Article) => [a.name, a.brand, a.model, a.category, a.subcategory, a.inventoryNumber].some((v) => v?.toLowerCase().includes(q));
  const list = entries.filter((e) => {
    const info = e.kind === 'group' ? e.group : e.article;
    const entryStatus = e.kind === 'group' ? e.status : e.article.status;
    if (category) {
      // Filterwert: Kategorie oder "Kategorie\u0000Unterkategorie"
      const [cat, sub] = category.split('\u0000');
      if ((info.category ?? '') !== cat) return false;
      if (sub !== undefined && (info.subcategory ?? '') !== sub) return false;
    }
    if (status === 'active' ? entryStatus === 'retired' : status && entryStatus !== status) return false;
    if (!q) return true;
    // Die Suche findet Baugruppen auch über ihre Artikel
    return e.kind === 'group' ? [e.group.name, e.group.category, e.group.subcategory].some((v) => v?.toLowerCase().includes(q)) || e.members.some(matches) : matches(e.article);
  });
  const shownArticles = list.flatMap((e) => (e.kind === 'group' ? e.members : [e.article]));
  const value = totals(shownArticles);

  if (error) return <Alert>{error}</Alert>;
  if ((loading && !articles) || !groups) return <Spinner />;
  if (!entries.length)
    return (
      <Card>
        <Empty icon={Package} title="Noch kein Material erfasst">
          Mit „Neuer Artikel“ das erste Gerät erfassen. Mit einem Link zum Shop werden Bild, Beschreibung und Preis automatisch übernommen. Gehören mehrere Artikel zusammen (z.B. Stagebox und Case), fasst
          eine „Baugruppe“ sie zusammen.
        </Empty>
      </Card>
    );

  return (
    <Card>
      <div className="row" style={{ flexWrap: 'wrap', marginBottom: 12 }}>
        <div style={{ position: 'relative', flex: '1 1 220px' }}>
          <Search size={16} style={{ position: 'absolute', left: 10, top: 10, opacity: 0.5 }} />
          <input type="search" placeholder="Suchen (Name, Marke, Modell, Inventar-Nr. …)" value={query} onChange={(e) => setQuery(e.target.value)} style={{ paddingLeft: 32 }} />
        </div>
        <select value={category} onChange={(e) => setCategory(e.target.value)} style={{ flex: '0 1 200px' }}>
          <option value="">Alle Kategorien</option>
          {categories.map(([c, subs]) => [
            <option key={c} value={c}>
              {c || 'Ohne Kategorie'}
            </option>,
            ...subs.map((sub) => (
              <option key={`${c}\u0000${sub}`} value={`${c}\u0000${sub}`}>
                {c} › {sub}
              </option>
            )),
          ])}
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} style={{ flex: '0 1 180px' }}>
          <option value="active">Ohne ausgemusterte</option>
          <option value="">Alle</option>
          {Object.entries(ARTICLE_STATUS).map(([k, v]) => (
            <option key={k} value={k}>
              {v.label}
            </option>
          ))}
        </select>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th style={{ width: 64 }} />
              <th>Artikel</th>
              <th>Kategorie</th>
              <th>Garantie bis</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {list.map((e) => {
              if (e.kind === 'group') {
                const image = e.members.find((m) => m.imageUrl)?.imageUrl;
                const openReports = e.members.reduce((sum, m) => sum + (m.openReports ?? 0), 0);
                return (
                  <tr key={`g${e.id}`} className="clickable" onClick={() => onOpen(`group:${e.id}`)}>
                    <td>{image ? <img className="thumb square" src={imageSrc(image)} alt="" loading="lazy" /> : <div className="thumb square placeholder"><Boxes size={18} /></div>}</td>
                    <td>
                      <div className="cell-title">
                        {e.group.name} <Badge color="blue">Baugruppe</Badge>
                      </div>
                      <div className="cell-sub">
                        <Boxes size={13} style={{ verticalAlign: -2, marginRight: 4 }} />
                        {e.members.length ? e.members.map((m) => (m.quantity > 1 ? `${m.name} × ${m.quantity}` : m.name)).join(', ') : 'Noch keine Artikel'}
                      </div>
                    </td>
                    <td>
                      {e.group.category ?? '–'}
                      {e.group.subcategory && <div className="cell-sub">› {e.group.subcategory}</div>}
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      –{e.members.some((m) => m.fileCount) ? <FileText size={14} style={{ marginLeft: 6, verticalAlign: -2 }} aria-label="Quittung vorhanden" /> : null}
                    </td>
                    <td>
                      <Badge color={ARTICLE_STATUS[e.status].color}>{ARTICLE_STATUS[e.status].label}</Badge>
                      <OpenReports count={openReports} />
                    </td>
                  </tr>
                );
              }
              const a = e.article;
              const warranty = warrantyOf(a);
              const expired = warranty && new Date(warranty) < new Date();
              return (
                <tr key={a.id} className="clickable" onClick={() => onOpen(a.id)}>
                  <td>{a.imageUrl ? <img className="thumb square" src={imageSrc(a.imageUrl)} alt="" loading="lazy" /> : <div className="thumb square placeholder"><Package size={18} /></div>}</td>
                  <td>
                    <div className="cell-title">
                      {a.name}
                      {a.quantity > 1 && <span className="muted"> × {a.quantity}</span>}
                    </div>
                    <div className="cell-sub">{[[a.brand, a.model].filter(Boolean).join(' '), a.inventoryNumber && `#${a.inventoryNumber}`].filter(Boolean).join(' · ')}</div>
                  </td>
                  <td>
                    {a.category ?? '–'}
                    {a.subcategory && <div className="cell-sub">› {a.subcategory}</div>}
                  </td>
                  <td style={{ whiteSpace: 'nowrap', color: expired ? 'var(--muted)' : undefined }}>
                    {dateOnly(warranty)}
                    {a.fileCount ? <FileText size={14} style={{ marginLeft: 6, verticalAlign: -2 }} aria-label="Quittung vorhanden" /> : null}
                  </td>
                  <td>
                    <Badge color={ARTICLE_STATUS[a.status].color}>{ARTICLE_STATUS[a.status].label}</Badge>
                    <OpenReports count={a.openReports ?? 0} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!list.length && <p className="muted">Nichts gefunden.</p>}
        {list.length > 0 && (
          <p className="muted" style={{ marginTop: 10 }}>
            {list.length} {list.length === 1 ? 'Eintrag' : 'Einträge'} ({shownArticles.length} Artikel){value ? ` · Kaufwert ${value}` : ''}
          </p>
        )}
      </div>
    </Card>
  );
}

function OpenReports({ count }: { count: number }) {
  if (!count) return null;
  return (
    <div>
      <small style={{ color: 'var(--danger)' }}>
        {count} offene Meldung{count > 1 ? 'en' : ''}
      </small>
    </div>
  );
}

/** Kategorie und Unterkategorie mit Vorschlägen aus dem bestehenden Material */
function CategoryFields({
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
      <Field label="Kategorie">
        <input type="text" value={category} onChange={(e) => onChange(e.target.value, subcategory)} list="material-categories" disabled={disabled} />
        <datalist id="material-categories">
          {categories.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
      </Field>
      <Field label="Unterkategorie">
        <input
          type="text"
          value={subcategory}
          onChange={(e) => onChange(category, e.target.value)}
          list="material-subcategories"
          disabled={disabled || !category.trim()}
          placeholder={category.trim() ? 'z.B. Mikrofone' : 'Zuerst eine Kategorie wählen'}
        />
        <datalist id="material-subcategories">
          {subcategories.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
      </Field>
    </>
  );
}

type FormState = Omit<Article, 'id' | 'fileCount' | 'openReports' | 'quantity' | 'groupId' | 'purchases'> & {
  groupId: string;
  quantity: string;
};

/** Kauf im Formular (Eingabewerte als Text) */
interface PurchaseRow {
  key: string;
  id: string | null;
  date: string;
  quantity: string;
  price: string;
  currency: string;
  warrantyUntil: string;
  note: string;
}

let rowKey = 0;
const emptyPurchase = (): PurchaseRow => ({ key: `n${++rowKey}`, id: null, date: '', quantity: '1', price: '', currency: 'CHF', warrantyUntil: '', note: '' });
const toPurchaseRow = (p: Purchase): PurchaseRow => ({
  key: p.id,
  id: p.id,
  date: p.date?.slice(0, 10) ?? '',
  quantity: String(p.quantity),
  price: p.price?.toString() ?? '',
  currency: p.currency,
  warrantyUntil: p.warrantyUntil?.slice(0, 10) ?? '',
  note: p.note ?? '',
});
/** Leere Zeile (nur Anzahl) zählt nicht als Kauf */
const isEmptyPurchase = (p: PurchaseRow) => !p.date && !p.price && !p.warrantyUntil && !p.note.trim();

const EMPTY: FormState = {
  name: '',
  brand: '',
  model: '',
  category: '',
  subcategory: '',
  description: '',
  imageUrl: '',
  productUrl: '',
  inventoryNumber: '',
  quantity: '1',
  status: 'ok',
  notes: '',
  groupId: '',
};

const toForm = (a: Article): FormState => ({
  ...EMPTY,
  ...Object.fromEntries(Object.entries(a).map(([k, v]) => [k, v ?? ''])),
  quantity: String(a.quantity ?? 1),
});

function ArticleModal({
  id,
  initialGroupId,
  articles,
  groups,
  onOpen,
  onClose,
  onSaved,
  onDeleted,
}: {
  id: string | null;
  /** Neuer Artikel direkt in einer Baugruppe */
  initialGroupId: string | null;
  articles: Article[];
  groups: ArticleGroup[];
  onOpen: (id: Editing) => void;
  onClose: () => void;
  onSaved: (id: string) => void;
  onDeleted: () => void;
}) {
  const can = useCan();
  const { data: detail, reload, error: loadError } = useApi<ArticleDetail>(id ? `/api/material/articles/${id}` : null);
  const initialGroup = groups.find((g) => g.id === initialGroupId);
  // Neuer Artikel in einer Baugruppe: Kategorie der Baugruppe übernehmen
  const [form, setForm] = useState<FormState>(() =>
    initialGroup ? { ...EMPTY, groupId: initialGroup.id, category: initialGroup.category ?? '', subcategory: initialGroup.subcategory ?? '' } : EMPTY,
  );
  // Neuer Artikel: mit einer leeren Kaufzeile beginnen
  const [purchases, setPurchases] = useState<PurchaseRow[]>(() => (id ? [] : [emptyPurchase()]));
  const [link, setLink] = useState('');
  const [metaInfo, setMetaInfo] = useState<string | null>(null);
  const save = useAction();
  const meta = useAction();
  const editable = id ? can('material', 'edit') : can('material', 'create');
  const group = groups.find((g) => g.id === form.groupId);
  const realPurchases = purchases.filter((p) => !isEmptyPurchase(p));
  /** Mit Käufen ergibt sich die Anzahl aus den Käufen */
  const purchaseQuantity = realPurchases.length ? realPurchases.reduce((sum, p) => sum + (Math.max(0, Math.round(Number(p.quantity))) || 0), 0) : null;

  useEffect(() => {
    if (!detail) return;
    setForm(toForm(detail));
    setPurchases(detail.purchases.map(toPurchaseRow));
  }, [detail]);

  const setPurchase = (key: string, patch: Partial<PurchaseRow>) => setPurchases((list) => list.map((p) => (p.key === key ? { ...p, ...patch } : p)));

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));

  /** Angaben aus dem Link übernehmen; bereits ausgefüllte Felder bleiben, ausser sie sind leer */
  const readLink = async () => {
    setMetaInfo(null);
    const url = link.trim() || form.productUrl?.trim();
    if (!url) return;
    const res = await meta.run(() => api.post<ProductMeta>('/api/material/metadata', { url }));
    if (!res) return;
    const found: string[] = [];
    const next: FormState = { ...form, productUrl: res.url };
    const fill = (key: keyof FormState, value: string | undefined, label: string) => {
      if (!value) return;
      found.push(label);
      if (!form[key]) (next as Record<string, unknown>)[key] = value;
    };
    fill('name', res.name, 'Name');
    fill('brand', res.brand, 'Marke');
    fill('model', res.model, 'Modell');
    fill('category', res.category, 'Kategorie');
    fill('description', res.description, 'Beschreibung');
    fill('imageUrl', res.imageUrl, 'Bild');
    // Preis aus dem Shop nur als Vorschlag für einen leeren Stückpreis (erster Kauf)
    if (res.price != null) {
      found.push('Preis');
      const first = purchases[0];
      if (!first) setPurchases([{ ...emptyPurchase(), price: String(res.price), currency: res.currency ?? 'CHF' }]);
      else if (!first.price) setPurchase(first.key, { price: String(res.price), ...(res.currency ? { currency: res.currency } : {}) });
    }
    setForm(next);
    setLink('');
    setMetaInfo(found.length ? `Übernommen: ${found.join(', ')}. Bereits ausgefüllte Felder wurden nicht überschrieben.` : 'Auf dieser Seite wurden keine Produktangaben gefunden.');
  };

  const submit = async () => {
    const body = {
      ...form,
      quantity: purchaseQuantity ?? (Number(form.quantity) || 0),
      purchases: realPurchases.map((p) => ({
        id: p.id,
        date: p.date || null,
        quantity: Math.max(0, Math.round(Number(p.quantity))) || 0,
        price: p.price === '' ? null : Number(p.price),
        currency: p.currency.trim() || 'CHF',
        warrantyUntil: p.warrantyUntil || null,
        note: p.note.trim() || null,
      })),
      groupId: form.groupId || null,
      subcategory: form.category?.trim() ? form.subcategory : null,
    };
    const res = await save.run(() => (id ? api.patch<Article>(`/api/material/articles/${id}`, body) : api.post<Article>('/api/material/articles', body)));
    if (!res) return;
    // Neu erstellt: offen lassen, damit gleich die Quittung hochgeladen werden kann
    onSaved(res.id);
    if (id) onClose();
  };

  if (id && !detail && !loadError)
    return (
      <Modal title="Artikel" onClose={onClose} wide>
        <Spinner />
      </Modal>
    );

  return (
    <Modal
      title={id ? form.name || 'Artikel' : 'Neuer Artikel'}
      onClose={onClose}
      wide
      footer={
        <div className="row between" style={{ width: '100%' }}>
          <div>
            {id && can('material', 'delete') && (
              <ConfirmButton
                question="Artikel mit Meldungen löschen? Quittungen, die zu keinem anderen Artikel gehören, werden ebenfalls gelöscht."
                onConfirm={async () => (await api.del(`/api/material/articles/${id}`), onDeleted())}>
                Löschen
              </ConfirmButton>
            )}
          </div>
          <div className="row">
            <Button onClick={onClose}>{editable ? 'Abbrechen' : 'Schliessen'}</Button>
            {editable && (
              <Button variant="primary" busy={save.busy} onClick={submit}>
                {id ? 'Speichern' : 'Erstellen'}
              </Button>
            )}
          </div>
        </div>
      }
    >
      <div className="stack">
        <Alert>{loadError?.message ?? save.error}</Alert>
        {group && (
          <Alert kind="info">
            Gehört zur Baugruppe{' '}
            <button className="link-button" onClick={() => onOpen(`group:${group.id}`)}>
              {group.name}
            </button>
            . In der Materialliste erscheint die Baugruppe.
          </Alert>
        )}
        {editable && (
          <Field label="Link zum Artikel (Shop oder Hersteller)" hint="Bild, Beschreibung, Kategorie, Marke und Preis werden von der Seite übernommen, soweit vorhanden.">
            <div className="row" style={{ flexWrap: 'nowrap' }}>
              <input
                type="text"
                placeholder={form.productUrl || 'https://…'}
                value={link}
                onChange={(e) => setLink(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void readLink()}
              />
              <Button icon={Wand2} busy={meta.busy} onClick={readLink} disabled={!link.trim() && !form.productUrl}>
                Daten übernehmen
              </Button>
            </div>
          </Field>
        )}
        <Alert>{meta.error}</Alert>
        {metaInfo && <Alert kind="info">{metaInfo}</Alert>}

        <div className="article-head">
          {form.imageUrl ? (
            <img className="article-image" src={imageSrc(form.imageUrl)} alt="" />
          ) : (
            <div className="article-image placeholder">
              <Package size={32} />
            </div>
          )}
          <div className="grid grid-2" style={{ flex: 1 }}>
            <div style={{ gridColumn: '1 / -1' }}>
              <Field label="Name *">
                <input type="text" value={form.name} onChange={(e) => set('name', e.target.value)} disabled={!editable} />
              </Field>
            </div>
            <CategoryFields
              category={form.category ?? ''}
              subcategory={form.subcategory ?? ''}
              onChange={(category, subcategory) => setForm((f) => ({ ...f, category, subcategory }))}
              articles={articles}
              groups={groups}
              disabled={!editable}
            />
            <Field label="Marke">
              <input type="text" value={form.brand ?? ''} onChange={(e) => set('brand', e.target.value)} disabled={!editable} />
            </Field>
            <Field label="Modell / Artikelnummer">
              <input type="text" value={form.model ?? ''} onChange={(e) => set('model', e.target.value)} disabled={!editable} />
            </Field>
          </div>
        </div>

        <div className="grid grid-3">
          <Field label="Anzahl" hint={purchaseQuantity != null ? 'Summe der Käufe' : undefined}>
            <input
              type="number"
              min={0}
              value={purchaseQuantity ?? form.quantity}
              onChange={(e) => set('quantity', e.target.value)}
              disabled={!editable || purchaseQuantity != null}
            />
          </Field>
          <Field label="Status">
            <select value={form.status} onChange={(e) => set('status', e.target.value as ArticleStatus)} disabled={!editable}>
              {Object.entries(ARTICLE_STATUS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Inventar-Nr.">
            <input type="text" value={form.inventoryNumber ?? ''} onChange={(e) => set('inventoryNumber', e.target.value)} disabled={!editable} />
          </Field>
          <Field label="Baugruppe" hint="Z.B. Stagebox und Case: erscheinen zusammen als ein Eintrag.">
            <select value={form.groupId} onChange={(e) => set('groupId', e.target.value)} disabled={!editable}>
              <option value="">– keine –</option>
              {[...groups].sort(byName).map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Bild (URL)">
            <input type="text" value={form.imageUrl ?? ''} onChange={(e) => set('imageUrl', e.target.value)} disabled={!editable} />
          </Field>
        </div>
        <PurchasesSection purchases={purchases} editable={editable} onChange={setPurchase} onAdd={() => setPurchases((list) => [...list, emptyPurchase()])} onRemove={(key) => setPurchases((list) => list.filter((p) => p.key !== key))} />
        <Field label="Link zum Artikel">
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <input type="text" value={form.productUrl ?? ''} onChange={(e) => set('productUrl', e.target.value)} disabled={!editable} />
            {form.productUrl && (
              <a className="btn icon-only" href={form.productUrl} target="_blank" rel="noreferrer" title="Öffnen">
                <ExternalLink size={16} />
              </a>
            )}
          </div>
        </Field>
        <Field label="Beschreibung">
          <textarea className="prose" rows={4} value={form.description ?? ''} onChange={(e) => set('description', e.target.value)} disabled={!editable} />
        </Field>
        <Field label="Notizen (intern)">
          <textarea className="prose" rows={2} value={form.notes ?? ''} onChange={(e) => set('notes', e.target.value)} disabled={!editable} />
        </Field>
        {!id && <p className="muted">Quittungen können nach dem Erstellen hinterlegt werden.</p>}
        {id && detail && (
          <>
            <FilesSection article={detail} onChanged={reload} />
            <ReportsSection article={detail} onChanged={reload} />
          </>
        )}
      </div>
    </Modal>
  );
}

/** Käufe eines Artikels: derselbe Artikel kann mehrmals (zu anderen Daten und Preisen) gekauft werden */
function PurchasesSection({
  purchases,
  editable,
  onChange,
  onAdd,
  onRemove,
}: {
  purchases: PurchaseRow[];
  editable: boolean;
  onChange: (key: string, patch: Partial<PurchaseRow>) => void;
  onAdd: () => void;
  onRemove: (key: string) => void;
}) {
  const filled = purchases.filter((p) => !isEmptyPurchase(p));
  const sum = new Map<string, number>();
  for (const p of filled) if (p.price !== '') sum.set(p.currency || 'CHF', (sum.get(p.currency || 'CHF') ?? 0) + Number(p.price) * (Number(p.quantity) || 0));
  return (
    <div className="section" style={{ marginTop: 0 }}>
      <div className="row between">
        <h3>Käufe</h3>
        {editable && (
          <Button size="small" icon={Plus} onClick={onAdd}>
            Kauf hinzufügen
          </Button>
        )}
      </div>
      {purchases.length === 0 ? (
        <p className="muted">Noch kein Kauf erfasst. Wurde der Artikel mehrmals gekauft (z.B. später ein weiteres Stück), jeden Kauf mit Datum, Anzahl und Stückpreis erfassen.</p>
      ) : (
        <div className="table-wrap">
          <table className="purchase-table">
            <thead>
              <tr>
                <th>Kaufdatum</th>
                <th style={{ width: 80 }}>Anzahl</th>
                <th style={{ width: 120 }}>Stückpreis</th>
                <th style={{ width: 80 }}>Währung</th>
                <th>Garantie bis</th>
                <th>Notiz (Händler, Rechnung)</th>
                {editable && <th style={{ width: 40 }} />}
              </tr>
            </thead>
            <tbody>
              {purchases.map((p) => (
                <tr key={p.key}>
                  <td>
                    <input type="date" aria-label="Kaufdatum" value={p.date} onChange={(e) => onChange(p.key, { date: e.target.value })} disabled={!editable} />
                  </td>
                  <td>
                    <input type="number" min={0} aria-label="Anzahl" value={p.quantity} onChange={(e) => onChange(p.key, { quantity: e.target.value })} disabled={!editable} />
                  </td>
                  <td>
                    <input type="number" min={0} step="0.05" aria-label="Stückpreis" value={p.price} onChange={(e) => onChange(p.key, { price: e.target.value })} disabled={!editable} />
                  </td>
                  <td>
                    <input type="text" aria-label="Währung" value={p.currency} onChange={(e) => onChange(p.key, { currency: e.target.value.toUpperCase() })} disabled={!editable} maxLength={8} />
                  </td>
                  <td>
                    <input type="date" aria-label="Garantie bis" value={p.warrantyUntil} onChange={(e) => onChange(p.key, { warrantyUntil: e.target.value })} disabled={!editable} />
                  </td>
                  <td>
                    <input type="text" aria-label="Notiz zum Kauf" value={p.note} maxLength={500} onChange={(e) => onChange(p.key, { note: e.target.value })} disabled={!editable} />
                  </td>
                  {editable && (
                    <td>
                      <Button size="small" variant="ghost" icon={X} title="Kauf entfernen" aria-label="Kauf entfernen" onClick={() => onRemove(p.key)} />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {filled.length > 1 && sum.size > 0 && (
        <small className="muted">
          Gesamt: {filled.reduce((n, p) => n + (Number(p.quantity) || 0), 0)} Stück · Kaufwert {[...sum].map(([c, v]) => fmtMoney(v, c)).join(' + ')}
        </small>
      )}
    </div>
  );
}

/** Baugruppe bearbeiten: Angaben und zugehörige Artikel */
function GroupModal({
  id,
  groups,
  articles,
  onOpen,
  onClose,
  onSaved,
  onDeleted,
}: {
  id: string | null;
  groups: ArticleGroup[];
  articles: Article[];
  onOpen: (id: Editing) => void;
  onClose: () => void;
  onSaved: (id: string) => void;
  onDeleted: () => void;
}) {
  const can = useCan();
  const group = groups.find((g) => g.id === id);
  const [form, setForm] = useState({ name: group?.name ?? '', category: group?.category ?? '', subcategory: group?.subcategory ?? '', description: group?.description ?? '' });
  const [memberIds, setMemberIds] = useState<string[]>(() => articles.filter((a) => id && a.groupId === id).map((a) => a.id));
  /** Anzahl je Artikel in der Baugruppe (Eingabe, gespeichert mit der Baugruppe) */
  const [quantities, setQuantities] = useState<Record<string, string>>(() => Object.fromEntries(articles.map((a) => [a.id, String(a.quantity)])));
  const save = useAction();
  const editable = id ? can('material', 'edit') : can('material', 'create');
  const members = articles.filter((a) => memberIds.includes(a.id)).sort(byName);
  const groupName = (gid: string | null) => groups.find((g) => g.id === gid)?.name;
  /** Hinzufügen: Artikel ohne Baugruppe zuerst, Artikel anderer Baugruppen werden verschoben */
  const candidates = articles.filter((a) => !memberIds.includes(a.id)).sort((a, b) => Number(Boolean(a.groupId)) - Number(Boolean(b.groupId)) || byName(a, b));
  const changed =
    memberIds.length !== articles.filter((a) => id && a.groupId === id).length ||
    memberIds.some((m) => articles.find((a) => a.id === m)?.groupId !== id) ||
    members.some((m) => !m.purchases.length && quantities[m.id] !== String(m.quantity));

  const submit = async (then?: (id: string) => void) => {
    const body = {
      ...form,
      subcategory: form.category.trim() ? form.subcategory : null,
      articleIds: memberIds,
      // Anzahl nur bei Artikeln ohne Käufe (sonst ergibt sie sich aus den Käufen)
      quantities: Object.fromEntries(
        memberIds.filter((m) => !articles.find((a) => a.id === m)?.purchases.length).map((m) => [m, Math.max(0, Math.round(Number(quantities[m]) || 0))]),
      ),
    };
    const res = await save.run(() => (id ? api.patch<ArticleGroup>(`/api/material/groups/${id}`, body) : api.post<ArticleGroup>('/api/material/groups', body)));
    if (!res) return;
    if (then) return then(res.id);
    onSaved(res.id);
    if (id) onClose();
  };

  if (id && !group)
    return (
      <Modal title="Baugruppe" onClose={onClose}>
        {groups.length ? <Alert>Diese Baugruppe gibt es nicht mehr.</Alert> : <Spinner />}
      </Modal>
    );

  return (
    <Modal
      title={id ? form.name || 'Baugruppe' : 'Neue Baugruppe'}
      onClose={onClose}
      wide
      footer={
        <div className="row between" style={{ width: '100%' }}>
          <div>
            {id && can('material', 'delete') && (
              <ConfirmButton question="Baugruppe auflösen? Die Artikel bleiben erhalten und erscheinen wieder einzeln." onConfirm={async () => (await api.del(`/api/material/groups/${id}`), onDeleted())}>
                Auflösen
              </ConfirmButton>
            )}
          </div>
          <div className="row">
            <Button onClick={onClose}>{editable ? 'Abbrechen' : 'Schliessen'}</Button>
            {editable && (
              <Button variant="primary" busy={save.busy} onClick={() => void submit()}>
                {id ? 'Speichern' : 'Erstellen'}
              </Button>
            )}
          </div>
        </div>
      }
    >
      <div className="stack">
        <p className="muted">
          Eine Baugruppe fasst einzeln erfasste Artikel zusammen, die gemeinsam verwendet werden, z.B. eine Stagebox in ihrem Case. Jeder Artikel behält Preis, Quittung und Meldungen; in der Materialliste
          erscheint die Baugruppe als ein Eintrag.
        </p>
        <Alert>{save.error}</Alert>
        <div className="grid grid-2">
          <div style={{ gridColumn: '1 / -1' }}>
            <Field label="Name *">
              <input type="text" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} disabled={!editable} placeholder="z.B. DL32 Stagebox im Case" autoFocus={!id} />
            </Field>
          </div>
          <CategoryFields
            category={form.category}
            subcategory={form.subcategory}
            onChange={(category, subcategory) => setForm((f) => ({ ...f, category, subcategory }))}
            articles={articles}
            groups={groups}
            disabled={!editable}
          />
        </div>
        <Field label="Beschreibung">
          <textarea className="prose" rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} disabled={!editable} />
        </Field>

        <div className="section">
          <div className="row between">
            <h3>Artikel in dieser Baugruppe</h3>
            {editable && can('material', 'create') && (
              <Button
                size="small"
                icon={Plus}
                busy={save.busy}
                onClick={() => (id && !changed ? onOpen(`new:${id}`) : void submit((gid) => onOpen(`new:${gid}`)))}
                disabled={!form.name.trim()}
                title={form.name.trim() ? undefined : 'Zuerst einen Namen eingeben'}
              >
                Neuer Artikel
              </Button>
            )}
          </div>
          {members.length === 0 ? (
            <p className="muted">Noch keine Artikel. Vorhandene unten auswählen oder mit „Neuer Artikel“ direkt in dieser Baugruppe erfassen.</p>
          ) : (
            <div className="stack" style={{ gap: 6 }}>
              {members.map((p) => (
                <div key={p.id} className="row between file-row" style={{ flexWrap: 'nowrap' }}>
                  <button className="link-button row" style={{ gap: 10, textAlign: 'left' }} onClick={() => onOpen(p.id)}>
                    {p.imageUrl ? <img className="thumb square small" src={imageSrc(p.imageUrl)} alt="" /> : <span className="thumb square small placeholder"><Package size={14} /></span>}
                    <span>
                      <span className="cell-title">{p.name}</span>
                      <span className="cell-sub" style={{ display: 'block' }}>
                        {[[p.brand, p.model].filter(Boolean).join(' '), p.groupId && p.groupId !== id && `wird aus „${groupName(p.groupId)}“ verschoben`].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                  </button>
                  <div className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
                    {p.status !== 'ok' && <Badge color={ARTICLE_STATUS[p.status].color}>{ARTICLE_STATUS[p.status].label}</Badge>}
                    <label className="row" style={{ gap: 4, flexWrap: 'nowrap' }} title="Anzahl in der Baugruppe">
                      <span className="muted">×</span>
                      <input
                        type="number"
                        min={0}
                        className="qty-input"
                        aria-label={`Anzahl ${p.name}`}
                        value={p.purchases.length ? String(p.quantity) : (quantities[p.id] ?? String(p.quantity))}
                        onChange={(e) => setQuantities((q) => ({ ...q, [p.id]: e.target.value }))}
                        disabled={!editable || p.purchases.length > 0}
                        title={p.purchases.length ? 'Ergibt sich aus den Käufen (im Artikel ändern)' : undefined}
                      />
                    </label>
                    <small className="muted" style={{ whiteSpace: 'nowrap', minWidth: 90, textAlign: 'right' }} title="Kaufwert (alle Käufe)">
                      {totals([p]) || '–'}
                    </small>
                    {editable && (
                      <Button size="small" variant="ghost" icon={X} title="Aus der Baugruppe entfernen" aria-label="Entfernen" onClick={() => setMemberIds((ids) => ids.filter((m) => m !== p.id))} />
                    )}
                  </div>
                </div>
              ))}
              <small className="muted">Kaufwert gesamt: {totals(members) || '–'}</small>
            </div>
          )}
          {editable && candidates.length > 0 && (
            <select value="" onChange={(e) => e.target.value && setMemberIds((ids) => [...ids, e.target.value])}>
              <option value="">Vorhandenen Artikel hinzufügen …</option>
              {candidates.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                  {a.groupId ? ` (in „${groupName(a.groupId)}“)` : ''}
                </option>
              ))}
            </select>
          )}
          {editable && changed && id && <small className="muted">Änderungen an den Artikeln werden mit „Speichern“ übernommen.</small>}
        </div>
      </div>
    </Modal>
  );
}

function FilesSection({ article, onChanged }: { article: ArticleDetail; onChanged: () => void }) {
  const can = useCan();
  const input = useRef<HTMLInputElement>(null);
  const upload = useAction();
  const [picking, setPicking] = useState(false);

  const onFiles = async (files: FileList | null) => {
    for (const file of Array.from(files ?? [])) {
      const ok = await upload.run(() => api.upload(`/api/material/articles/${article.id}/files?name=${encodeURIComponent(file.name)}`, file));
      if (ok === undefined) break;
    }
    if (input.current) input.current.value = '';
    onChanged();
  };

  const unlink = async (f: ArticleFile) => {
    await api.del(`/api/material/articles/${article.id}/files/${f.id}`);
    onChanged();
  };

  return (
    <div className="section">
      <div className="row between">
        <h3>Quittungen</h3>
        {can('material', 'edit') && (
          <div className="row" style={{ gap: 6 }}>
            <input ref={input} type="file" accept="application/pdf,image/jpeg,image/png,image/webp,image/heic" multiple hidden onChange={(e) => void onFiles(e.target.files)} />
            <Button size="small" icon={Paperclip} onClick={() => setPicking(true)}>
              Vorhandene verknüpfen
            </Button>
            <Button size="small" icon={Upload} busy={upload.busy} onClick={() => input.current?.click()}>
              Hochladen
            </Button>
          </div>
        )}
      </div>
      <Alert>{upload.error}</Alert>
      {article.files.length === 0 ? (
        <p className="muted">Noch keine Quittung hinterlegt (PDF oder Foto, max. 10 MB). Praktisch für Garantiefälle. Stehen mehrere Artikel auf einer Quittung, sie einmal hochladen und bei den anderen Artikeln mit „Vorhandene verknüpfen“ hinzufügen.</p>
      ) : (
        <div className="stack" style={{ gap: 6 }}>
          {article.files.map((f) => {
            const own = f.articles.some((a) => a.id === article.id);
            const others = f.articles.filter((a) => a.id !== article.id);
            return (
              <div key={f.id} className="row between file-row">
                <div>
                  <a href={`/api/material/files/${f.id}`} target="_blank" rel="noreferrer" className="row" style={{ gap: 8 }}>
                    <FileText size={16} />
                    {f.fileName}
                  </a>
                  {others.length > 0 && (
                    <small className="muted">
                      {own ? 'Auch bei' : 'Von'}: {others.map((a) => a.name).join(', ')}
                    </small>
                  )}
                </div>
                <div className="row" style={{ gap: 6 }}>
                  <small className="muted">
                    {fmtBytes(f.size)} · {dateOnly(f.createdAt)}
                  </small>
                  <a className="btn small ghost icon-only" href={`/api/material/files/${f.id}?download=1`} title="Herunterladen">
                    <Download size={15} />
                  </a>
                  {can('material', 'edit') && own && (
                    <ConfirmButton
                      title={others.length ? 'Von diesem Artikel entfernen' : 'Löschen'}
                      question={
                        others.length
                          ? `„${f.fileName}“ von diesem Artikel entfernen? Bei ${others.map((a) => a.name).join(', ')} bleibt die Quittung erhalten.`
                          : `„${f.fileName}“ löschen?`
                      }
                      onConfirm={() => unlink(f)}
                    >
                      {others.length ? <Unlink size={15} /> : <Trash2 size={15} />}
                    </ConfirmButton>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {picking && (
        <FilePicker
          article={article}
          onClose={() => setPicking(false)}
          onLinked={() => {
            setPicking(false);
            onChanged();
          }}
        />
      )}
    </div>
  );
}

/** Bereits hochgeladene Quittung mit diesem Artikel verknüpfen */
function FilePicker({ article, onClose, onLinked }: { article: ArticleDetail; onClose: () => void; onLinked: () => void }) {
  const { data, error } = useApi<ArticleFile[]>('/api/material/files');
  const [query, setQuery] = useState('');
  const link = useAction();
  const q = query.trim().toLowerCase();
  const list = (data ?? []).filter((f) => !f.articles.some((a) => a.id === article.id) && (!q || [f.fileName, ...f.articles.map((a) => a.name)].some((v) => v.toLowerCase().includes(q))));
  return (
    <Modal title="Vorhandene Quittung verknüpfen" onClose={onClose}>
      <div className="stack">
        <input type="search" placeholder="Suchen (Dateiname oder Artikel)" value={query} onChange={(e) => setQuery(e.target.value)} autoFocus />
        <Alert>{error?.message ?? link.error}</Alert>
        {!data ? (
          <Spinner />
        ) : list.length === 0 ? (
          <p className="muted">Keine weiteren Quittungen vorhanden.</p>
        ) : (
          <div className="stack" style={{ gap: 6, maxHeight: 380, overflow: 'auto' }}>
            {list.map((f) => (
              <button
                key={f.id}
                className="file-row picker-row"
                disabled={link.busy}
                onClick={() =>
                  void link.run(async () => {
                    await api.post(`/api/material/articles/${article.id}/files/${f.id}`);
                    onLinked();
                  })
                }
              >
                <span className="row" style={{ gap: 8 }}>
                  <FileText size={16} />
                  <b>{f.fileName}</b>
                </span>
                <small className="muted">
                  {dateOnly(f.createdAt)} · {f.articles.map((a) => a.name).join(', ') || 'keinem Artikel zugeordnet'}
                </small>
              </button>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}

function ReportsSection({ article, onChanged }: { article: ArticleDetail; onChanged: () => void }) {
  const [text, setText] = useState('');
  const [adding, setAdding] = useState(false);
  const add = useAction();

  const submit = async () => {
    const ok = await add.run(() => api.post(`/api/material/articles/${article.id}/reports`, { description: text }));
    if (ok) {
      setText('');
      setAdding(false);
      onChanged();
    }
  };

  return (
    <div className="section">
      <div className="row between">
        <h3>Defektmeldungen</h3>
        {!adding && (
          <Button size="small" icon={AlertTriangle} onClick={() => setAdding(true)}>
            Defekt erfassen
          </Button>
        )}
      </div>
      {adding && (
        <div className="stack">
          <textarea className="prose" rows={3} placeholder="Was ist defekt?" value={text} onChange={(e) => setText(e.target.value)} autoFocus />
          <Alert>{add.error}</Alert>
          <div className="row">
            <Button variant="primary" size="small" busy={add.busy} onClick={submit}>
              Melden
            </Button>
            <Button size="small" onClick={() => setAdding(false)}>
              Abbrechen
            </Button>
          </div>
        </div>
      )}
      {article.reports.length === 0 ? (
        <p className="muted">Keine Meldungen.</p>
      ) : (
        <div className="stack" style={{ gap: 8 }}>
          {article.reports.map((r) => (
            <div key={r.id} className="report-row">
              <div className="row between">
                <small className="muted">
                  {fmtDate(r.createdAt)} · {r.reporterName}
                </small>
                <Badge color={REPORT_STATUS[r.status].color}>{REPORT_STATUS[r.status].label}</Badge>
              </div>
              <div style={{ whiteSpace: 'pre-wrap' }}>{r.description}</div>
              <ReportContact report={r} />
              <ReportPhotos report={r} />
              {r.note && <small className="muted">Notiz: {r.note}</small>}
            </div>
          ))}
        </div>
      )}
      <Field label="Direkter Melde-Link für diesen Artikel" hint="Z.B. als QR-Code auf das Gerät kleben. Jede Person mit dem Link kann einen Defekt melden.">
        <CopyField value={article.reportUrl} />
      </Field>
    </div>
  );
}

function ReportList({
  reports,
  articles,
  groups,
  highlight,
  onChanged,
  onOpenArticle,
}: {
  reports?: DefectReport[];
  articles: Article[];
  groups: ArticleGroup[];
  highlight: string | null;
  onChanged: () => void;
  onOpenArticle: (id: string) => void;
}) {
  const [filter, setFilter] = useState<'open' | 'all'>('open');
  if (!reports) return <Spinner />;
  const list = reports.filter((r) => filter === 'all' || r.status !== 'resolved');
  return (
    <Card>
      <div className="row between" style={{ marginBottom: 12 }}>
        <Tabs
          tabs={[
            { key: 'open', label: 'Offen' },
            { key: 'all', label: 'Alle' },
          ]}
          value={filter}
          onChange={setFilter}
        />
        <ReportLinkHint />
      </div>
      {list.length === 0 ? (
        <Empty icon={AlertTriangle} title={filter === 'open' ? 'Keine offenen Meldungen' : 'Noch keine Meldungen'} />
      ) : (
        <div className="stack" style={{ gap: 10 }}>
          {list.map((r) => (
            <ReportCard key={r.id} report={r} articles={articles} groups={groups} highlight={r.id === highlight} onChanged={onChanged} onOpenArticle={onOpenArticle} />
          ))}
        </div>
      )}
    </Card>
  );
}

function ReportCard({
  report,
  articles,
  groups,
  highlight,
  onChanged,
  onOpenArticle,
}: {
  report: DefectReport;
  articles: Article[];
  groups: ArticleGroup[];
  highlight: boolean;
  onChanged: () => void;
  onOpenArticle: (id: string) => void;
}) {
  const can = useCan();
  const [note, setNote] = useState(report.note ?? '');
  const [assigning, setAssigning] = useState(false);
  const update = useAction();
  const ref = useRef<HTMLDivElement>(null);
  const assignable = useMemo(
    () =>
      articles
        .filter((a) => a.status !== 'retired' || a.id === report.articleId)
        .sort((a, b) => (a.category ?? '').localeCompare(b.category ?? '') || (a.subcategory ?? '').localeCompare(b.subcategory ?? '') || a.name.localeCompare(b.name)),
    [articles, report.articleId],
  );
  useEffect(() => {
    if (highlight) ref.current?.scrollIntoView({ block: 'center' });
  }, [highlight]);

  const patch = async (body: Record<string, unknown>) => {
    const ok = await update.run(() => api.patch(`/api/material/reports/${report.id}`, body));
    if (ok) onChanged();
  };

  return (
    <div ref={ref} className={`report-row ${highlight ? 'highlight' : ''}`}>
      <div className="row between" style={{ alignItems: 'flex-start' }}>
        <div className="row" style={{ alignItems: 'flex-start' }}>
          {report.article?.imageUrl ? (
            <img className="thumb square" src={imageSrc(report.article.imageUrl)} alt="" />
          ) : (
            <div className="thumb square placeholder">
              <Package size={18} />
            </div>
          )}
          <div>
            {report.article ? (
              <button className="link-button cell-title" onClick={() => onOpenArticle(report.article!.id)}>
                {report.article.name}
              </button>
            ) : (
              <div className="row" style={{ gap: 8 }}>
                <span className="cell-title">{report.itemText || 'Unbekanntes Gerät'}</span>
                <Badge color="yellow">Ohne Artikel</Badge>
              </div>
            )}
            <div className="cell-sub">
              {fmtDate(report.createdAt)}
              {report.article?.group && ` · Baugruppe ${report.article.group.name}`}
              {report.article && report.itemText && ` · gemeldet als „${report.itemText}“`}
            </div>
          </div>
        </div>
        <Badge color={REPORT_STATUS[report.status].color}>{REPORT_STATUS[report.status].label}</Badge>
      </div>
      <div style={{ whiteSpace: 'pre-wrap', margin: '8px 0 4px' }}>{report.description}</div>
      <ReportContact report={report} />
      <ReportPhotos report={report} />
      {can('material', 'edit') ? (
        <div className="stack" style={{ gap: 8, marginTop: 8 }}>
          {(!report.article || assigning) && (
            <select
              value={report.articleId ?? ''}
              onChange={(e) => {
                setAssigning(false);
                if (e.target.value) void patch({ articleId: e.target.value });
              }}
            >
              <option value="">{report.article ? '– anderen Artikel wählen –' : 'Artikel zuordnen …'}</option>
              {assignable.map((a) => (
                <option key={a.id} value={a.id}>
                  {[a.category, a.subcategory].filter(Boolean).join(' › ') ? `${[a.category, a.subcategory].filter(Boolean).join(' › ')}: ` : ''}
                  {a.name}
                  {a.groupId ? ` (${groups.find((g) => g.id === a.groupId)?.name ?? 'Baugruppe'})` : ''}
                </option>
              ))}
            </select>
          )}
          <input type="text" placeholder="Interne Notiz (z.B. „zur Reparatur gebracht“)" value={note} onChange={(e) => setNote(e.target.value)} onBlur={() => note !== (report.note ?? '') && void patch({ note })} />
          <Alert>{update.error}</Alert>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            {report.status === 'open' && (
              <Button size="small" busy={update.busy} onClick={() => void patch({ status: 'in_progress', note })}>
                In Bearbeitung
              </Button>
            )}
            {report.status !== 'resolved' ? (
              <>
                {report.article && (
                  <Button size="small" variant="primary" busy={update.busy} onClick={() => void patch({ status: 'resolved', note, articleOk: true })}>
                    Erledigt, Artikel wieder in Ordnung
                  </Button>
                )}
                <Button size="small" variant={report.article ? undefined : 'primary'} busy={update.busy} onClick={() => void patch({ status: 'resolved', note })}>
                  Erledigt
                </Button>
              </>
            ) : (
              <Button size="small" busy={update.busy} onClick={() => void patch({ status: 'open' })}>
                Wieder öffnen
              </Button>
            )}
            {report.article && !assigning && (
              <Button size="small" variant="ghost" onClick={() => setAssigning(true)}>
                Anderer Artikel
              </Button>
            )}
            {can('material', 'delete') && (
              <ConfirmButton question="Meldung löschen?" onConfirm={async () => (await api.del(`/api/material/reports/${report.id}`), onChanged())}>
                Löschen
              </ConfirmButton>
            )}
          </div>
        </div>
      ) : (
        report.note && <small className="muted">Notiz: {report.note}</small>
      )}
    </div>
  );
}

/** Wer hat gemeldet, mit Kontaktmöglichkeiten */
function ReportContact({ report }: { report: DefectReport }) {
  return (
    <small className="muted">
      Gemeldet von {report.reporterName}
      {report.reporterEmail && (
        <>
          {' · '}
          <a href={`mailto:${report.reporterEmail}`}>{report.reporterEmail}</a>
        </>
      )}
      {report.reporterPhone && (
        <>
          {' · '}
          <a href={`tel:${report.reporterPhone.replace(/[^+0-9]/g, '')}`}>{report.reporterPhone}</a>
        </>
      )}
    </small>
  );
}

/** Fotos einer Meldung (Klick öffnet das Bild in voller Grösse) */
function ReportPhotos({ report }: { report: DefectReport }) {
  if (!report.files?.length) return null;
  return (
    <div className="report-photos">
      {report.files.map((f) => {
        const url = `/api/material/report-files/${f.id}`;
        // HEIC (iPhone) können die meisten Browser nicht anzeigen – dann als Datei-Link
        return f.mimeType === 'image/heic' ? (
          <a key={f.id} className="report-photo file" href={url} target="_blank" rel="noreferrer" title={f.fileName}>
            <FileText size={18} />
            <span>{f.fileName}</span>
          </a>
        ) : (
          <a key={f.id} className="report-photo" href={url} target="_blank" rel="noreferrer" title={f.fileName}>
            <img src={url} alt={f.fileName} loading="lazy" />
          </a>
        );
      })}
    </div>
  );
}

/** Kurzer Hinweis mit dem öffentlichen Melde-Link */
function ReportLinkHint() {
  const [open, setOpen] = useState(false);
  const { data } = useApi<{ url: string }>(open ? '/api/material/report-link' : null);
  return (
    <>
      <Button size="small" icon={Link2} onClick={() => setOpen(true)}>
        Melde-Link
      </Button>
      {open && (
        <Modal title="Öffentlicher Melde-Link" onClose={() => setOpen(false)}>
          <div className="stack">
            <p className="muted">
              Über diesen Link kann jede Person ohne Anmeldung einen Defekt melden: betroffenes Gerät, Beschreibung, Fotos und Kontaktangaben. Meldungen über diesen
              Link ordnest du danach hier einem Artikel zu. Der Link ist geheim und wird nicht von Suchmaschinen gefunden; teile ihn z.B. im Technik-Chat oder als
              Aushang. Jeder Artikel hat zusätzlich einen eigenen Link (im Artikel unten), bei dem der Artikel schon feststeht.
            </p>
            {data ? <CopyField value={data.url} /> : <Spinner />}
          </div>
        </Modal>
      )}
    </>
  );
}

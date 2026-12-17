import { ArrowDown, ArrowUp, Boxes, Check, CheckSquare, ChevronRight, Columns3, FileText, Package, Pencil, Search } from 'lucide-react';
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Alert, Button, Card, Checkbox, Empty, Spinner } from '../../components/ui';
import { Rail, type RailItem } from '../../components/Workspace';
import { useCan } from '../../lib/auth';
import { usePref } from '../../lib/usePref';
import { BulkModal } from './BulkModal';
import { byName, categoryTree, dateOnly, groupStatus, lastPurchaseOf, StatusLabel, Thumb, totals, warrantyOf, type Article, type ArticleGroup, type ArticleStatus } from './shared';

/** Eine Zeile der Liste: einzelner Artikel oder Baugruppe mit ihren Artikeln */
interface Entry {
  id: string;
  name: string;
  category: string | null;
  subcategory: string | null;
  status: ArticleStatus;
  group: ArticleGroup | null;
  /** Artikel der Baugruppe bzw. der Artikel selbst */
  articles: Article[];
}

type ColumnKey = 'model' | 'category' | 'quantity' | 'status' | 'inventory' | 'purchased' | 'value' | 'warranty' | 'files' | 'notes';

interface Column {
  key: ColumnKey;
  label: string;
  num?: boolean;
  cell: (e: Entry) => ReactNode;
  /** Wert zum Sortieren; leere Werte stehen immer am Schluss */
  sort: (e: Entry) => string | number | null;
}

const single = (e: Entry) => (e.group ? null : e.articles[0]);
const amount = (e: Entry) => e.articles.flatMap((a) => a.purchases).reduce((sum, p) => sum + (p.price ?? 0) * p.quantity, 0);
const STATUS_ORDER: Record<ArticleStatus, number> = { defect: 0, repair: 1, ok: 2, retired: 3 };

const COLUMNS: Column[] = [
  { key: 'model', label: 'Marke / Modell', cell: (e) => [single(e)?.brand, single(e)?.model].filter(Boolean).join(' '), sort: (e) => [single(e)?.brand, single(e)?.model].filter(Boolean).join(' ') || null },
  { key: 'category', label: 'Kategorie', cell: (e) => [e.category, e.subcategory].filter(Boolean).join(' › '), sort: (e) => [e.category, e.subcategory].filter(Boolean).join(' › ') || null },
  { key: 'quantity', label: 'Anzahl', num: true, cell: (e) => single(e)?.quantity, sort: (e) => single(e)?.quantity ?? null },
  { key: 'inventory', label: 'Inventar-Nr.', cell: (e) => single(e)?.inventoryNumber, sort: (e) => single(e)?.inventoryNumber ?? null },
  { key: 'purchased', label: 'Letzter Kauf', cell: (e) => date(single(e) && lastPurchaseOf(single(e)!)), sort: (e) => single(e) && lastPurchaseOf(single(e)!) },
  { key: 'value', label: 'Kaufwert', num: true, cell: (e) => totals(e.articles), sort: (e) => amount(e) || null },
  { key: 'warranty', label: 'Garantie bis', cell: (e) => <Warranty until={single(e) && warrantyOf(single(e)!)} />, sort: (e) => single(e) && warrantyOf(single(e)!) },
  { key: 'files', label: 'Quittung', cell: (e) => <ReceiptInfo article={single(e)} />, sort: (e) => single(e)?.fileCount || null },
  { key: 'notes', label: 'Notizen', cell: (e) => <span className="note-cell">{e.group ? e.group.description : e.articles[0]?.notes}</span>, sort: (e) => (e.group ? e.group.description : e.articles[0]?.notes) ?? null },
  { key: 'status', label: 'Status', cell: (e) => <StatusLabel status={e.status} openReports={openReports(e)} />, sort: (e) => STATUS_ORDER[e.status] },
];

const openReports = (e: Entry) => e.articles.reduce((sum, a) => sum + (a.openReports ?? 0), 0);
const date = (iso: string | null) => (iso ? dateOnly(iso) : null);

/** Fehlt eine Quittung? Mit Käufen braucht jeder Kauf eine */
const receiptMissing = (a: Article) => !a.fileCount || a.purchases.some((p) => !p.fileCount);

function ReceiptInfo({ article: a }: { article: Article | null | undefined }) {
  if (!a?.fileCount) return null;
  const done = a.purchases.filter((p) => p.fileCount).length;
  return (
    <span className="receipt-info">
      <FileText size={15} aria-label="Quittung vorhanden" />
      {done < a.purchases.length && (
        <small className="muted">
          {done} von {a.purchases.length}
        </small>
      )}
    </span>
  );
}

function Warranty({ until }: { until: string | null }) {
  if (!until) return null;
  const expired = new Date(until) < new Date();
  return (
    <span className={expired ? 'muted' : undefined} title={expired ? 'Abgelaufen' : undefined}>
      {expired ? <s>{dateOnly(until)}</s> : dateOnly(until)}
    </span>
  );
}

type FilterKey = 'active' | 'problem' | 'warranty' | 'noFile' | 'retired';
const FILTERS: { key: FilterKey; label: string; test: (a: Article) => boolean }[] = [
  { key: 'active', label: 'Alle', test: (a) => a.status !== 'retired' },
  { key: 'problem', label: 'Defekt / Meldungen', test: (a) => a.status === 'defect' || a.status === 'repair' || Boolean(a.openReports) },
  { key: 'warranty', label: 'Mit Garantie', test: (a) => a.status !== 'retired' && new Date(warrantyOf(a) ?? 0) > new Date() },
  { key: 'noFile', label: 'Quittung fehlt', test: (a) => a.status !== 'retired' && receiptMissing(a) },
  { key: 'retired', label: 'Ausgemustert', test: (a) => a.status === 'retired' },
];

interface Sort {
  key: 'name' | ColumnKey;
  desc: boolean;
}

/** Je nach Platz; auf dem Handy reicht der Status */
const defaultColumns = (): ColumnKey[] => {
  if (window.innerWidth < 700) return ['status'];
  if (window.innerWidth < 1600) return ['model', 'category', 'quantity', 'status'];
  return ['model', 'category', 'quantity', 'purchased', 'value', 'warranty', 'files', 'status'];
};
/** Steht rechts ein Artikel offen, dient die Liste nur noch der Auswahl */
const COMPACT: ColumnKey[] = ['quantity', 'status'];

/** Filterwert für Artikel ohne Kategorie ('' bedeutet alle) */
const NO_CATEGORY = '\u0000';

const toEntry = (a: Article): Entry => ({ id: a.id, name: a.name, category: a.category, subcategory: a.subcategory, status: a.status, group: null, articles: [a] });

export function ArticleList({
  articles,
  groups,
  loading,
  error,
  selected: openId,
  compact,
  onOpen,
  onChanged,
}: {
  articles?: Article[];
  groups?: ArticleGroup[];
  loading: boolean;
  error?: string;
  /** Geöffneter Artikel (ID) oder Baugruppe ("group:ID") */
  selected: string | null;
  compact: boolean;
  onOpen: (id: string) => void;
  onChanged: () => void;
}) {
  const can = useCan();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [filter, setFilter] = useState<FilterKey>('active');
  const [columnKeys, setColumnKeys] = usePref<ColumnKey[]>('material.columns', defaultColumns());
  const [sections, setSections] = usePref('material.sections', true);
  const [sort, setSort] = usePref<Sort>('material.sort', { key: 'name', desc: false });
  const [closed, setClosed] = usePref<string[]>('material.closed', []);
  const [toggled, setToggled] = useState<Set<string>>(new Set());
  /** Auswahl für Sammeländerungen (null = Auswahl aus) */
  const [selected, setSelected] = useState<Set<string> | null>(null);
  const [bulk, setBulk] = useState(false);

  const entries = useMemo<Entry[]>(() => {
    const all = articles ?? [];
    return [
      ...(groups ?? []).map((g) => {
        const members = all.filter((a) => a.groupId === g.id).sort(byName);
        return { id: `group:${g.id}`, name: g.name, category: g.category, subcategory: g.subcategory, status: groupStatus(members), group: g, articles: members };
      }),
      ...all.filter((a) => !a.groupId).map(toEntry),
    ];
  }, [articles, groups]);
  const categories = useMemo(() => categoryTree(entries), [entries]);

  if (error) return <Alert>{error}</Alert>;
  if ((loading && !articles) || !groups || !articles) return <Spinner />;
  if (!entries.length)
    return (
      <Card>
        <Empty icon={Package} title="Noch kein Material erfasst">
          Mit „Neuer Artikel“ das erste Gerät erfassen oder eine Liste über „Import / Export“ einlesen.
        </Empty>
      </Card>
    );

  const q = query.trim().toLowerCase();
  const has = (...values: (string | null)[]) => values.some((v) => v?.toLowerCase().includes(q));
  const test = FILTERS.find((f) => f.key === filter)!.test;
  const found = (a: Article) => test(a) && has(a.name, a.brand, a.model, a.category, a.subcategory, a.inventoryNumber, a.notes);
  /** Suche oder Filter aktiv: Baugruppen klappen auf und zeigen nur die Treffer */
  const narrowed = Boolean(q) || filter !== 'active';

  const list: (Entry & { shown: Article[]; auto: boolean; open: boolean })[] = [];
  for (const e of entries) {
    if (category === NO_CATEGORY) {
      if (e.category) continue;
    } else if (category) {
      // Filterwert: Kategorie oder "Kategorie\u0000Unterkategorie"
      const [cat, sub] = category.split('\u0000');
      if ((e.category ?? '') !== cat || (sub !== undefined && (e.subcategory ?? '') !== sub)) continue;
    }
    if (!e.group) {
      if (found(e.articles[0]!)) list.push({ ...e, shown: e.articles, auto: false, open: false });
      continue;
    }
    const nameHit = has(e.group.name, e.group.category, e.group.subcategory);
    const hits = e.articles.filter(found);
    // Treffer im Namen der Baugruppe: ganz anzeigen, aber zugeklappt lassen
    const whole = filter === 'active' && nameHit && e.status !== 'retired';
    if (!whole && !hits.length) continue;
    const auto = narrowed && !whole;
    list.push({ ...e, shown: auto ? hits : e.articles, auto, open: auto !== toggled.has(`${auto}:${e.id}`) });
  }

  const visibleKeys = compact ? columnKeys.filter((k) => COMPACT.includes(k)) : columnKeys;
  const columns = COLUMNS.filter((c) => visibleKeys.includes(c.key));
  const sortValue = sort.key === 'name' ? (e: Entry) => e.name : COLUMNS.find((c) => c.key === sort.key)!.sort;
  const compare = (x: Entry, y: Entry) => {
    const [a, b] = [sortValue(x), sortValue(y)];
    if (a == null || b == null) return a == null && b == null ? byName(x, y) : a == null ? 1 : -1;
    const diff = typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), 'de', { numeric: true });
    return (sort.desc ? -diff : diff) || byName(x, y);
  };
  list.sort(compare);

  const showSections = sections && categories.length > 1;
  const blocks = showSections
    ? categories.map(([c]) => ({ category: c, entries: list.filter((e) => (e.category ?? '') === c) })).filter((b) => b.entries.length)
    : [{ category: null, entries: list }];
  const allClosed = blocks.every((b) => b.category != null && closed.includes(b.category));
  const shownArticles = list.flatMap((e) => e.shown);
  const value = totals(shownArticles);
  const width = columns.length + 1;

  const toggleGroup = (e: (typeof list)[number]) => {
    const key = `${e.auto}:${e.id}`;
    const next = new Set(toggled);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setToggled(next);
  };
  const select = (ids: string[]) => {
    const next = new Set(selected);
    const on = ids.some((id) => !next.has(id));
    for (const id of ids) {
      if (on) next.add(id);
      else next.delete(id);
    }
    setSelected(next);
  };
  const check = (ids: string[], label: string) => (
    <input type="checkbox" aria-label={`${label} auswählen`} checked={ids.length > 0 && ids.every((id) => selected!.has(id))} disabled={!ids.length} onClick={(ev) => ev.stopPropagation()} onChange={() => select(ids)} />
  );

  const articleRow = (a: Article, member = false) => {
    const e = toEntry(a);
    return (
      <tr key={a.id} className={`clickable ${member ? 'member-row' : ''} ${a.id === openId ? 'selected' : ''}`} onClick={() => (selected ? select([a.id]) : onOpen(a.id))}>
        <td>
          <div className="name-cell">
            {selected ? check([a.id], a.name) : <span className="chevron-space" />}
            <Thumb url={a.imageUrl} small />
            <button type="button" className="link-button cell-title">
              {a.name}
            </button>
            {!visibleKeys.includes('quantity') && a.quantity !== 1 && <span className="muted">× {a.quantity}</span>}
          </div>
        </td>
        {columns.map((c) => (
          <td key={c.key} className={c.num ? 'num' : undefined}>
            {c.key === 'category' && showSections ? a.subcategory : c.cell(e)}
          </td>
        ))}
      </tr>
    );
  };

  const active = articles.filter((a) => a.status !== 'retired');
  const inCategory = (cat: string, sub?: string) => active.filter((a) => (a.category ?? '') === cat && (sub === undefined || a.subcategory === sub)).length;
  const rail: RailItem[] = [
    { key: '', label: 'Alles', count: active.length },
    ...categories.flatMap(([c, subs]) => [
      { key: c || NO_CATEGORY, label: c || 'Ohne Kategorie', count: inCategory(c) },
      ...subs.map((sub) => ({ key: `${c}\u0000${sub}`, label: sub, count: inCategory(c, sub), nested: true })),
    ]),
  ];

  return (
    <div className={categories.length > 1 ? 'with-rail' : undefined}>
      {categories.length > 1 && <Rail label="Kategorien" items={rail} value={category} onChange={setCategory} />}
      <Card>
        <div className="list-toolbar">
          <div className="search-field">
            <Search size={16} />
            <input type="search" placeholder="Suchen" aria-label="Material suchen" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <select className={categories.length > 1 ? 'rail-alternative' : undefined} aria-label="Kategorie" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">Alle Kategorien</option>
            {categories.map(([c, subs]) => [
              <option key={c} value={c || NO_CATEGORY}>
                {c || 'Ohne Kategorie'}
              </option>,
              ...subs.map((sub) => (
                <option key={`${c}\u0000${sub}`} value={`${c}\u0000${sub}`}>
                  {c} › {sub}
                </option>
              )),
            ])}
          </select>
          {!compact && <ColumnMenu columns={columnKeys} onColumns={setColumnKeys} sections={sections} onSections={setSections} />}
          {can('material', 'edit') && (
            <Button icon={CheckSquare} aria-pressed={Boolean(selected)} aria-label={selected ? 'Auswahl beenden' : 'Auswählen'} onClick={() => setSelected(selected ? null : new Set())}>
              <span className="label-wide">{selected ? 'Auswahl beenden' : 'Auswählen'}</span>
            </Button>
          )}
        </div>
        <div className="chips">
          {FILTERS.map((f) => {
            const count = articles.filter(f.test).length;
            if (!count && f.key !== 'active' && f.key !== filter) return null;
            return (
              <button key={f.key} type="button" className={`chip ${filter === f.key ? 'active' : ''}`} aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}>
                {f.label} <span>{count}</span>
              </button>
            );
          })}
          {showSections && blocks.length > 1 && (
            <button type="button" className="link-button chips-end" onClick={() => setClosed(allClosed ? [] : categories.map(([c]) => c))}>
              {allClosed ? 'Alle aufklappen' : 'Alle zuklappen'}
            </button>
          )}
        </div>
        {selected && (
          <div className="selection-bar">
            <span>{selected.size ? `${selected.size} Artikel ausgewählt` : 'Artikel anklicken, um sie auszuwählen'}</span>
            <div className="row">
              <Button size="small" onClick={() => select(shownArticles.map((a) => a.id))}>
                Alle {shownArticles.length} an/ab
              </Button>
              <Button size="small" variant="primary" icon={Pencil} disabled={!selected.size} onClick={() => setBulk(true)}>
                Gemeinsam ändern
              </Button>
            </div>
          </div>
        )}
        <div className="table-wrap">
          <table className="material-table">
            <thead>
              <tr>
                <SortHeader label="Artikel" active={sort.key === 'name'} desc={sort.desc} onClick={() => setSort({ key: 'name', desc: sort.key === 'name' && !sort.desc })} />
                {columns.map((c) => (
                  <SortHeader
                    key={c.key}
                    label={c.key === 'category' && showSections ? 'Unterkategorie' : c.label}
                    num={c.num}
                    active={sort.key === c.key}
                    desc={sort.desc}
                    onClick={() => setSort({ key: c.key, desc: sort.key === c.key && !sort.desc })}
                  />
                ))}
              </tr>
            </thead>
            <tbody>
              {blocks.map((b) => {
                // Während der Suche sind alle Kategorien offen
                const open = b.category == null || narrowed || !closed.includes(b.category);
                return (
                  <Fragment key={b.category ?? ''}>
                    {b.category != null && (
                      <tr className="section-row">
                        <td colSpan={width}>
                          <button type="button" aria-expanded={open} disabled={narrowed} onClick={() => setClosed(open ? [...closed, b.category!] : closed.filter((c) => c !== b.category))}>
                            <ChevronRight size={15} className={`chevron ${open ? 'open' : ''}`} />
                            {b.category || 'Ohne Kategorie'}
                            <span className="muted">{b.entries.length}</span>
                          </button>
                        </td>
                      </tr>
                    )}
                    {open &&
                      b.entries.map((e) =>
                        e.group ? (
                          <Fragment key={e.id}>
                            <tr className={`clickable ${e.id === openId ? 'selected' : ''}`} onClick={() => toggleGroup(e)}>
                              <td>
                                <div className="name-cell">
                                  {selected && check(e.shown.map((a) => a.id), e.name)}
                                  {!selected && <ChevronRight size={15} className={`chevron ${e.open ? 'open' : ''}`} />}
                                  <Thumb url={e.group.imageUrl ?? e.articles.find((a) => a.imageUrl)?.imageUrl} icon={Boxes} small />
                                  <span className="name-text">
                                    <button type="button" className="link-button cell-title" aria-expanded={e.open}>
                                      {e.name}
                                    </button>
                                    <span className="muted nowrap">{e.articles.length} Artikel</span>
                                  </span>
                                  <Button
                                    size="small"
                                    variant="ghost"
                                    icon={Pencil}
                                    title="Baugruppe öffnen"
                                    aria-label={`Baugruppe ${e.name} öffnen`}
                                    onClick={(ev) => {
                                      ev.stopPropagation();
                                      onOpen(e.id);
                                    }}
                                  />
                                </div>
                              </td>
                              {columns.map((c) => (
                                <td key={c.key} className={c.num ? 'num' : undefined}>
                                  {c.key === 'category' && showSections ? e.subcategory : c.cell(e)}
                                </td>
                              ))}
                            </tr>
                            {e.open && e.shown.map((a) => articleRow(a, true))}
                            {e.open && !e.shown.length && (
                              <tr className="member-row">
                                <td colSpan={width} className="muted">
                                  Noch keine Artikel in dieser Baugruppe.
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        ) : (
                          articleRow(e.articles[0]!)
                        ),
                      )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
        {!list.length && <p className="muted list-foot">Nichts gefunden.</p>}
        {list.length > 0 && (
          <p className="muted list-foot">
            {shownArticles.length} Artikel{value ? ` · Kaufwert ${value}` : ''}
          </p>
        )}
        {bulk && selected && (
          <BulkModal
            articles={articles.filter((a) => selected.has(a.id))}
            allArticles={articles}
            groups={groups}
            onClose={() => setBulk(false)}
            onChanged={onChanged}
            onDone={() => {
              setBulk(false);
              setSelected(null);
            }}
          />
        )}
      </Card>
    </div>
  );
}

function SortHeader({ label, num, active, desc, onClick }: { label: string; num?: boolean; active: boolean; desc: boolean; onClick: () => void }) {
  const Icon = desc ? ArrowDown : ArrowUp;
  return (
    <th className={num ? 'num' : undefined} aria-sort={active ? (desc ? 'descending' : 'ascending') : undefined}>
      <button type="button" className={`sort-button ${active ? 'active' : ''}`} onClick={onClick}>
        {label}
        {active && <Icon size={12} />}
      </button>
    </th>
  );
}

/** Spalten wählen (in diesem Browser gespeichert) */
function ColumnMenu({ columns, onColumns, sections, onSections }: { columns: ColumnKey[]; onColumns: (c: ColumnKey[]) => void; sections: boolean; onSections: (v: boolean) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return (
    <div className="menu-anchor" ref={ref}>
      <Button icon={Columns3} aria-label="Spalten" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="label-wide">Spalten</span>
      </Button>
      {open && (
        <div className="menu">
          {COLUMNS.map((c) => (
            <Checkbox key={c.key} label={c.label} checked={columns.includes(c.key)} onChange={(on) => onColumns(on ? [...columns, c.key] : columns.filter((k) => k !== c.key))} />
          ))}
          <hr />
          <Checkbox label="Nach Kategorie gliedern" checked={sections} onChange={onSections} />
          <Button
            size="small"
            variant="ghost"
            icon={Check}
            onClick={() => {
              onColumns(defaultColumns());
              onSections(true);
            }}
          >
            Standard wiederherstellen
          </Button>
        </div>
      )}
    </div>
  );
}

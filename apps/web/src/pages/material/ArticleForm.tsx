import { FileText, Plus, Wand2, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { Alert, Button, Field } from '../../components/ui';
import { Panel } from '../../components/Workspace';
import { confirmLeave } from '../../lib/unsaved';
import { api, useAction } from '../../lib/api';
import { useCan } from '../../lib/auth';
import { linkReceipt, ReceiptButtons, uploadReceipt } from './ArticleFiles';
import { ImagePicker } from './ImagePicker';
import { ARTICLE_STATUS, byName, CategoryFields, Disclosure, fmtMoney, type Article, type ArticleDetail, type ArticleFile, type ArticleGroup, type ArticleStatus, type ProductMeta, type Purchase } from './shared';

const EMPTY = {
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
  status: 'ok' as ArticleStatus,
  notes: '',
  groupId: '',
};
type FormState = typeof EMPTY;

const toForm = (a: Article): FormState => ({
  name: a.name,
  brand: a.brand ?? '',
  model: a.model ?? '',
  category: a.category ?? '',
  subcategory: a.subcategory ?? '',
  description: a.description ?? '',
  imageUrl: a.imageUrl ?? '',
  productUrl: a.productUrl ?? '',
  inventoryNumber: a.inventoryNumber ?? '',
  quantity: String(a.quantity),
  status: a.status,
  notes: a.notes ?? '',
  groupId: a.groupId ?? '',
});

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
  /** Neue Quittungen; hochgeladen bzw. verknüpft nach dem Speichern */
  uploads: File[];
  links: ArticleFile[];
}

let rowKey = 0;
const emptyPurchase = (quantity = '1'): PurchaseRow => ({ key: `n${++rowKey}`, id: null, date: '', quantity, price: '', currency: 'CHF', warrantyUntil: '', note: '', uploads: [], links: [] });
const toPurchaseRow = (p: Purchase): PurchaseRow => ({
  key: p.id,
  id: p.id,
  date: p.date?.slice(0, 10) ?? '',
  quantity: String(p.quantity),
  price: p.price?.toString() ?? '',
  currency: p.currency,
  warrantyUntil: p.warrantyUntil?.slice(0, 10) ?? '',
  note: p.note ?? '',
  uploads: [],
  links: [],
});
/** Leere Zeile (nur Anzahl) zählt nicht als Kauf */
const isEmptyPurchase = (p: PurchaseRow) => !p.date && !p.price && !p.warrantyUntil && !p.note.trim() && !p.uploads.length && !p.links.length;
const toCount = (v: string) => Math.max(0, Math.round(Number(v))) || 0;
const countOf = (list: PurchaseRow[]) => list.reduce((sum, p) => sum + toCount(p.quantity), 0);
/** Stand des Formulars, um ungespeicherte Änderungen zu erkennen */
const snapshotOf = (form: FormState, purchases: PurchaseRow[]) => JSON.stringify([form, purchases.map((p) => ({ ...p, key: '', uploads: p.uploads.length, links: p.links.map((f) => f.id) }))]);

/** Artikel erfassen oder bearbeiten: das Nötigste offen, der Rest in aufklappbaren Abschnitten */
export function ArticleForm({
  article,
  addPurchase,
  initialGroupId,
  articles,
  groups,
  onOpen,
  onClose,
  onChanged,
  onSaved,
}: {
  article: ArticleDetail | null;
  /** Mit einer neuen leeren Kaufzeile öffnen */
  addPurchase?: boolean;
  initialGroupId: string | null;
  articles: Article[];
  groups: ArticleGroup[];
  onOpen: (id: string) => void;
  onClose: () => void;
  onChanged: () => void;
  onSaved: (id: string) => void;
}) {
  const can = useCan();
  const initialGroup = groups.find((g) => g.id === initialGroupId);
  const [form, setForm] = useState<FormState>(() =>
    article
      ? toForm(article)
      : // Neuer Artikel in einer Baugruppe: Kategorie der Baugruppe übernehmen
        { ...EMPTY, groupId: initialGroup?.id ?? '', category: initialGroup?.category ?? '', subcategory: initialGroup?.subcategory ?? '' },
  );
  const [purchases, setPurchases] = useState<PurchaseRow[]>(() => {
    if (!article) return [emptyPurchase()];
    const rows = article.purchases.map(toPurchaseRow);
    return addPurchase ? [...rows, emptyPurchase(rows.length ? '1' : String(article.quantity))] : rows;
  });
  /** Neu gewähltes eigenes Bild, hochgeladen nach dem Speichern */
  const [image, setImage] = useState<Blob | null>(null);
  const [imageBusy, setImageBusy] = useState(false);
  const [link, setLink] = useState('');
  const [info, setInfo] = useState<string | null>(null);
  const save = useAction();
  const meta = useAction();
  const nameInput = useRef<HTMLInputElement>(null);

  const snapshot = snapshotOf(form, purchases);
  const [saved, setSaved] = useState(snapshot);
  const dirty = snapshot !== saved || Boolean(image);
  const close = () => {
    if (!dirty || window.confirm('Änderungen verwerfen?')) onClose();
  };

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));
  const setPurchase = (key: string, patch: Partial<PurchaseRow>) => setPurchases((list) => list.map((p) => (p.key === key ? { ...p, ...patch } : p)));
  const realPurchases = purchases.filter((p) => !isEmptyPurchase(p));
  /** Gibt es Kaufzeilen, steht die Anzahl dort */
  const quantity = realPurchases.length ? countOf(realPurchases) : purchases.length ? countOf(purchases) : toCount(form.quantity);
  const group = groups.find((g) => g.id === form.groupId);
  const name = form.name.trim().toLowerCase();
  const duplicate = !article && name ? articles.find((a) => a.name.trim().toLowerCase() === name) : undefined;

  /** Angaben aus dem Link übernehmen; bereits ausgefüllte Felder bleiben */
  const readLink = async () => {
    setInfo(null);
    const url = link.trim() || form.productUrl.trim();
    if (!url) return;
    const res = await meta.run(() => api.post<ProductMeta>('/api/material/metadata', { url }));
    if (!res) return;
    const found: string[] = [];
    const next: FormState = { ...form, productUrl: res.url };
    const fill = (key: 'name' | 'brand' | 'model' | 'category' | 'description' | 'imageUrl', label: string) => {
      const value = res[key];
      if (!value) return;
      found.push(label);
      if (!form[key]) next[key] = value;
    };
    fill('name', 'Name');
    fill('brand', 'Marke');
    fill('model', 'Modell');
    fill('category', 'Kategorie');
    fill('description', 'Beschreibung');
    fill('imageUrl', 'Bild');
    // Preis aus dem Shop nur als Vorschlag für einen leeren Stückpreis (erster Kauf)
    const first = purchases[0];
    if (res.price != null && first) {
      found.push('Preis');
      if (!first.price) setPurchase(first.key, { price: String(res.price), ...(res.currency ? { currency: res.currency } : {}) });
    }
    setForm(next);
    setLink('');
    setInfo(found.length ? `Übernommen: ${found.join(', ')}. Bereits ausgefüllte Felder wurden nicht überschrieben.` : 'Auf dieser Seite wurden keine Produktangaben gefunden.');
  };

  const submit = async (another = false) => {
    const body = {
      ...form,
      // Das neue Bild ersetzt das bisherige erst nach dem Hochladen
      imageUrl: image ? (article?.imageUrl ?? '') : form.imageUrl,
      quantity,
      purchases: realPurchases.map((p) => ({
        id: p.id,
        date: p.date || null,
        quantity: toCount(p.quantity),
        price: p.price === '' ? null : Number(p.price),
        currency: p.currency.trim() || 'CHF',
        warrantyUntil: p.warrantyUntil || null,
        note: p.note.trim() || null,
      })),
      groupId: form.groupId || null,
      subcategory: form.category.trim() ? form.subcategory : null,
    };
    const failed: string[] = [];
    const res = await save.run(async () => {
      // purchaseIds: die gespeicherten Käufe in der Reihenfolge der Zeilen
      type Saved = Article & { purchaseIds: string[] };
      const result = article ? await api.patch<Saved>(`/api/material/articles/${article.id}`, body) : await api.post<Saved>('/api/material/articles', body);
      // Der Artikel ist schon gespeichert: ein Fehler ab hier darf ihn nicht ein zweites Mal anlegen
      const note = (name: string) => (e: Error) => void failed.push(`${name}: ${e.message}`);
      if (image) await api.upload(`/api/material/articles/${result.id}/image`, image).catch(note('Bild'));
      for (const [i, p] of realPurchases.entries()) {
        const purchaseId = result.purchaseIds[i];
        for (const file of p.uploads) await uploadReceipt(result.id, file, purchaseId).catch(note(file.name));
        for (const f of p.links) await linkReceipt(result.id, f.id, purchaseId).catch(note(f.fileName));
      }
      return result;
    });
    if (!res) return;
    if (failed.length) window.alert(`Der Artikel ist gespeichert, aber diese Dateien konnten nicht hinzugefügt werden:\n${failed.join('\n')}`);
    onChanged();
    if (!another) return onSaved(res.id);
    // Nächster Artikel: Kategorie und Baugruppe bleiben stehen
    const next = { ...EMPTY, category: form.category, subcategory: form.subcategory, groupId: form.groupId };
    const rows = [emptyPurchase()];
    setForm(next);
    setPurchases(rows);
    setImage(null);
    setSaved(snapshotOf(next, rows));
    setInfo(`„${res.name}“ ist erfasst. Kategorie und Baugruppe sind für den nächsten Artikel übernommen.`);
    nameInput.current?.focus();
  };

  return (
    <Panel
      title={article ? `${article.name} bearbeiten` : 'Neuer Artikel'}
      dirty={dirty}
      onClose={onClose}
      wide
      footer={
        <>
          <Button onClick={close}>Abbrechen</Button>
          {!article && (
            <Button busy={save.busy} disabled={save.busy || imageBusy || !name} onClick={() => void submit(true)}>
              Erstellen und weiteren erfassen
            </Button>
          )}
          <Button variant="primary" busy={save.busy} disabled={save.busy || imageBusy || !name} onClick={() => void submit()}>
            {article ? 'Speichern' : 'Erstellen'}
          </Button>
        </>
      }
    >
      <Alert>{save.error}</Alert>
      {!article && (
        <div className="card-subtle">
          <Field label="Mit Link ausfüllen" hint="Shop- oder Herstellerseite: Name, Bild, Marke und Preis werden übernommen.">
            <div className="row" style={{ flexWrap: 'nowrap' }}>
              <input type="text" placeholder="https://…" value={link} onChange={(e) => setLink(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void readLink()} />
              <Button icon={Wand2} busy={meta.busy} onClick={readLink} disabled={meta.busy || !link.trim()}>
                Ausfüllen
              </Button>
            </div>
          </Field>
        </div>
      )}
      <Alert>{meta.error}</Alert>
      {info && <Alert kind="info">{info}</Alert>}

      <div className="article-head">
        <ImagePicker
          url={form.imageUrl}
          file={image}
          busy={imageBusy}
          onBusy={setImageBusy}
          editable={can('material', 'edit')}
          onFile={setImage}
          onRemove={() => {
            setImage(null);
            set('imageUrl', '');
          }}
        />
        <div className="grid grid-2" style={{ flex: 1, width: '100%' }}>
          <div style={{ gridColumn: '1 / -1' }}>
            <Field label="Name *">
              <input ref={nameInput} type="text" value={form.name} onChange={(e) => set('name', e.target.value)} />
            </Field>
          </div>
          {duplicate && (
            <div style={{ gridColumn: '1 / -1' }}>
              <Alert kind="warning">
                „{duplicate.name}“ gibt es schon. Wurde das Gerät nochmals gekauft,{' '}
                <button type="button" className="link-button accent-text" onClick={() => confirmLeave() && onOpen(duplicate.id)}>
                  den vorhandenen Artikel öffnen
                </button>{' '}
                und dort einen Kauf hinzufügen.
              </Alert>
            </div>
          )}
          <CategoryFields
            category={form.category}
            subcategory={form.subcategory}
            onChange={(category, subcategory) => setForm((f) => ({ ...f, category, subcategory }))}
            articles={articles}
            groups={groups}
            disabled={false}
          />
          <Field label="Marke">
            <input type="text" value={form.brand} onChange={(e) => set('brand', e.target.value)} />
          </Field>
          <Field label="Modell / Artikelnummer">
            <input type="text" value={form.model} onChange={(e) => set('model', e.target.value)} />
          </Field>
        </div>
      </div>

      <div className="section">
        <div className="row between">
          <h3>{purchases.length > 1 ? 'Käufe' : 'Kauf'}</h3>
          <Button size="small" icon={Plus} onClick={() => setPurchases((list) => [...list, emptyPurchase(list.length ? '1' : form.quantity)])}>
            {purchases.length ? 'Weiterer Kauf' : 'Kauf hinzufügen'}
          </Button>
        </div>
        {purchases.map((p) => (
          <PurchaseFields
            key={p.key}
            purchase={p}
            articleId={article?.id ?? null}
            files={p.id ? (article?.files.filter((f) => f.purchaseIds.includes(p.id!)) ?? []) : []}
            attachable={can('material', 'edit')}
            onChange={(patch) => setPurchase(p.key, patch)}
            onRemove={() => setPurchases((list) => list.filter((x) => x.key !== p.key))}
          />
        ))}
        {purchases.length === 0 && (
          <Field label="Anzahl">
            <input type="number" min={0} style={{ maxWidth: 120 }} value={form.quantity} onChange={(e) => set('quantity', e.target.value)} />
          </Field>
        )}
        <PurchaseSum purchases={realPurchases} />
      </div>

      <div>
        <Disclosure title="Status und Zuordnung" summary={[ARTICLE_STATUS[form.status].label, group && `Baugruppe ${group.name}`, form.inventoryNumber && `Nr. ${form.inventoryNumber}`].filter(Boolean).join(' · ')}>
          <div className="grid grid-3">
            <Field label="Status">
              <select value={form.status} onChange={(e) => set('status', e.target.value as ArticleStatus)}>
                {Object.entries(ARTICLE_STATUS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Baugruppe">
              <select value={form.groupId} onChange={(e) => set('groupId', e.target.value)}>
                <option value="">Keine</option>
                {[...groups].sort(byName).map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Inventar-Nr.">
              <input type="text" value={form.inventoryNumber} onChange={(e) => set('inventoryNumber', e.target.value)} />
            </Field>
          </div>
        </Disclosure>
        <Disclosure title="Beschreibung und Notizen" summary={form.notes || form.description || 'leer'}>
          <Field label="Beschreibung">
            <textarea className="prose" rows={4} value={form.description} onChange={(e) => set('description', e.target.value)} />
          </Field>
          <Field label="Notizen (intern)">
            <textarea className="prose" rows={2} value={form.notes} onChange={(e) => set('notes', e.target.value)} />
          </Field>
        </Disclosure>
        <Disclosure title="Link und Bild" summary={form.productUrl || 'leer'}>
          <Field label="Link zum Artikel">
            <div className="row" style={{ flexWrap: 'nowrap' }}>
              <input type="text" value={form.productUrl} onChange={(e) => set('productUrl', e.target.value)} />
              <Button icon={Wand2} busy={meta.busy} disabled={meta.busy || !form.productUrl.trim()} title="Leere Felder mit Angaben von dieser Seite füllen" onClick={readLink}>
                Ausfüllen
              </Button>
            </div>
          </Field>
          <Field label="Bild von einem Link" hint="Nur nötig, wenn du kein eigenes Bild hochlädst.">
            <input
              type="text"
              placeholder="https://…"
              value={/^\/api\//.test(form.imageUrl) ? '' : form.imageUrl}
              onChange={(e) => {
                setImage(null);
                set('imageUrl', e.target.value);
              }}
            />
          </Field>
        </Disclosure>
      </div>
    </Panel>
  );
}

function PurchaseFields({
  purchase: p,
  articleId,
  files,
  attachable,
  onChange,
  onRemove,
}: {
  purchase: PurchaseRow;
  articleId: string | null;
  /** Schon gespeicherte Quittungen des Kaufs */
  files: ArticleFile[];
  attachable: boolean;
  onChange: (patch: Partial<PurchaseRow>) => void;
  onRemove: () => void;
}) {
  const rest = p.date.slice(4);
  /** Übliche Garantie von 2 Jahren (29. Februar gibt es zwei Jahre später nicht) */
  const twoYears = p.date ? `${Number(p.date.slice(0, 4)) + 2}${rest === '-02-29' ? '-02-28' : rest}` : '';
  return (
    <div className="purchase-block">
      <div className="purchase-row">
        <Field label="Kaufdatum">
          <input type="date" aria-label="Kaufdatum" value={p.date} onChange={(e) => onChange({ date: e.target.value })} />
        </Field>
        <Field label="Anzahl">
          <input type="number" min={0} aria-label="Anzahl" value={p.quantity} onChange={(e) => onChange({ quantity: e.target.value })} />
        </Field>
        <Field label="Stückpreis">
          <div className="price-input">
            <input type="text" aria-label="Währung" value={p.currency} maxLength={8} onChange={(e) => onChange({ currency: e.target.value.toUpperCase() })} />
            <input type="number" min={0} step="0.05" aria-label="Stückpreis" value={p.price} onChange={(e) => onChange({ price: e.target.value })} />
          </div>
        </Field>
        <Field label="Garantie bis">
          <input type="date" aria-label="Garantie bis" value={p.warrantyUntil} onChange={(e) => onChange({ warrantyUntil: e.target.value })} />
          {!p.warrantyUntil && twoYears > new Date().toISOString().slice(0, 10) && (
            <button type="button" className="link-button accent-text small-text" onClick={() => onChange({ warrantyUntil: twoYears })}>
              2 Jahre ab Kauf
            </button>
          )}
        </Field>
        <Field label="Händler, Rechnung">
          <input type="text" aria-label="Händler, Rechnung" value={p.note} maxLength={500} onChange={(e) => onChange({ note: e.target.value })} />
        </Field>
        <Button variant="ghost" icon={X} title="Kauf entfernen" aria-label="Kauf entfernen" onClick={onRemove} />
      </div>
      <div className="row">
        {files.map((f) => (
          <a key={f.id} className="file-chip saved" href={`/api/material/files/${f.id}`} target="_blank" rel="noreferrer">
            <FileText size={14} /> <span>{f.fileName}</span>
          </a>
        ))}
        {p.uploads.map((f, i) => (
          <FileChip key={`u${i}${f.name}`} name={f.name} onRemove={() => onChange({ uploads: p.uploads.filter((_, n) => n !== i) })} />
        ))}
        {p.links.map((f) => (
          <FileChip key={f.id} name={f.fileName} onRemove={() => onChange({ links: p.links.filter((x) => x.id !== f.id) })} />
        ))}
        {attachable && (
          <ReceiptButtons
            exclude={[...files, ...p.links].map((f) => f.id)}
            articleId={articleId}
            onFiles={(list) => onChange({ uploads: [...p.uploads, ...list] })}
            onPick={(f) => onChange({ links: [...p.links, f] })}
          />
        )}
      </div>
    </div>
  );
}

function FileChip({ name, onRemove }: { name: string; onRemove: () => void }) {
  return (
    <span className="file-chip">
      <FileText size={14} /> <span>{name}</span>
      <Button size="small" variant="ghost" icon={X} aria-label={`${name} entfernen`} onClick={onRemove} />
    </span>
  );
}

/** Summe, sobald es mehr als ein Stück ist */
function PurchaseSum({ purchases }: { purchases: PurchaseRow[] }) {
  const count = countOf(purchases);
  if (count < 2) return null;
  const sum = new Map<string, number>();
  for (const p of purchases) if (p.price !== '') sum.set(p.currency || 'CHF', (sum.get(p.currency || 'CHF') ?? 0) + Number(p.price) * toCount(p.quantity));
  return (
    <small className="muted">
      Zusammen {count} Stück{sum.size ? `, ${[...sum].map(([c, v]) => fmtMoney(v, c)).join(' + ')}` : ''}
    </small>
  );
}

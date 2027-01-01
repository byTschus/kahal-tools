import { locale, tr } from '../../lib/i18n';
import { FileText, Plus, Wand2, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { Alert, Button, Field } from '../../components/ui';
import { Panel } from '../../components/Workspace';
import { api, useAction } from '../../lib/api';
import { useCan } from '../../lib/auth';
import { linkReceipt, ReceiptButtons, uploadReceipt } from './ArticleFiles';
import { ImagePicker } from './ImagePicker';
import { fold, matchValues, SuggestInput, type Suggestion } from '../../components/SuggestInput';
import { ARTICLE_STATUS, byName, CategoryFields, Disclosure, fmtMoney, imageSrc, Thumb, type Article, type ArticleDetail, type ArticleFile, type ArticleGroup, type ArticleStatus, type ProductMeta, type Purchase } from './shared';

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
  rentalPrice: '',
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
  rentalPrice: a.rentalPrice?.toString() ?? '',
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
  /** Neue Quittungen; hochgeladen bzw. verknüpft nach dem Speichern */
  uploads: File[];
  links: ArticleFile[];
}

let rowKey = 0;
const emptyPurchase = (quantity = '1'): PurchaseRow => ({ key: `n${++rowKey}`, id: null, date: '', quantity, price: '', currency: 'CHF', uploads: [], links: [] });
const toPurchaseRow = (p: Purchase): PurchaseRow => ({
  key: p.id,
  id: p.id,
  date: p.date?.slice(0, 10) ?? '',
  quantity: String(p.quantity),
  price: p.price?.toString() ?? '',
  currency: p.currency,
  uploads: [],
  links: [],
});
/** Leere Zeile (nur Anzahl) zählt nicht als Kauf */
const isEmptyPurchase = (p: PurchaseRow) => !p.date && !p.price && !p.uploads.length && !p.links.length;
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
  onOpenPurchase,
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
  /** Bestehenden Artikel öffnen und dort einen Kauf erfassen */
  onOpenPurchase: (id: string) => void;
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
  const [info, setInfo] = useState<string | null>(null);
  const save = useAction();
  const meta = useAction();
  const nameInput = useRef<HTMLInputElement>(null);

  const snapshot = snapshotOf(form, purchases);
  const [saved, setSaved] = useState(snapshot);
  const dirty = snapshot !== saved || Boolean(image);
  const close = () => {
    if (!dirty || window.confirm(tr('Änderungen verwerfen?'))) onClose();
  };

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));
  const setPurchase = (key: string, patch: Partial<PurchaseRow>) => setPurchases((list) => list.map((p) => (p.key === key ? { ...p, ...patch } : p)));
  const realPurchases = purchases.filter((p) => !isEmptyPurchase(p));
  /** Gibt es Kaufzeilen, steht die Anzahl dort */
  const quantity = realPurchases.length ? countOf(realPurchases) : purchases.length ? countOf(purchases) : toCount(form.quantity);
  const group = groups.find((g) => g.id === form.groupId);
  const name = form.name.trim().toLowerCase();
  const duplicate = !article && name ? articles.find((a) => a.name.trim().toLowerCase() === name) : undefined;

  // ----- Vorschläge aus bestehendem Material (nur bei neuen Artikeln) -----

  /** Artikel, deren Name, Marke oder Modell alle eingetippten Wörter enthält */
  const similar = (() => {
    const words = fold(form.name).split(/\s+/).filter(Boolean);
    if (article || !words.length) return [];
    return articles
      .filter((a) => {
        const text = fold(`${a.name} ${a.brand ?? ''} ${a.model ?? ''}`);
        return words.every((w) => text.includes(w));
      })
      .sort((a, b) => Number(fold(b.name).startsWith(words[0]!)) - Number(fold(a.name).startsWith(words[0]!)) || a.name.localeCompare(b.name, locale()))
      .slice(0, 6);
  })();

  /** Angaben eines bestehenden Artikels übernehmen (ohne Käufe, Inventarnummer und Notizen) */
  const useTemplate = async (a: Article) => {
    setForm((f) => ({
      ...f,
      name: a.name,
      brand: a.brand ?? '',
      model: a.model ?? '',
      category: a.category ?? '',
      subcategory: a.subcategory ?? '',
      productUrl: a.productUrl ?? '',
      description: a.description ?? f.description,
      imageUrl: /^https?:\/\//.test(a.imageUrl ?? '') ? a.imageUrl! : '',
    }));
    setInfo(tr('Angaben von „{name}“ übernommen. Passe den Namen an, falls es ein anderes Gerät ist.', { name: a.name }));
    // Nach dem Neuzeichnen markieren: so lässt sich der Name direkt überschreiben
    requestAnimationFrame(() => {
      nameInput.current?.focus();
      nameInput.current?.select();
    });
    // Eigenes Bild kopieren statt verweisen: der neue Artikel bekommt eine eigene Datei
    if (a.imageUrl && !/^https?:\/\//.test(a.imageUrl)) {
      const blob = await fetch(imageSrc(a.imageUrl)!).then((r) => (r.ok ? r.blob() : null)).catch(() => null);
      if (blob) setImage(blob);
    }
  };

  const nameSuggestions: Suggestion[] = similar.map((a) => ({
    key: a.id,
    lead: <Thumb url={a.imageUrl} small />,
    label: a.name,
    sub: [a.brand, a.model, a.category].filter(Boolean).join(' · ') || undefined,
    extra: (
      <Button size="small" icon={Plus} title={tr('Bei „{name}“ einen weiteren Kauf erfassen', { name: a.name })} onClick={() => onOpenPurchase(a.id)}>
        {tr('Kauf')}
      </Button>
    ),
  }));
  const brands = matchValues(
    articles.map((a) => a.brand ?? ''),
    form.brand,
  );
  /** Modelle der gewählten Marke (sonst alle) */
  const models = articles.filter((a) => a.model && (!form.brand.trim() || fold(a.brand ?? '') === fold(form.brand)));
  const modelSuggestions: Suggestion[] = matchValues(
    models.map((a) => a.model!),
    form.model,
  ).map((m) => {
    const a = models.find((x) => x.model!.trim() === m)!;
    return { key: m, label: m, sub: [a.brand, a.name].filter(Boolean).join(' · ') };
  });
  /** Gewähltes Modell: leere Felder vom bestehenden Artikel ergänzen */
  const pickModel = (model: string) => {
    const a = models.find((x) => x.model!.trim() === model);
    setForm((f) => ({
      ...f,
      model,
      brand: f.brand || a?.brand || '',
      category: f.category || a?.category || '',
      subcategory: f.category ? f.subcategory : a?.subcategory || '',
    }));
  };

  /** Angaben aus dem Link übernehmen; bereits ausgefüllte Felder bleiben */
  const readLink = async () => {
    setInfo(null);
    const url = form.productUrl.trim();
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
    fill('name', tr('Name'));
    fill('brand', tr('Marke'));
    fill('model', tr('Modell'));
    fill('category', tr('Kategorie'));
    fill('description', tr('Beschreibung'));
    fill('imageUrl', tr('Bild'));
    // Preis aus dem Shop nur als Vorschlag für einen leeren Stückpreis (erster Kauf)
    const first = purchases[0];
    if (res.price != null && first) {
      found.push(tr('Preis'));
      if (!first.price) setPurchase(first.key, { price: String(res.price), ...(res.currency ? { currency: res.currency } : {}) });
    }
    setForm(next);
    setInfo(found.length ? tr('Übernommen: {value}. Bereits ausgefüllte Felder wurden nicht überschrieben.', { value: found.join(', ') }) : tr('Auf dieser Seite wurden keine Produktangaben gefunden.'));
  };

  const submit = async (another = false) => {
    const body = {
      ...form,
      rentalPrice: form.rentalPrice === '' ? null : Number(form.rentalPrice),
      // Das neue Bild ersetzt das bisherige erst nach dem Hochladen
      imageUrl: image ? (article?.imageUrl ?? '') : form.imageUrl,
      quantity,
      purchases: realPurchases.map((p) => ({
        id: p.id,
        date: p.date || null,
        quantity: toCount(p.quantity),
        price: p.price === '' ? null : Number(p.price),
        currency: p.currency.trim() || 'CHF',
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
      if (image) await api.upload(`/api/material/articles/${result.id}/image`, image).catch(note(tr('Bild')));
      for (const [i, p] of realPurchases.entries()) {
        const purchaseId = result.purchaseIds[i];
        for (const file of p.uploads) await uploadReceipt(result.id, file, purchaseId).catch(note(file.name));
        for (const f of p.links) await linkReceipt(result.id, f.id, purchaseId).catch(note(f.fileName));
      }
      return result;
    });
    if (!res) return;
    if (failed.length) window.alert(tr(`Der Artikel ist gespeichert, aber diese Dateien konnten nicht hinzugefügt werden:
{value}`, { value: failed.join('\n') }));
    onChanged();
    if (!another) return onSaved(res.id);
    // Nächster Artikel: Kategorie und Baugruppe bleiben stehen
    const next = { ...EMPTY, category: form.category, subcategory: form.subcategory, groupId: form.groupId };
    const rows = [emptyPurchase()];
    setForm(next);
    setPurchases(rows);
    setImage(null);
    setSaved(snapshotOf(next, rows));
    setInfo(tr('„{name}“ ist erfasst. Kategorie und Baugruppe sind für den nächsten Artikel übernommen.', { name: res.name }));
    nameInput.current?.focus();
  };

  return (
    <Panel
      title={article ? tr('{name} bearbeiten', { name: article.name }) : tr('Neuer Artikel')}
      dirty={dirty}
      onClose={onClose}
      wide
      footer={
        <>
          <Button onClick={close}>{tr('Abbrechen')}</Button>
          {!article && (
            <Button busy={save.busy} disabled={save.busy || imageBusy || !name} onClick={() => void submit(true)}>
              {tr('Erstellen und weiteren erfassen')}
            </Button>
          )}
          <Button variant="primary" busy={save.busy} disabled={save.busy || imageBusy || !name} onClick={() => void submit()}>
            {article ? tr('Speichern') : tr('Erstellen')}
          </Button>
        </>
      }
    >
      <Alert>{save.error}</Alert>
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
            <Field label={tr('Name *')}>
              {article ? (
                <input ref={nameInput} type="text" value={form.name} onChange={(e) => set('name', e.target.value)} />
              ) : (
                <SuggestInput
                  ref={nameInput}
                  value={form.name}
                  onChange={(v) => set('name', v)}
                  suggestions={nameSuggestions}
                  onPick={(id) => {
                    const a = articles.find((x) => x.id === id);
                    if (a) void useTemplate(a);
                  }}
                  placeholder={tr('z.B. SM58 – Vorschläge aus dem bestehenden Material erscheinen beim Tippen')}
                  aria-label={tr('Name')}
                />
              )}
            </Field>
          </div>
          {duplicate && (
            <div style={{ gridColumn: '1 / -1' }}>
              <Alert kind="warning">
                <span>
                  {tr('„{name}“ gibt es schon. Gleiches Gerät nochmals gekauft?', { name: duplicate.name })}{' '}
                  <button type="button" className="link-button accent-text" onClick={() => onOpenPurchase(duplicate.id)}>
                    {tr('Dort einen Kauf erfassen')}
                  </button>
                </span>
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
          <Field label={tr('Marke')}>
            <SuggestInput value={form.brand} onChange={(v) => set('brand', v)} suggestions={brands.map((b) => ({ key: b, label: b }))} onPick={(b) => set('brand', b)} openOnFocus aria-label={tr('Marke')} />
          </Field>
          <Field label={tr('Modell / Artikelnummer')}>
            <SuggestInput value={form.model} onChange={(v) => set('model', v)} suggestions={modelSuggestions} onPick={pickModel} aria-label={tr('Modell / Artikelnummer')} />
          </Field>
        </div>
      </div>

      <div className="section">
        <div className="row between">
          <h3>{purchases.length > 1 ? tr('Käufe') : tr('Kauf')}</h3>
          <Button size="small" icon={Plus} onClick={() => setPurchases((list) => [...list, emptyPurchase(list.length ? '1' : form.quantity)])}>
            {purchases.length ? tr('Weiterer Kauf') : tr('Kauf hinzufügen')}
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
          <Field label={tr('Anzahl')}>
            <input type="number" min={0} style={{ maxWidth: 120 }} value={form.quantity} onChange={(e) => set('quantity', e.target.value)} />
          </Field>
        )}
        <PurchaseSum purchases={realPurchases} />
      </div>

      <div>
        <Disclosure title={tr('Status und Zuordnung')} summary={[ARTICLE_STATUS[form.status].label, group && tr('Baugruppe {name}', { name: group.name }), form.inventoryNumber && tr('Nr. {inventoryNumber}', { inventoryNumber: form.inventoryNumber })].filter(Boolean).join(' · ')}>
          <div className="grid grid-3">
            <Field label={tr('Status')}>
              <select value={form.status} onChange={(e) => set('status', e.target.value as ArticleStatus)}>
                {Object.entries(ARTICLE_STATUS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={tr('Baugruppe')}>
              <select value={form.groupId} onChange={(e) => set('groupId', e.target.value)}>
                <option value="">{tr('Keine')}</option>
                {[...groups].sort(byName).map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={tr('Inventar-Nr.')}>
              <input type="text" value={form.inventoryNumber} onChange={(e) => set('inventoryNumber', e.target.value)} />
            </Field>
          </div>
        </Disclosure>
        <Disclosure title={tr('Beschreibung und Notizen')} summary={form.notes || form.description || tr('leer')}>
          <Field label={tr('Beschreibung')}>
            <textarea className="prose" rows={4} value={form.description} onChange={(e) => set('description', e.target.value)} />
          </Field>
          <Field label={tr('Notizen (intern)')}>
            <textarea className="prose" rows={2} value={form.notes} onChange={(e) => set('notes', e.target.value)} />
          </Field>
        </Disclosure>
        <Disclosure title={tr('Vermietung')} summary={form.rentalPrice ? tr('Mietpreis CHF {rentalPrice}', { rentalPrice: form.rentalPrice }) : tr('Mietpreis nach Prozentsatz')}>
          <Field label={tr('Eigener Mietpreis pro Stück (CHF)')} hint={tr('Leer lassen, damit der Prozentsatz des Neupreises aus den Einstellungen gilt. 0 = gratis.')}>
            <input type="number" min={0} step="0.05" style={{ maxWidth: 160 }} value={form.rentalPrice} onChange={(e) => set('rentalPrice', e.target.value)} />
          </Field>
        </Disclosure>
        <Disclosure title={tr('Link und Bild')} summary={form.productUrl || tr('leer')}>
          <Field label={tr('Link zum Artikel')}>
            <div className="row" style={{ flexWrap: 'nowrap' }}>
              <input type="text" value={form.productUrl} onChange={(e) => set('productUrl', e.target.value)} />
              {article && (
                <Button icon={Wand2} busy={meta.busy} disabled={meta.busy || !form.productUrl.trim()} title={tr('Leere Felder mit Angaben von dieser Seite füllen')} onClick={readLink}>
                  {tr('Ausfüllen')}
                </Button>
              )}
            </div>
          </Field>
          <Field label={tr('Bild von einem Link')} hint={tr('Nur nötig, wenn du kein eigenes Bild hochlädst.')}>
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
  return (
    <div className="purchase-block">
      <div className="purchase-row">
        <Field label={tr('Kaufdatum')}>
          <input type="date" aria-label={tr('Kaufdatum')} value={p.date} onChange={(e) => onChange({ date: e.target.value })} />
        </Field>
        <Field label={tr('Anzahl')}>
          <input type="number" min={0} aria-label={tr('Anzahl')} value={p.quantity} onChange={(e) => onChange({ quantity: e.target.value })} />
        </Field>
        <Field label={tr('Stückpreis')}>
          <div className="price-input">
            <input type="text" aria-label={tr('Währung')} value={p.currency} maxLength={8} onChange={(e) => onChange({ currency: e.target.value.toUpperCase() })} />
            <input type="number" min={0} step="0.05" aria-label={tr('Stückpreis')} value={p.price} onChange={(e) => onChange({ price: e.target.value })} />
          </div>
        </Field>
        <Button variant="ghost" icon={X} title={tr('Kauf entfernen')} aria-label={tr('Kauf entfernen')} onClick={onRemove} />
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
      <Button size="small" variant="ghost" icon={X} aria-label={tr('{name} entfernen', { name })} onClick={onRemove} />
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
      {tr('Zusammen {count} Stück{text}', { count, text: sum.size ? `, ${[...sum].map(([c, v]) => fmtMoney(v, c)).join(' + ')}` : '' })}
    </small>
  );
}

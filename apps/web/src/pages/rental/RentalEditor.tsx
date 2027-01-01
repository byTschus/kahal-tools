import { locale, tr } from '../../lib/i18n';
import { ArrowLeft, Ban, Check, FileText, Pencil, Plus, Receipt, RotateCcw, Save, Trash2, UserPlus, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Alert, Badge, Button, Card, Checkbox, ConfirmButton, Field, Saved, Spinner } from '../../components/ui';
import { api, ApiError, useAction, useApi } from '../../lib/api';
import { useCan } from '../../lib/auth';
import { fmtDate } from '../../lib/format';
import { daysBetween, lineTotal, rentalTotals, today } from '../../lib/rental';
import { confirmLeave, useUnsaved } from '../../lib/unsaved';
import { dateOnly } from '../material/shared';
import { CustomerModal } from './CustomerModal';
import { IssueModal } from './IssueModal';
import { MaterialPicker } from './MaterialPicker';
import { chf, rentalState, type Catalog, type CatalogArticle, type Customer, type DocumentKind, type Rental } from './shared';

/** Position im Formular (Eingabewerte als Text) */
interface Row {
  key: string;
  articleId: string | null;
  name: string;
  description: string;
  quantity: string;
  unitPrice: string;
  perDay: boolean;
}

let rowKey = 0;
const newKey = () => `n${++rowKey}`;

const emptyForm = () => ({ title: '', customerId: '', startDate: today(), endDate: today(), days: '1', discountPercent: '0', notes: '', items: [] as Row[] });
type FormState = ReturnType<typeof emptyForm>;

const toForm = (r: Rental): FormState => ({
  title: r.title,
  customerId: r.customerId ?? '',
  startDate: r.startDate,
  endDate: r.endDate,
  days: String(r.days),
  discountPercent: String(r.discountPercent),
  notes: r.notes ?? '',
  items: r.items.map((i) => ({ key: i.id, articleId: i.articleId, name: i.name, description: i.description ?? '', quantity: String(i.quantity), unitPrice: String(i.unitPrice), perDay: i.perDay })),
});
const toBody = (f: FormState) => ({ ...f, items: f.items.map(({ key: _, ...i }) => i) });

const num = (v: string) => Number(v) || 0;
const toRow = (a: CatalogArticle, quantity: number, perDay: boolean): Row => ({
  key: newKey(),
  articleId: a.id,
  name: a.name,
  description: [a.brand, a.model].filter((t): t is string => Boolean(t) && !a.name.toLowerCase().includes(t!.toLowerCase())).join(' '),
  quantity: String(quantity),
  unitPrice: String(a.price ?? 0),
  perDay,
});

/** Eine Vermietung: Angaben und Materialliste links, Material zum Zusammenklicken rechts */
export function RentalEditor({ id: initialId, preselect, onCreated, onClose, onChanged }: {
  /** null = neue Vermietung */
  id: string | null;
  /** Artikel aus der Materialliste, die gleich auf die Liste kommen */
  preselect: string[];
  onCreated: (id: string) => void;
  onClose: () => void;
  onChanged: () => void;
}) {
  const can = useCan();
  const { data: loaded, error: loadError } = useApi<Rental>(initialId ? `/api/rental/rentals/${initialId}` : null);
  const { data: catalog, error: catalogError } = useApi<Catalog>('/api/rental/catalog');
  const { data: customers, setData: setCustomers, reload: reloadCustomers } = useApi<Customer[]>('/api/rental/customers');
  const [rental, setRental] = useState<Rental | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [base, setBase] = useState(() => JSON.stringify(toBody(emptyForm())));
  const [started, setStarted] = useState(!preselect.length);
  const [customerDialog, setCustomerDialog] = useState<Customer | 'new' | null>(null);
  const [issuing, setIssuing] = useState<DocumentKind | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const action = useAction();

  const accept = (r: Rental) => {
    setRental(r);
    setForm(toForm(r));
    setBase(JSON.stringify(toBody(toForm(r))));
  };
  useEffect(() => {
    if (loaded) accept(loaded);
  }, [loaded]);

  const add = (list: { article: CatalogArticle; quantity: number }[]) => {
    setSaved(false);
    setForm((f) => {
      const items = [...f.items];
      for (const { article, quantity } of list) {
        const i = items.findIndex((r) => r.articleId === article.id);
        if (i >= 0) items[i] = { ...items[i]!, quantity: String(num(items[i]!.quantity) + quantity) };
        else items.push(toRow(article, quantity, catalog!.priceMode === 'day'));
      }
      return { ...f, items };
    });
  };
  useEffect(() => {
    if (!catalog || started) return;
    setStarted(true);
    add(catalog.articles.filter((a) => preselect.includes(a.id)).map((article) => ({ article, quantity: 1 })));
    // Nur einmal, sobald die Artikel geladen sind
  }, [catalog, started]);

  const dirty = JSON.stringify(toBody(form)) !== base;
  useUnsaved(dirty);
  const set = (patch: Partial<FormState>) => {
    setSaved(false);
    setForm((f) => ({ ...f, ...patch }));
  };
  const setRow = (key: string, patch: Partial<Row>) => set({ items: form.items.map((r) => (r.key === key ? { ...r, ...patch } : r)) });
  const setDates = (startDate: string, endDate: string) => {
    if (endDate < startDate) endDate = startDate;
    const span = daysBetween(startDate, endDate);
    set({ startDate, endDate, ...(span > 0 ? { days: String(span) } : {}) });
  };

  const validRange = Boolean(form.startDate && form.endDate && form.endDate >= form.startDate);
  const { data: used } = useApi<{ confirmed: Record<string, number>; offered: Record<string, number> }>(
    validRange ? `/api/rental/availability?from=${form.startDate}&to=${form.endDate}${rental ? `&except=${rental.id}` : ''}` : null,
  );
  const byId = useMemo(() => new Map(catalog?.articles.map((a) => [a.id, a])), [catalog]);
  const free = (a: CatalogArticle) => Math.max(0, a.quantity - (used?.confirmed[a.id] ?? 0));
  const inList = new Map<string, number>();
  for (const r of form.items) if (r.articleId) inList.set(r.articleId, (inList.get(r.articleId) ?? 0) + num(r.quantity));

  const invoiced = Boolean(rental?.invoiceNumber);
  const editable = can('rental', rental ? 'edit' : 'create') && !invoiced;
  const canEdit = can('rental', 'edit');
  const days = Math.max(1, num(form.days));
  const sums = rentalTotals(form.items.map((r) => ({ quantity: num(r.quantity), unitPrice: num(r.unitPrice), perDay: r.perDay })), days, num(form.discountPercent), catalog?.vatRate ?? 0);
  const customer = customers?.find((c) => c.id === form.customerId);
  const lastOffer = rental?.documents.find((d) => d.kind === 'offer');

  /** Speichert, falls nötig, und liefert den Stand vom Server */
  const persist = async (): Promise<Rental> => {
    if (rental && !dirty) return rental;
    const r = rental ? await api.put<Rental>(`/api/rental/rentals/${rental.id}`, toBody(form)) : await api.post<Rental>('/api/rental/rentals', toBody(form));
    accept(r);
    tellNotified(r);
    if (!rental) onCreated(r.id);
    onChanged();
    return r;
  };
  const tellNotified = (r: Rental) => {
    if (r.notified != null) setMessage(r.notified ? tr('{text} per E-Mail benachrichtigt.', { text: r.notified === 1 ? tr('Eine Person wurde') : tr('{notified} Personen wurden', { notified: r.notified }) }) : tr('Es wurde niemand per E-Mail benachrichtigt (kein Empfänger oder kein Mailversand eingerichtet).'));
  };
  const run = (fn: () => Promise<void>) => {
    setMessage(null);
    return action.run(fn);
  };
  const save = () => run(async () => (await persist(), setSaved(true)));
  const post = async (path: string, body?: unknown) => {
    const r = await api.post<Rental>(`/api/rental/rentals/${rental!.id}/${path}`, body);
    accept(r);
    tellNotified(r);
    onChanged();
  };
  const setStatus = (status: 'draft' | 'confirmed' | 'cancelled') =>
    run(async () => {
      const r = await persist();
      const send = (force: boolean) => api.post<Rental>(`/api/rental/rentals/${r.id}/status`, { status, force });
      let next: Rental;
      try {
        next = await send(false);
      } catch (err) {
        if (!(err instanceof ApiError && err.code === 'shortage') || !window.confirm(tr('{error}\n\nTrotzdem definitiv vermieten?', { error: err.message }))) throw err;
        next = await send(true);
      }
      accept(next);
      tellNotified(next);
      onChanged();
    });
  const openIssue = (kind: DocumentKind) => run(async () => (await persist(), setIssuing(kind)));

  if (loadError || catalogError) return <Alert>{(loadError ?? catalogError)!.message}</Alert>;
  if (!catalog || !customers || (initialId && !rental)) return <Spinner />;

  const state = rental && rentalState(rental, today());
  const ready = Boolean(form.title.trim()) && validRange;
  const status = rental?.status ?? 'draft';

  return (
    <div className="rental-editor">
      <div className="rental-head">
        <Button variant="ghost" icon={ArrowLeft} aria-label={tr('Zurück zur Übersicht')} title={tr('Zurück zur Übersicht')} onClick={() => confirmLeave() && onClose()} />
        <h2>{form.title || tr('Neue Vermietung')}</h2>
        {state && <Badge color={state.color}>{state.label}</Badge>}
        <div className="rental-actions">
          <Saved show={saved && !dirty} />
          {editable && (
            <Button icon={Save} variant={dirty || !rental ? 'primary' : undefined} busy={action.busy} disabled={!ready || (!dirty && Boolean(rental))} onClick={save}>
              {tr('Speichern')}
            </Button>
          )}
          {canEdit && !invoiced && (status === 'draft' || status === 'offered') && (
            <>
              <Button icon={FileText} disabled={!ready || action.busy} onClick={() => openIssue('offer')}>
                {rental?.offerNumber ? tr('Offerte neu erstellen') : tr('Offerte erstellen')}
              </Button>
              <Button icon={Check} variant={!dirty && rental ? 'primary' : undefined} disabled={!ready || !form.items.length || action.busy} onClick={() => setStatus('confirmed')}>
                {tr('Definitiv vermieten')}
              </Button>
            </>
          )}
          {canEdit && status === 'confirmed' && !invoiced && (
            <Button icon={Receipt} variant={dirty ? undefined : 'primary'} disabled={!ready || action.busy} onClick={() => openIssue('invoice')}>
              {tr('Rechnung erstellen')}
            </Button>
          )}
          {canEdit && invoiced && (
            <Button icon={rental!.paidAt ? RotateCcw : Check} variant={rental!.paidAt ? undefined : 'primary'} busy={action.busy} onClick={() => run(() => post('paid', { paid: !rental!.paidAt }))}>
              {rental!.paidAt ? tr('Doch nicht bezahlt') : tr('Als bezahlt markieren')}
            </Button>
          )}
        </div>
      </div>
      <Alert>{action.error}</Alert>
      <Alert kind="success">{message}</Alert>
      {invoiced && (
        <Alert kind="info">
          {rental!.paidAt
            ? tr('Rechnung {invoiceNumber} ist bezahlt ({paidAt}).', { invoiceNumber: rental!.invoiceNumber, paidAt: dateOnly(rental!.paidAt) })
            : tr('Rechnung {invoiceNumber} ist erstellt, zahlbar bis {invoiceDue}. Zum Ändern der Angaben zuerst die Rechnung stornieren.', { invoiceNumber: rental!.invoiceNumber, invoiceDue: dateOnly(rental!.invoiceDue) })}
        </Alert>
      )}
      {rental && !invoiced && status === 'offered' && lastOffer && Math.abs(lastOffer.total - sums.total) >= 0.01 && (
        <Alert kind="warning">
          {tr('Die letzte Offerte lautet auf CHF {total}, die Liste ergibt jetzt CHF {total2}. Bei Bedarf die Offerte neu erstellen.', { total: chf(lastOffer.total), total2: chf(sums.total) })}
        </Alert>
      )}

      <div className="rental-columns">
        <div className="split-col">
          <Card title={tr('Angaben')}>
            <fieldset className="plain-fieldset stack" disabled={!editable}>
              <div className="grid grid-2">
                <Field label={tr('Titel')}>
                  <input type="text" value={form.title} maxLength={190} placeholder="z.B. Sommerfest" onChange={(e) => set({ title: e.target.value })} />
                </Field>
                <Field label={tr('Kunde')} hint={customer && ([customer.address, [customer.zip, customer.city].filter(Boolean).join(' ')].filter(Boolean).join(', ') || tr('Adresse fehlt noch'))}>
                  <div className="row" style={{ flexWrap: 'nowrap' }}>
                    <select value={form.customerId} aria-label={tr('Kunde')} onChange={(e) => set({ customerId: e.target.value })}>
                      <option value="">{tr('Noch keiner')}</option>
                      {customers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                    {customer && canEdit && <Button icon={Pencil} title={tr('Kunde bearbeiten')} aria-label={tr('Kunde bearbeiten')} onClick={() => setCustomerDialog(customer)} />}
                    {can('rental', 'create') && <Button icon={UserPlus} title={tr('Neuer Kunde')} aria-label={tr('Neuer Kunde')} onClick={() => setCustomerDialog('new')} />}
                  </div>
                </Field>
              </div>
              <div className="grid rental-dates">
                <Field label={tr('Von')}>
                  <input type="date" value={form.startDate} onChange={(e) => setDates(e.target.value, form.endDate)} />
                </Field>
                <Field label={tr('Bis und mit')}>
                  <input type="date" value={form.endDate} min={form.startDate} onChange={(e) => setDates(form.startDate, e.target.value)} />
                </Field>
                <Field label={tr('Verrechnete Tage')}>
                  <input type="number" min={1} value={form.days} onChange={(e) => set({ days: e.target.value })} />
                </Field>
              </div>
              <Field label={tr('Notizen')} hint={tr('Nur intern')}>
                <textarea rows={2} value={form.notes} onChange={(e) => set({ notes: e.target.value })} />
              </Field>
            </fieldset>
          </Card>

          <Card
            title={tr('Materialliste')}
            actions={
              editable && (
                <Button size="small" icon={Plus} onClick={() => set({ items: [...form.items, { key: newKey(), articleId: null, name: '', description: '', quantity: '1', unitPrice: '0', perDay: false }] })}>
                  {tr('Freie Position')}
                </Button>
              )
            }
          >
            <fieldset className="plain-fieldset" disabled={!editable}>
              {form.items.length ? (
                <div className="rental-items">
                  {form.items.map((r) => {
                    const article = r.articleId ? byId.get(r.articleId) : undefined;
                    const short = article && status !== 'cancelled' && inList.get(article.id)! > free(article);
                    return (
                      <div key={r.key} className="rental-item">
                        <div className="rental-item-name">
                          {r.articleId ? (
                            <b>{r.name}</b>
                          ) : (
                            <input type="text" value={r.name} maxLength={255} aria-label={tr('Bezeichnung')} placeholder="z.B. Transport" onChange={(e) => setRow(r.key, { name: e.target.value })} />
                          )}
                          {r.description && <small className="muted">{r.description}</small>}
                          {short && <small className="danger-text">{tr('Nur {article} frei in diesem Zeitraum', { article: free(article) })}</small>}
                          {article && article.status !== 'ok' && <small className="danger-text">{tr('Zurzeit defekt oder in Reparatur')}</small>}
                        </div>
                        <label className="rental-num">
                          <span>{tr('Anzahl')}</span>
                          <input type="number" min={1} value={r.quantity} onChange={(e) => setRow(r.key, { quantity: e.target.value })} />
                        </label>
                        <label className="rental-num price">
                          <span>{tr('Preis CHF')}</span>
                          <input type="number" min={0} step="0.05" value={r.unitPrice} onChange={(e) => setRow(r.key, { unitPrice: e.target.value })} />
                        </label>
                        <Checkbox checked={r.perDay} disabled={!editable} onChange={(v) => setRow(r.key, { perDay: v })} label={tr('pro Tag')} />
                        <span className="rental-line-total">{chf(lineTotal({ quantity: num(r.quantity), unitPrice: num(r.unitPrice), perDay: r.perDay }, days))}</span>
                        {editable && <Button variant="ghost" size="small" icon={X} title={tr('Entfernen')} aria-label={tr('{name} entfernen', { name: r.name || tr('Position') })} onClick={() => set({ items: form.items.filter((x) => x.key !== r.key) })} />}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="muted">{tr('Noch nichts auf der Liste. Material rechts bzw. unten anklicken, um es hinzuzufügen.')}</p>
              )}
              <dl className="rental-sums">
                <div>
                  <dt>{tr('Zwischentotal')}</dt>
                  <dd>{chf(sums.subtotal)}</dd>
                </div>
                <div>
                  <dt>
                    {tr('Rabatt')}{' '}<input type="number" min={0} max={100} step="1" value={form.discountPercent} aria-label={tr('Rabatt in Prozent')} onChange={(e) => set({ discountPercent: e.target.value })} /> %
                  </dt>
                  <dd>{sums.discount ? `–${chf(sums.discount)}` : '0.00'}</dd>
                </div>
                {catalog.vatRate > 0 && (
                  <div>
                    <dt>{tr('MWST {vatRate}', { vatRate: catalog.vatRate })} %</dt>
                    <dd>{chf(sums.vat)}</dd>
                  </div>
                )}
                <div className="total">
                  <dt>{tr('Total CHF')}</dt>
                  <dd>{chf(sums.total)}</dd>
                </div>
              </dl>
            </fieldset>
          </Card>

          {rental && rental.documents.length > 0 && (
            <Card title={tr('Offerten und Rechnungen')}>
              <div className="rental-docs">
                {rental.documents.map((d) => (
                  <a key={d.id} href={`/api/rental/documents/${d.id}`} target="_blank" rel="noreferrer">
                    <FileText size={16} />
                    <span>
                      {d.kind === 'offer' ? tr('Offerte') : tr('Rechnung')} {d.number}
                    </span>
                    {d.voidedAt && <Badge>{tr('Storniert')}</Badge>}
                    <small className="muted">
                      {tr('{createdAt} · CHF {total}', { createdAt: fmtDate(d.createdAt), total: chf(d.total) })}
                    </small>
                  </a>
                ))}
              </div>
            </Card>
          )}

          {rental && (
            <div className="row">
              {canEdit && invoiced && !rental.paidAt && (
                <ConfirmButton icon={Ban} question={tr('Rechnung {invoiceNumber} stornieren? Das PDF bleibt gespeichert. Danach lassen sich die Angaben wieder ändern; eine neue Rechnung bekommt eine neue Nummer.', { invoiceNumber: rental.invoiceNumber })} onConfirm={async () => void (await run(() => post('void-invoice')))}>
                  {tr('Rechnung stornieren')}
                </ConfirmButton>
              )}
              {canEdit && !invoiced && status === 'confirmed' && (
                <>
                  <Button size="small" icon={FileText} disabled={action.busy} onClick={() => openIssue('offer')}>
                    {tr('Offerte erstellen')}
                  </Button>
                  <ConfirmButton icon={RotateCcw} question={tr('Wieder provisorisch machen? Die Verantwortlichen erhalten eine Nachricht, dass das Material nicht mehr vermietet ist.')} onConfirm={async () => void (await setStatus('draft'))}>
                    {tr('Wieder provisorisch')}
                  </ConfirmButton>
                </>
              )}
              {canEdit && !invoiced && status === 'cancelled' && (
                <Button size="small" icon={RotateCcw} disabled={action.busy} onClick={() => setStatus('draft')}>
                  {tr('Wieder aufnehmen')}
                </Button>
              )}
              {canEdit && !invoiced && status !== 'cancelled' && (
                <ConfirmButton icon={Ban} question={tr('Vermietung absagen?{text}', { text: status === 'confirmed' ? ` ${tr('Die Verantwortlichen werden benachrichtigt.')}` : '' })} onConfirm={async () => void (await setStatus('cancelled'))}>
                  {tr('Absagen')}
                </ConfirmButton>
              )}
              {can('rental', 'delete') && !rental.documents.some((d) => d.kind === 'invoice') && (
                <ConfirmButton
                  icon={Trash2}
                  question={tr('Vermietung mit allen Offerten endgültig löschen?')}
                  onConfirm={async () =>
                    void (await run(async () => {
                      await api.del(`/api/rental/rentals/${rental.id}`);
                      onChanged();
                      onClose();
                    }))
                  }
                />
              )}
            </div>
          )}
        </div>
        {editable && (
          <div className="rental-side">
            <MaterialPicker catalog={catalog} free={free} tentative={(a) => used?.offered[a.id] ?? 0} inList={inList} onAdd={add} />
          </div>
        )}
      </div>

      {customerDialog && (
        <CustomerModal
          customer={customerDialog === 'new' ? null : customerDialog}
          onClose={() => setCustomerDialog(null)}
          onSaved={(c) => {
            setCustomers([...customers.filter((x) => x.id !== c.id), c].sort((a, b) => a.name.localeCompare(b.name, locale())));
            set({ customerId: c.id });
            setRental((r) => (r && r.customerId === c.id ? { ...r, customer: c } : r));
            setCustomerDialog(null);
            void reloadCustomers();
          }}
        />
      )}
      {issuing && rental && (
        <IssueModal
          rental={rental}
          kind={issuing}
          onClose={() => setIssuing(null)}
          onDone={(r) => {
            accept(r);
            setIssuing(null);
            setMessage(tr('{text} ist erstellt und liegt unten als PDF bereit.', { text: issuing === 'offer' ? tr('Offerte {offerNumber}', { offerNumber: r.offerNumber }) : tr('Rechnung {invoiceNumber}', { invoiceNumber: r.invoiceNumber }) }));
            onChanged();
          }}
        />
      )}
    </div>
  );
}

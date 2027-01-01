import { tr } from '../../lib/i18n';
import { useEffect, useState } from 'react';
import { SuggestInput } from '../../components/SuggestInput';
import { Alert, Button, ConfirmButton, Field, Modal } from '../../components/ui';
import { api, useAction } from '../../lib/api';
import { useCan, useMe } from '../../lib/auth';
import type { Customer, PlanningContact } from './shared';

const EMPTY = { externalId: '', name: '', contact: '', address: '', zip: '', city: '', country: 'CH', email: '', phone: '', notes: '' };
type FormState = typeof EMPTY;

/** Kunde erfassen oder ändern; die Adresse lässt sich aus dem Planungstool übernehmen */
export function CustomerModal({ customer, onClose, onSaved, onDeleted }: { customer: Customer | null; onClose: () => void; onSaved: (c: Customer) => void; onDeleted?: () => void }) {
  const can = useCan();
  const { me } = useMe();
  const [form, setForm] = useState<FormState>(() => (customer ? (Object.fromEntries(Object.keys(EMPTY).map((k) => [k, customer[k as keyof Customer] ?? ''])) as FormState) : EMPTY));
  const [query, setQuery] = useState('');
  const [people, setPeople] = useState<{ externalId: string; name: string; email?: string }[]>([]);
  const search = useAction();
  const save = useAction();
  const set = (patch: Partial<FormState>) => setForm((f) => ({ ...f, ...patch }));
  const editable = can('rental', customer ? 'edit' : 'create');

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return setPeople([]);
    let active = true;
    const timer = setTimeout(
      () =>
        void search.run(async () => {
          const found = await api.get<typeof people>(`/api/rental/people?q=${encodeURIComponent(q)}`);
          if (active) setPeople(found);
        }),
      300,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, search.run]);

  const takeOver = (id: string) =>
    search.run(async () => {
      const c = await api.get<PlanningContact>(`/api/rental/people/${encodeURIComponent(id)}`);
      set({ externalId: id, name: c.name, address: c.address ?? '', zip: c.zip ?? '', city: c.city ?? '', country: c.country, email: c.email ?? '', phone: c.phone ?? '' });
      setQuery('');
    });

  const submit = () =>
    save.run(async () => {
      const saved = customer ? await api.put<Customer>(`/api/rental/customers/${customer.id}`, form) : await api.post<Customer>('/api/rental/customers', form);
      onSaved(saved);
    });

  return (
    <Modal
      title={customer ? tr('Kunde bearbeiten') : tr('Neuer Kunde')}
      onClose={onClose}
      footer={
        <div className="row between" style={{ width: '100%' }}>
          <div>
            {customer && onDeleted && can('rental', 'delete') && !customer.rentalCount && (
              <ConfirmButton question={tr('{name} löschen?', { name: customer.name })} onConfirm={async () => void (await save.run(async () => (await api.del(`/api/rental/customers/${customer.id}`), onDeleted())))} />
            )}
          </div>
          <div className="row">
            <Button onClick={onClose}>{tr('Abbrechen')}</Button>
            {editable && (
              <Button variant="primary" busy={save.busy} disabled={!form.name.trim()} onClick={submit}>
                {tr('Speichern')}
              </Button>
            )}
          </div>
        </div>
      }
    >
      <div className="stack">
        {can('rental', 'create') && editable && (
          <Field label={tr('Aus dem Planungstool übernehmen')} hint={search.busy ? tr('Sucht …') : tr('Name eingeben und Person wählen. Die Felder lassen sich danach anpassen.')}>
            <SuggestInput
              value={query}
              onChange={setQuery}
              placeholder={tr('Person suchen …')}
              aria-label={tr('Person im Planungstool suchen')}
              suggestions={people.map((p) => ({ key: p.externalId, label: p.name, sub: p.email }))}
              onPick={(id) => void takeOver(id)}
            />
          </Field>
        )}
        <Alert kind="warning">{search.error && `${me.tenant.name}: ${search.error}`}</Alert>
        <div className="grid grid-2">
          <Field label={tr('Name oder Organisation')}>
            <input type="text" value={form.name} maxLength={190} onChange={(e) => set({ name: e.target.value })} />
          </Field>
          <Field label={tr('Kontaktperson')}>
            <input type="text" value={form.contact} maxLength={190} placeholder={tr('bei Organisationen')} onChange={(e) => set({ contact: e.target.value })} />
          </Field>
        </div>
        <Field label={tr('Strasse und Nummer')}>
          <input type="text" value={form.address} maxLength={190} onChange={(e) => set({ address: e.target.value })} />
        </Field>
        <div className="customer-place">
          <Field label="PLZ">
            <input type="text" value={form.zip} maxLength={16} onChange={(e) => set({ zip: e.target.value })} />
          </Field>
          <Field label={tr('Ortschaft')}>
            <input type="text" value={form.city} maxLength={100} onChange={(e) => set({ city: e.target.value })} />
          </Field>
          <Field label={tr('Land')}>
            <input type="text" value={form.country} maxLength={2} onChange={(e) => set({ country: e.target.value.toUpperCase() })} />
          </Field>
        </div>
        <div className="grid grid-2">
          <Field label="E-Mail">
            <input type="email" value={form.email} onChange={(e) => set({ email: e.target.value })} />
          </Field>
          <Field label={tr('Telefon')}>
            <input type="text" inputMode="tel" value={form.phone} onChange={(e) => set({ phone: e.target.value })} />
          </Field>
        </div>
        <Field label={tr('Notizen')} hint={tr('Nur intern, erscheint nicht auf Offerte und Rechnung')}>
          <textarea rows={2} value={form.notes} onChange={(e) => set({ notes: e.target.value })} />
        </Field>
        <Alert>{save.error}</Alert>
      </div>
    </Modal>
  );
}

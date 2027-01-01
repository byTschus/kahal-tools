import { tr } from '../../lib/i18n';
import { HandCoins, Pencil, Plus, UserPlus, Users } from 'lucide-react';
import { useState } from 'react';
import { fold } from '../../components/SuggestInput';
import { Alert, Badge, Button, Card, Empty, Spinner, Tabs } from '../../components/ui';
import { useApi } from '../../lib/api';
import { useCan } from '../../lib/auth';
import { today } from '../../lib/rental';
import { CustomerModal } from './CustomerModal';
import { chf, period, rentalState, type Customer, type RentalSummary } from './shared';

type View = 'upcoming' | 'invoices' | 'past' | 'cancelled' | 'customers';

/** Übersicht der Vermietungen und der Kunden */
export function RentalList({ rentals, loading, error, onOpen }: { rentals?: RentalSummary[]; loading: boolean; error?: string; onOpen: (id: string) => void }) {
  const can = useCan();
  const [view, setView] = useState<View>('upcoming');
  const [query, setQuery] = useState('');
  const now = today();
  const all = rentals ?? [];
  const openInvoice = (r: RentalSummary) => Boolean(r.invoiceNumber && !r.paidAt);
  const lists: Record<Exclude<View, 'customers'>, RentalSummary[]> = {
    upcoming: all.filter((r) => r.status !== 'cancelled' && r.endDate >= now).sort((a, b) => a.startDate.localeCompare(b.startDate)),
    invoices: all.filter(openInvoice),
    past: all.filter((r) => r.status !== 'cancelled' && r.endDate < now),
    cancelled: all.filter((r) => r.status === 'cancelled'),
  };
  const label = (text: string, n: number) => (n ? `${text} (${n})` : text);
  const q = fold(query);
  const shown = view === 'customers' ? [] : lists[view].filter((r) => fold([r.title, r.customer, r.offerNumber, r.invoiceNumber].filter(Boolean).join(' ')).includes(q));

  return (
    <Card>
      <div className="row between" style={{ marginBottom: 12 }}>
        <Tabs<View>
          tabs={[
            { key: 'upcoming', label: label(tr('Aktuelle'), lists.upcoming.length) },
            { key: 'invoices', label: label(tr('Rechnung offen'), lists.invoices.length) },
            { key: 'past', label: tr('Vergangen') },
            { key: 'cancelled', label: tr('Abgesagt') },
            { key: 'customers', label: tr('Kunden') },
          ]}
          value={view}
          onChange={setView}
        />
        <input type="search" value={query} placeholder={tr('Suchen …')} aria-label={tr('Suchen')} style={{ maxWidth: 260 }} onChange={(e) => setQuery(e.target.value)} />
      </div>
      <Alert>{error}</Alert>
      {view === 'customers' ? (
        <CustomerList query={q} />
      ) : !rentals ? (
        loading && <Spinner />
      ) : !shown.length ? (
        <Empty icon={HandCoins} title={query ? tr('Nichts gefunden') : view === 'upcoming' ? tr('Keine aktuellen Vermietungen') : tr('Hier ist nichts')}>
          {view === 'upcoming' && !query && can('rental', 'create') && (
            <Button variant="primary" icon={Plus} onClick={() => onOpen('new')}>
              {tr('Neue Vermietung')}
            </Button>
          )}
        </Empty>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{tr('Vermietung')}</th>
                <th className="wide-cell">{tr('Zeitraum')}</th>
                <th>{tr('Stand')}</th>
                <th className="num wide-cell">{tr('Betrag CHF')}</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const state = rentalState(r, now);
                return (
                  <tr key={r.id} className="clickable" onClick={() => onOpen(r.id)}>
                    <td>
                      <button type="button" className="link-button cell-title" onClick={(e) => (e.stopPropagation(), onOpen(r.id))}>
                        {r.title}
                      </button>
                      <br />
                      <small className="narrow-cell">{period(r.startDate, r.endDate)}</small>
                      <small className="muted">{[r.customer ?? tr('Noch kein Kunde'), `${r.itemCount} ${r.itemCount === 1 ? tr('Position') : tr('Positionen')}`, r.invoiceNumber ?? r.offerNumber].filter(Boolean).join(' · ')}</small>
                    </td>
                    <td className="wide-cell" style={{ whiteSpace: 'nowrap' }}>{period(r.startDate, r.endDate)}</td>
                    <td>
                      <Badge color={state.color}>{state.label}</Badge>
                      <small className="narrow-cell">{tr('CHF {total}', { total: chf(r.total) })}</small>
                    </td>
                    <td className="num wide-cell">{chf(r.total)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function CustomerList({ query }: { query: string }) {
  const can = useCan();
  const { data, error, reload } = useApi<Customer[]>('/api/rental/customers');
  const [editing, setEditing] = useState<Customer | 'new' | null>(null);
  const done = () => {
    setEditing(null);
    void reload();
  };
  if (!data) return error ? <Alert>{error.message}</Alert> : <Spinner />;
  const shown = data.filter((c) => fold([c.name, c.contact, c.city, c.email].filter(Boolean).join(' ')).includes(query));
  return (
    <div className="stack">
      {shown.length ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{tr('Name')}</th>
                <th>{tr('Adresse')}</th>
                <th>{tr('Kontakt')}</th>
                <th className="num">{tr('Vermietungen')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {shown.map((c) => (
                <tr key={c.id}>
                  <td>
                    <span className="cell-title">{c.name}</span>
                    {c.contact && <small className="muted"> · {c.contact}</small>}
                  </td>
                  <td>{[c.address, [c.zip, c.city].filter(Boolean).join(' ')].filter(Boolean).join(', ') || '–'}</td>
                  <td>{[c.email, c.phone].filter(Boolean).join(' · ') || '–'}</td>
                  <td className="num">{c.rentalCount}</td>
                  <td className="num">{can('rental', 'edit') && <Button size="small" variant="ghost" icon={Pencil} title={tr('Bearbeiten')} aria-label={tr('{name} bearbeiten', { name: c.name })} onClick={() => setEditing(c)} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty icon={Users} title={query ? tr('Nichts gefunden') : tr('Noch keine Kunden')} />
      )}
      {can('rental', 'create') && (
        <div>
          <Button icon={UserPlus} onClick={() => setEditing('new')}>
            {tr('Neuer Kunde')}
          </Button>
        </div>
      )}
      {editing && <CustomerModal customer={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={done} onDeleted={done} />}
    </div>
  );
}

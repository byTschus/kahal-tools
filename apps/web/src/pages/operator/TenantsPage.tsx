import { Building2, Search } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Card, Empty, PageHeader, Spinner, Tabs } from '../../components/ui';
import { useApi } from '../../lib/api';
import { day, TenantBadge, type OperatorTenant } from './shared';

type Filter = 'all' | 'inactive' | 'blocked';

export function TenantsPage() {
  const { data: tenants, error } = useApi<(OperatorTenant & { userCount: number })[]>('/api/operator/tenants');
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  if (error) return <Alert>{error.message}</Alert>;
  if (!tenants) return <Spinner />;

  const inactive = tenants.filter((t) => t.status === 'warned' || (t.status === 'active' && t.inactivityError));
  const blocked = tenants.filter((t) => t.status !== 'active' && t.status !== 'warned');
  const needle = q.trim().toLowerCase();
  const list = { all: tenants, inactive, blocked }[filter].filter((t) => !needle || `${t.name} ${t.slug}`.toLowerCase().includes(needle));

  return (
    <>
      <PageHeader title="Gemeinden" description="Verwaltungsdaten aller Gemeinden. Ihre Inhalte sind hier nicht sichtbar." />
      <Tabs
        tabs={[
          { key: 'all', label: `Alle (${tenants.length})` },
          { key: 'inactive', label: `Inaktiv (${inactive.length})` },
          { key: 'blocked', label: `Gesperrt oder gelöscht (${blocked.length})` },
        ]}
        value={filter}
        onChange={setFilter}
      />
      <Card>
        <div className="search-field" style={{ marginBottom: 14 }}>
          <Search size={16} />
          <input type="search" placeholder="Gemeinde suchen" aria-label="Gemeinde suchen" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {!list.length ? (
          <Empty icon={Building2} title="Keine Gemeinden gefunden" />
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Gemeinde</th>
                  <th>Status</th>
                  <th>Benutzer</th>
                  <th>Zuletzt benutzt</th>
                </tr>
              </thead>
              <tbody>
                {list.map((t) => (
                  <tr key={t.id}>
                    <td>
                      <Link to={`/operator/tenants/${t.id}`} className="cell-title">
                        {t.name}
                      </Link>
                      <div className="cell-sub">{t.provider}</div>
                    </td>
                    <td>
                      <TenantBadge tenant={t} />
                      {t.purgeAt && <div className="cell-sub">endgültig gelöscht ab {day(t.purgeAt)}</div>}
                      {t.status === 'active' && t.inactivityError && <div className="cell-sub">Warnung nicht verschickt</div>}
                    </td>
                    <td>{t.userCount}</td>
                    <td>
                      <small>{day(t.lastActiveAt)}</small>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}

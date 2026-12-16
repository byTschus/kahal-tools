import { Search, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Alert, Card, Empty, PageHeader, Spinner } from '../../components/ui';
import { useApi } from '../../lib/api';
import { UserTable, type OperatorUser } from './shared';

export function OperatorUsersPage() {
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setQuery(q.trim()), 250);
    return () => clearTimeout(timer);
  }, [q]);
  const { data, error, reload } = useApi<{ users: OperatorUser[]; more: boolean }>(`/api/operator/users?q=${encodeURIComponent(query)}`);
  return (
    <>
      <PageHeader title="Benutzer" description="Personen aus allen Gemeinden." />
      <Card>
        <div className="search-field" style={{ marginBottom: 14 }}>
          <Search size={16} />
          <input type="search" placeholder="Name, E-Mail oder Gemeinde suchen" aria-label="Benutzer suchen" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Alert>{error?.message}</Alert>
        {!data ? (
          !error && <Spinner />
        ) : !data.users.length ? (
          <Empty icon={Users} title="Keine Benutzer gefunden" />
        ) : (
          <>
            <UserTable users={data.users} showTenant reload={reload} />
            {data.more && <p className="muted">Es werden die ersten {data.users.length} angezeigt. Grenze die Suche ein, um weitere zu finden.</p>}
          </>
        )}
      </Card>
    </>
  );
}

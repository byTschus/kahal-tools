import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { DeleteTenantModal } from '../../components/DeleteTenantModal';
import { Alert, Button, Card, Spinner } from '../../components/ui';
import { api, useApi } from '../../lib/api';
import { useMe } from '../../lib/auth';

export function TenantSettings() {
  const { me, reload } = useMe();
  const { data: info, error } = useApi<{ restoreDays: number; streaming: boolean; podcastHost: boolean }>('/api/tenant/deletion-info');
  const [open, setOpen] = useState(false);
  if (error) return <Alert>{error.message}</Alert>;
  if (!info) return <Spinner />;
  return (
    <Card title="Gemeinde löschen" className="narrow-card">
      <p className="muted" style={{ marginTop: 0 }}>
        Löscht {me.tenant.name} mit allen Benutzern und Daten. Danach könnt ihr die Gemeinde noch {info.restoreDays === 1 ? '1 Tag' : `${info.restoreDays} Tage`} wiederherstellen.
      </p>
      <Button variant="danger" icon={Trash2} onClick={() => setOpen(true)}>
        Gemeinde löschen
      </Button>
      {open && (
        <DeleteTenantModal
          name={me.tenant.name}
          {...info}
          onClose={() => setOpen(false)}
          onDelete={async (name) => {
            await api.post('/api/tenant/delete', { name });
            // Zeigt danach die Seite "Gemeinde gelöscht" mit dem Knopf zum Wiederherstellen
            reload();
          }}
        />
      )}
    </Card>
  );
}

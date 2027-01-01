import { tr } from '../../lib/i18n';
import { ArrowLeft, Ban, RotateCcw, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { DeleteTenantModal } from '../../components/DeleteTenantModal';
import { Alert, Button, Card, Field, Modal, PageHeader, Spinner } from '../../components/ui';
import { api, useAction, useApi } from '../../lib/api';
import { day, TenantBadge, UserTable, type OperatorTenant, type OperatorUser } from './shared';

interface Detail extends OperatorTenant {
  users: OperatorUser[];
  counts: { label: string; value: number }[];
  streaming: boolean;
  podcastHost: boolean;
}

export function TenantPage() {
  const { id } = useParams();
  const { data: t, error, reload } = useApi<Detail>(`/api/operator/tenants/${id}`);
  const { data: lifecycle } = useApi<{ settings: { restoreDays: number } }>('/api/operator/lifecycle');
  const [modal, setModal] = useState<'delete' | 'suspend' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const action = useAction();
  if (error) return <Alert>{error.message}</Alert>;
  if (!t) return <Spinner />;

  const base = `/api/operator/tenants/${t.id}`;
  const post = (path: string) => action.run(async () => {
    setNotice(null);
    await api.post(`${base}/${path}`);
    await reload();
  });
  const locked = t.status === 'purging';

  return (
    <>
      <p style={{ margin: '0 0 12px' }}>
        <Link to="/operator" className="meta">
          <ArrowLeft size={15} />{' '}{tr('Alle Gemeinden')}
        </Link>
      </p>
      <PageHeader title={t.name} description={tr('{provider} · seit {createdAt} · zuletzt benutzt {lastActiveAt}', { provider: t.provider, createdAt: day(t.createdAt), lastActiveAt: day(t.lastActiveAt) })}>
        <TenantBadge tenant={t} />
        {!locked && t.deletedAt && (
          <Button icon={RotateCcw} variant="primary" busy={action.busy} onClick={() => post('restore')}>
            {tr('Wiederherstellen')}
          </Button>
        )}
        {!locked &&
          (t.suspendedAt ? (
            <Button busy={action.busy} onClick={() => post('unsuspend')}>
              {tr('Entsperren')}
            </Button>
          ) : (
            <Button icon={Ban} onClick={() => setModal('suspend')}>
              {tr('Sperren')}
            </Button>
          ))}
        {!locked && !t.deletedAt && (
          <Button variant="danger" icon={Trash2} onClick={() => setModal('delete')}>
            {tr('Löschen')}
          </Button>
        )}
      </PageHeader>

      <Alert>{action.error}</Alert>
      {notice && <Alert kind="warning">{notice}</Alert>}
      {t.deletedAt && (
        <Alert kind="warning">
          {tr('Gelöscht am {deletedAt} durch: {deletedBy}. Alle Daten werden am {purgeAt} endgültig gelöscht.', { deletedAt: day(t.deletedAt), deletedBy: t.deletedBy, purgeAt: day(t.purgeAt) })}
        </Alert>
      )}
      {t.suspendedAt && (
        <Alert kind="warning">
          {tr('Gesperrt seit {suspendedAt}{text}', { suspendedAt: day(t.suspendedAt), text: t.suspendReason ? `: ${t.suspendReason}` : '.' })}
        </Alert>
      )}
      {t.inactivityWarnedAt && (
        <Alert kind="warning">
          {tr('Inaktiv: Die Administratoren wurden am {inactivityWarnedAt} gewarnt. Meldet sich niemand an, wird die Gemeinde am {purgeAt} endgültig gelöscht.', { inactivityWarnedAt: day(t.inactivityWarnedAt), purgeAt: day(t.purgeAt) })}
        </Alert>
      )}
      {t.inactivityError && (
        <Alert kind="warning">{tr('Inaktiv, aber die Warnung liess sich nicht verschicken: {inactivityError}. Ohne Warnung wird nicht gelöscht; der Versand wird täglich erneut versucht.', { inactivityError: t.inactivityError })}</Alert>
      )}

      <Card title={tr('Benutzer')}>
        <UserTable users={t.users} reload={reload} />
      </Card>
      <Card title={tr('Anzahl Einträge')}>
        <div className="grid grid-4">
          {t.counts.map((c) => (
            <div key={c.label} className="card stat" style={{ marginTop: 0 }}>
              <div className="value">{c.value}</div>
              <div className="label">{c.label}</div>
            </div>
          ))}
        </div>
      </Card>

      {modal === 'delete' && (
        <DeleteTenantModal
          name={t.name}
          restoreDays={lifecycle?.settings.restoreDays ?? 30}
          streaming={t.streaming}
          podcastHost={t.podcastHost}
          onClose={() => setModal(null)}
          onDelete={async (name) => {
            const r = await api.post<{ mailsSent: number; mailError: string | null }>(`${base}/delete`, { name });
            setNotice(r.mailsSent ? null : tr('Die Administratoren wurden nicht per E-Mail informiert: {mailError}', { mailError: r.mailError }));
            setModal(null);
            await reload();
          }}
        />
      )}
      {modal === 'suspend' && (
        <SuspendModal
          name={t.name}
          onClose={() => setModal(null)}
          onSuspend={async (reason) => {
            await api.post(`${base}/suspend`, { reason });
            setModal(null);
            await reload();
          }}
        />
      )}
    </>
  );
}

function SuspendModal({ name, onClose, onSuspend }: { name: string; onClose: () => void; onSuspend: (reason: string) => Promise<void> }) {
  const [reason, setReason] = useState('');
  const action = useAction();
  return (
    <Modal
      title={tr('{name} sperren', { name })}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {tr('Abbrechen')}
          </Button>
          <Button variant="danger" busy={action.busy} onClick={() => void action.run(() => onSuspend(reason))}>
            {tr('Gemeinde sperren')}
          </Button>
        </>
      }
    >
      <div className="stack">
        <p style={{ margin: 0 }}>{tr('Niemand aus der Gemeinde kann kahal.tools mehr benutzen, und nichts läuft mehr automatisch. Die Daten bleiben erhalten. Entsperren kannst nur du.')}</p>
        <Field label={tr('Grund (freiwillig)')} hint={tr('Wird den Benutzern der Gemeinde angezeigt.')}>
          <input type="text" maxLength={500} value={reason} aria-label={tr('Grund')} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <Alert>{action.error}</Alert>
      </div>
    </Modal>
  );
}

import { tr } from '../../lib/i18n';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Avatar, Badge, Button, ConfirmButton } from '../../components/ui';
import { api } from '../../lib/api';
import { fmtDate } from '../../lib/format';

export type TenantStatus = 'active' | 'warned' | 'suspended' | 'deleted' | 'purging';

export interface OperatorTenant {
  id: string;
  name: string;
  slug: string;
  provider: string;
  createdAt: string;
  lastActiveAt: string;
  status: TenantStatus;
  suspendedAt: string | null;
  suspendReason: string | null;
  deletedAt: string | null;
  deletedBy: string | null;
  purgeAt: string | null;
  inactivityWarnedAt: string | null;
  inactivityError: string | null;
}

export interface OperatorUser {
  id: string;
  tenantId: string;
  name: string;
  email: string | null;
  isAdmin: boolean;
  status: 'active' | 'invited' | 'pending' | 'disabled';
  lastLoginAt: string | null;
  tenantName?: string;
}

export const day = (iso: string | null) => fmtDate(iso, false);

const TENANT_STATUS: Record<TenantStatus, { label: string; color?: 'green' | 'red' | 'yellow' }> = {
  active: { label: tr('Aktiv'), color: 'green' },
  warned: { label: tr('Inaktiv, gewarnt'), color: 'yellow' },
  suspended: { label: tr('Gesperrt'), color: 'red' },
  deleted: { label: tr('Gelöscht'), color: 'red' },
  purging: { label: tr('Wird endgültig gelöscht'), color: 'red' },
};

export function TenantBadge({ tenant: { status, inactivityError } }: { tenant: OperatorTenant }) {
  if (status === 'active' && inactivityError) return <Badge color="yellow">{tr('Inaktiv')}</Badge>;
  return <Badge color={TENANT_STATUS[status].color}>{TENANT_STATUS[status].label}</Badge>;
}

const USER_STATUS: Record<OperatorUser['status'], { label: string; color?: 'green' | 'red' | 'blue' | 'yellow' }> = {
  active: { label: tr('Aktiv'), color: 'green' },
  invited: { label: tr('Eingeladen'), color: 'blue' },
  pending: { label: tr('Wartet auf Freigabe'), color: 'yellow' },
  disabled: { label: tr('Gesperrt'), color: 'red' },
};

/** Benutzer einer oder aller Gemeinden, mit den Aktionen des Betreibers */
export function UserTable({ users, showTenant, reload }: { users: OperatorUser[]; showTenant?: boolean; reload: () => void }) {
  const [error, setError] = useState<ReactNode>(null);
  const act = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
      reload();
    } catch (err) {
      setError((err as Error).message);
    }
  };
  return (
    <>
      <Alert>{error}</Alert>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>{tr('Name')}</th>
              {showTenant && <th>{tr('Gemeinde')}</th>}
              <th>{tr('Status')}</th>
              <th>{tr('Letzte Anmeldung')}</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td>
                  <div className="row" style={{ flexWrap: 'nowrap' }}>
                    <Avatar name={u.name} />
                    <div>
                      <div className="row" style={{ gap: 8 }}>
                        <span className="cell-title">{u.name}</span>
                        {u.isAdmin && (
                          <Badge plain color="green">
                            {tr('Admin')}
                          </Badge>
                        )}
                      </div>
                      <div className="cell-sub">{u.email ?? tr('keine E-Mail-Adresse')}</div>
                    </div>
                  </div>
                </td>
                {showTenant && (
                  <td>
                    <Link to={`/operator/tenants/${u.tenantId}`}>{u.tenantName}</Link>
                  </td>
                )}
                <td>
                  <Badge color={USER_STATUS[u.status].color}>{USER_STATUS[u.status].label}</Badge>
                </td>
                <td>
                  <small>{u.lastLoginAt ? fmtDate(u.lastLoginAt) : tr('nie')}</small>
                </td>
                <td>
                  <div className="actions">
                    {u.status === 'active' && (
                      <ConfirmButton
                        question={u.isAdmin ? tr('{name} die Administratorrechte entziehen?', { name: u.name }) : tr('{name} zum Administrator machen? Die Person sieht dann alle Daten der Gemeinde.', { name: u.name })}
                        onConfirm={() => act(() => api.patch(`/api/operator/users/${u.id}`, { isAdmin: !u.isAdmin }))}
                      >
                        {u.isAdmin ? tr('Admin entziehen') : tr('Zum Admin machen')}
                      </ConfirmButton>
                    )}
                    {u.status === 'active' ? (
                      <ConfirmButton question={tr('{name} sperren?', { name: u.name })} onConfirm={() => act(() => api.patch(`/api/operator/users/${u.id}`, { status: 'disabled' }))}>
                        {tr('Sperren')}
                      </ConfirmButton>
                    ) : (
                      u.status !== 'invited' && (
                        <Button size="small" onClick={() => act(() => api.patch(`/api/operator/users/${u.id}`, { status: 'active' }))}>
                          {u.status === 'pending' ? tr('Freischalten') : tr('Entsperren')}
                        </Button>
                      )
                    )}
                    <ConfirmButton question={tr('{name} aus der Gemeinde entfernen?', { name: u.name })} onConfirm={() => act(() => api.del(`/api/operator/users/${u.id}`))}>
                      {tr('Entfernen')}
                    </ConfirmButton>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

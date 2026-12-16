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
  active: { label: 'Aktiv', color: 'green' },
  warned: { label: 'Inaktiv, gewarnt', color: 'yellow' },
  suspended: { label: 'Gesperrt', color: 'red' },
  deleted: { label: 'Gelöscht', color: 'red' },
  purging: { label: 'Wird endgültig gelöscht', color: 'red' },
};

export function TenantBadge({ tenant: { status, inactivityError } }: { tenant: OperatorTenant }) {
  if (status === 'active' && inactivityError) return <Badge color="yellow">Inaktiv</Badge>;
  return <Badge color={TENANT_STATUS[status].color}>{TENANT_STATUS[status].label}</Badge>;
}

const USER_STATUS: Record<OperatorUser['status'], { label: string; color?: 'green' | 'red' | 'blue' | 'yellow' }> = {
  active: { label: 'Aktiv', color: 'green' },
  invited: { label: 'Eingeladen', color: 'blue' },
  pending: { label: 'Wartet auf Freigabe', color: 'yellow' },
  disabled: { label: 'Gesperrt', color: 'red' },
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
              <th>Name</th>
              {showTenant && <th>Gemeinde</th>}
              <th>Status</th>
              <th>Letzte Anmeldung</th>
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
                            Admin
                          </Badge>
                        )}
                      </div>
                      <div className="cell-sub">{u.email ?? 'keine E-Mail-Adresse'}</div>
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
                  <small>{u.lastLoginAt ? fmtDate(u.lastLoginAt) : 'nie'}</small>
                </td>
                <td>
                  <div className="actions">
                    {u.status === 'active' && (
                      <ConfirmButton
                        question={u.isAdmin ? `${u.name} die Administratorrechte entziehen?` : `${u.name} zum Administrator machen? Die Person sieht dann alle Daten der Gemeinde.`}
                        onConfirm={() => act(() => api.patch(`/api/operator/users/${u.id}`, { isAdmin: !u.isAdmin }))}
                      >
                        {u.isAdmin ? 'Admin entziehen' : 'Zum Admin machen'}
                      </ConfirmButton>
                    )}
                    {u.status === 'active' ? (
                      <ConfirmButton question={`${u.name} sperren?`} onConfirm={() => act(() => api.patch(`/api/operator/users/${u.id}`, { status: 'disabled' }))}>
                        Sperren
                      </ConfirmButton>
                    ) : (
                      u.status !== 'invited' && (
                        <Button size="small" onClick={() => act(() => api.patch(`/api/operator/users/${u.id}`, { status: 'active' }))}>
                          {u.status === 'pending' ? 'Freischalten' : 'Entsperren'}
                        </Button>
                      )
                    )}
                    <ConfirmButton question={`${u.name} aus der Gemeinde entfernen?`} onConfirm={() => act(() => api.del(`/api/operator/users/${u.id}`))}>
                      Entfernen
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

import { tr } from '../../lib/i18n';
import { Pencil, Plus, Trash2, UsersRound } from 'lucide-react';
import { useState } from 'react';
import { Alert, Button, Card, Checkbox, ConfirmButton, Empty, Field, Spinner } from '../../components/ui';
import { Panel } from '../../components/Workspace';
import { confirmLeave } from '../../lib/unsaved';
import { api, useAction, useApi } from '../../lib/api';
import { useMe } from '../../lib/auth';
import type { PermissionMap } from '../../lib/types';
import { PermissionMatrix } from './PermissionMatrix';
import type { GroupRow, UserRow } from './UsersSettings';

export function GroupsSettings() {
  const { me } = useMe();
  const { data: groups, loading, reload } = useApi<GroupRow[]>('/api/groups');
  const { data: users } = useApi<UserRow[]>('/api/users');
  const [editing, setEditing] = useState<GroupRow | 'new' | null>(null);

  const open = (next: GroupRow | 'new') => confirmLeave() && setEditing(next);

  const summary = (p: PermissionMap) =>
    me.tools
      .filter((t) => p[t.key]?.length)
      .map((t) => `${t.label} (${p[t.key]!.length})`)
      .join(', ') || tr('keine Rechte');

  return (
    <Card
      title={tr('Gruppen')}
      actions={
        <Button variant="primary" icon={Plus} onClick={() => open('new')}>
          {tr('Neue Gruppe')}
        </Button>
      }
    >
      <p className="muted">{tr('Gruppen bündeln Rechte, z.B. „Technik-Team“ oder „Empfang“. Mitglieder erhalten alle Rechte ihrer Gruppen.')}</p>
      {loading && !groups ? (
        <Spinner />
      ) : !groups?.length ? (
        <Empty icon={UsersRound} title={tr('Noch keine Gruppen')} />
      ) : (
        <table>
          <thead>
            <tr>
              <th>{tr('Name')}</th>
              <th>{tr('Rechte')}</th>
              <th>{tr('Mitglieder')}</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <tr key={g.id} className={`clickable ${editing !== 'new' && editing?.id === g.id ? 'selected' : ''}`} onClick={() => open(g)}>
                <td>
                  <button type="button" className="link-button cell-title">
                    {g.name}
                  </button>
                </td>
                <td>
                  <small>{summary(g.permissions)}</small>
                </td>
                <td>
                  <span className="meta">
                    <UsersRound size={14} /> {g.memberIds.length}
                  </span>
                </td>
                <td onClick={(e) => e.stopPropagation()}>
                  <div className="actions">
                    <Button size="small" className="wide-only" icon={Pencil} onClick={() => open(g)}>
                      {tr('Bearbeiten')}
                    </Button>
                    <ConfirmButton
                      icon={Trash2}
                      title={tr('Löschen')}
                      aria-label={tr('Löschen')}
                      question={tr('Gruppe „{name}“ löschen?', { name: g.name })}
                      onConfirm={async () => {
                        await api.del(`/api/groups/${g.id}`);
                        void reload();
                      }}
                    >
                      {null}
                    </ConfirmButton>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {editing && users && (
        <GroupPanel
          key={editing === 'new' ? 'new' : editing.id}
          group={editing === 'new' ? null : editing}
          users={users.filter((u) => !u.isAdmin && u.status !== 'pending')}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void reload();
          }}
        />
      )}
    </Card>
  );
}

function GroupPanel({ group, users, onClose, onSaved }: { group: GroupRow | null; users: UserRow[]; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(group?.name ?? '');
  const [perms, setPerms] = useState<PermissionMap>(group?.permissions ?? {});
  const [memberIds, setMemberIds] = useState<string[]>(group?.memberIds ?? []);
  const save = useAction();

  const dirty =
    name !== (group?.name ?? '') ||
    JSON.stringify(perms) !== JSON.stringify(group?.permissions ?? {}) ||
    JSON.stringify([...memberIds].sort()) !== JSON.stringify([...(group?.memberIds ?? [])].sort());

  const submit = async () => {
    const body = { name, permissions: perms, memberIds };
    const ok = await save.run(() => (group ? api.patch(`/api/groups/${group.id}`, body) : api.post('/api/groups', body)));
    if (ok) onSaved();
  };

  return (
    <Panel
      dirty={dirty && !save.busy}
      title={group ? tr('Gruppe: {name}', { name: group.name }) : tr('Neue Gruppe')}
      onClose={onClose}
      wide
      footer={
        <Button variant="primary" busy={save.busy} onClick={submit} disabled={!name.trim()}>
          {tr('Speichern')}
        </Button>
      }
    >
      <Alert>{save.error}</Alert>
      <Field label={tr('Name')}>
        <input type="text" value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label={tr('Rechte')}>
        <PermissionMatrix value={perms} onChange={setPerms} />
      </Field>
      <Field label={tr('Mitglieder')} hint={tr('Administratoren haben ohnehin alle Rechte und werden hier nicht angezeigt.')}>
        <div className="grid grid-3" style={{ gap: 6 }}>
          {users.map((u) => (
            <Checkbox key={u.id} checked={memberIds.includes(u.id)} onChange={(on) => setMemberIds(on ? [...memberIds, u.id] : memberIds.filter((id) => id !== u.id))} label={u.name} />
          ))}
        </div>
      </Field>
    </Panel>
  );
}

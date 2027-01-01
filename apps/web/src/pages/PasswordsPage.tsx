import { tr } from '../lib/i18n';
import { Check, Copy, Dices, Download, ExternalLink, Eye, EyeOff, KeyRound, Lock, Plus, Search, Settings2, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Alert, Badge, Button, Card, Checkbox, ConfirmButton, Empty, Field, Modal, PageHeader, Spinner, Tabs } from '../components/ui';
import { Panel, Rail, Workspace } from '../components/Workspace';
import { api, useAction, useApi } from '../lib/api';
import { useCan, useMe } from '../lib/auth';
import { downloadText } from '../lib/download';
import { fmtDate } from '../lib/format';
import { confirmLeave } from '../lib/unsaved';
import { useWide } from '../lib/useWide';

type Color = 'blue' | 'green' | 'yellow' | 'red' | 'gray';

interface Category {
  id: string;
  name: string;
  color: Color;
  groupIds: string[];
  count: number;
}

interface Entry {
  id: string;
  title: string;
  username: string | null;
  url: string | null;
  categoryId: string | null;
  passwordChangedAt: string;
  updatedAt: string;
}

interface Overview {
  categories: Category[];
  entries: Entry[];
  groups: { id: string; name: string }[];
}

interface Secret {
  password: string;
  notes: string;
}

interface LogEntry {
  id: string;
  entryId?: string | null;
  title?: string;
  userName: string;
  action: 'reveal' | 'create' | 'update' | 'delete' | 'export';
  createdAt: string;
}

const COLORS: { key: Color; label: string }[] = [
  { key: 'blue', label: tr('Blau') },
  { key: 'green', label: tr('Grün') },
  { key: 'yellow', label: tr('Gelb') },
  { key: 'red', label: tr('Rot') },
  { key: 'gray', label: tr('Grau') },
];

const ACTION_LABEL: Record<LogEntry['action'], string> = {
  reveal: tr('angezeigt/kopiert'),
  create: tr('erstellt'),
  update: tr('geändert'),
  delete: tr('gelöscht'),
  export: tr('exportiert'),
};

const secretOf = (id: string) => api.get<Secret>(`/api/passwords/${id}/secret`);

/** Zufälliges Passwort (ohne verwechselbare Zeichen) */
export function generatePassword(length = 20, symbols = true) {
  const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnopqrstuvwxyz', '23456789', ...(symbols ? ['!#$%&*+-=?@_'] : [])];
  const all = sets.join('');
  /** Gleichverteilte Zufallszahl 0 … n-1 (Werte oberhalb des letzten vollen Vielfachen verwerfen) */
  const randomIndex = (n: number) => {
    const max = 2 ** 32 - (2 ** 32 % n);
    const buf = new Uint32Array(1);
    do crypto.getRandomValues(buf);
    while (buf[0] >= max);
    return buf[0] % n;
  };
  const pick = (chars: string) => chars[randomIndex(chars.length)];
  const out = sets.map(pick); // aus jeder Gruppe mindestens ein Zeichen
  while (out.length < length) out.push(pick(all));
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out.join('');
}

/**
 * Text in die Zwischenablage. Der Inhalt darf erst später kommen (z.B. vom Server):
 * Safari erlaubt das nur über ClipboardItem mit Promise, das direkt im Klick erstellt wird.
 */
async function copyLater(text: Promise<string>) {
  if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': text.then((t) => new Blob([t], { type: 'text/plain' })) })]);
      return;
    } catch {
      // Firefox ohne Promise-Unterstützung: unten nochmals versuchen
    }
  }
  await navigator.clipboard.writeText(await text);
}

function CopyButton({ value, title = tr('Kopieren'), size = 'small' }: { value: () => Promise<string> | string; title?: string; size?: 'small' }) {
  const [state, setState] = useState<'idle' | 'done' | 'error'>('idle');
  return (
    <Button
      size={size}
      variant="ghost"
      icon={state === 'done' ? Check : Copy}
      title={state === 'error' ? tr('Kopieren fehlgeschlagen') : title}
      aria-label={title}
      onClick={async (e) => {
        e.stopPropagation();
        try {
          await copyLater(Promise.resolve(value()));
          setState('done');
        } catch {
          setState('error');
        }
        setTimeout(() => setState('idle'), 1500);
      }}
    />
  );
}

const hostOf = (url: string | null) => {
  if (!url) return null;
  try {
    return new URL(/^[a-z]+:\/\//i.test(url) ? url : `https://${url}`).host;
  } catch {
    return url;
  }
};
const hrefOf = (url: string) => (/^[a-z]+:\/\//i.test(url) ? url : `https://${url}`);

function CategoryBadge({ category }: { category?: Category }) {
  if (!category) return <span className="muted">–</span>;
  return (
    <Badge color={category.color === 'gray' ? undefined : category.color}>
      {category.name}
      {category.groupIds.length > 0 && <Lock size={11} aria-label={tr('eingeschränkt')} />}
    </Badge>
  );
}

export function PasswordsPage() {
  const can = useCan();
  const { me } = useMe();
  const { data, error, loading, reload } = useApi<Overview>('/api/passwords');
  const [tab, setTab] = useState<'entries' | 'log'>('entries');
  const [params] = useSearchParams();
  const [open, setOpen] = useState<Entry | 'new' | null>(params.get('new') && can('passwords', 'create') ? 'new' : null);
  const docked = useWide();
  const show = (next: Entry | 'new') => confirmLeave() && setOpen(next);
  const [manage, setManage] = useState(false);
  const [exporting, setExporting] = useState(false);

  return (
    <>
      <PageHeader title={tr('Passwörter')} description={tr('Zugangsdaten der Gemeinde sicher ablegen und teilen.')}>
        {can('passwords', 'settings') && (
          <Button icon={Settings2} onClick={() => setManage(true)}>
            {tr('Kategorien')}
          </Button>
        )}
        {me.user.isAdmin && Boolean(data?.entries.length) && (
          <Button icon={Download} onClick={() => setExporting(true)}>
            {tr('Exportieren')}
          </Button>
        )}
        {can('passwords', 'create') && (
          <Button variant="primary" icon={Plus} onClick={() => show('new')}>
            {tr('Neuer Eintrag')}
          </Button>
        )}
      </PageHeader>
      {can('passwords', 'settings') && (
        <div style={{ marginBottom: 16 }}>
          <Tabs
            variant="underline"
            value={tab}
            onChange={(t) => {
              if (!confirmLeave()) return;
              setOpen(null);
              setTab(t);
            }}
            tabs={[
              { key: 'entries', label: tr('Einträge') },
              { key: 'log', label: tr('Protokoll') },
            ]}
          />
        </div>
      )}
      <Workspace>
        {tab === 'entries' ? (
          <EntryList data={data} loading={loading} error={error?.message} initialCategory={params.get('category') ?? ''} selected={open && open !== 'new' ? open.id : null} compact={docked && Boolean(open)} onOpen={show} />
        ) : (
          <AuditLog />
        )}
        {open && data && (
          <EntryPanel
            key={open === 'new' ? 'new' : open.id}
            entry={open === 'new' ? null : open}
            categories={data.categories}
            onClose={() => setOpen(null)}
            onSaved={() => {
              setOpen(null);
              void reload();
            }}
          />
        )}
      </Workspace>
      {exporting && <ExportModal onClose={() => setExporting(false)} />}
      {manage && data && <CategoryModal data={data} onClose={() => setManage(false)} onChanged={() => void reload()} />}
    </>
  );
}

function ExportModal({ onClose }: { onClose: () => void }) {
  const { busy, error, run } = useAction();
  const [result, setResult] = useState<{ unreadable: string[] } | null>(null);
  const start = () =>
    run(async () => {
      const file = await api.post<{ fileName: string; csv: string; unreadable: string[] }>('/api/passwords/export');
      downloadText(file.fileName, file.csv, 'text/csv');
      setResult({ unreadable: file.unreadable });
    });
  return (
    <Modal
      title={tr('Passwörter exportieren')}
      onClose={onClose}
      footer={
        result ? (
          <Button onClick={onClose}>{tr('Schliessen')}</Button>
        ) : (
          <>
            <Button onClick={onClose}>{tr('Abbrechen')}</Button>
            <Button variant="primary" icon={Download} busy={busy} onClick={() => void start()}>
              {tr('CSV herunterladen')}
            </Button>
          </>
        )
      }
    >
      <p style={{ marginTop: 0 }}>{tr('Alle Einträge der Gemeinde mit Benutzername, Passwort, Adresse, Notizen und Kategorie, auch aus eingeschränkten Kategorien. Die Datei hat den Aufbau von Bitwarden.')}</p>
      <Alert kind="warning">{tr('Die Datei ist nicht verschlüsselt. Wer sie öffnen kann, sieht alle Passwörter. Bewahre sie an einem sicheren Ort auf und lösche sie, wenn du sie nicht mehr brauchst.')}</Alert>
      <p className="muted">{tr('Der Export erscheint im Protokoll.')}</p>
      <Alert>{error}</Alert>
      {result && !result.unreadable.length && <Alert kind="success">{tr('Die Datei wurde heruntergeladen.')}</Alert>}
      {result && result.unreadable.length > 0 && <Alert>{tr('Diese Einträge liessen sich nicht entschlüsseln und fehlen in der Datei: {titles}', { titles: result.unreadable.join(', ') })}</Alert>}
    </Modal>
  );
}

function EntryList({
  data,
  loading,
  error,
  initialCategory,
  selected,
  compact,
  onOpen,
}: {
  data?: Overview;
  loading: boolean;
  error?: string;
  initialCategory: string;
  selected: string | null;
  /** Rechts ist ein Eintrag offen: nur das Nötigste zeigen */
  compact: boolean;
  onOpen: (e: Entry) => void;
}) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState(initialCategory);
  const byId = useMemo(() => new Map((data?.categories ?? []).map((c) => [c.id, c])), [data]);

  if (error) return <Alert>{error}</Alert>;
  if (loading && !data) return <Spinner />;
  if (!data) return null;
  const uncategorized = data.entries.filter((e) => !e.categoryId).length;

  if (!data.entries.length)
    return (
      <Card>
        <Empty icon={KeyRound} title={tr('Noch keine Passwörter')}>
          {tr('Mit „Neuer Eintrag“ die ersten Zugangsdaten ablegen. Mit Kategorien lassen sich Einträge ordnen und auf bestimmte Gruppen einschränken.')}
        </Empty>
      </Card>
    );

  const q = query.trim().toLowerCase();
  const list = data.entries.filter((e) => {
    if (category === '-' ? e.categoryId : category && e.categoryId !== category) return false;
    return !q || [e.title, e.username, e.url, byId.get(e.categoryId ?? '')?.name].some((v) => v?.toLowerCase().includes(q));
  });

  const hasRail = data.categories.length > 0;
  return (
    <div className={hasRail ? 'with-rail' : undefined}>
      {hasRail && (
        <Rail
          label={tr('Kategorien')}
          value={category}
          onChange={setCategory}
          items={[
            { key: '', label: tr('Alle'), count: data.entries.length },
            ...data.categories.map((c) => ({ key: c.id, label: c.name, count: c.count, icon: c.groupIds.length ? Lock : undefined })),
            ...(uncategorized ? [{ key: '-', label: tr('Ohne Kategorie'), count: uncategorized }] : []),
          ]}
        />
      )}
      <Card>
        <div className="list-toolbar" style={{ marginBottom: 10 }}>
          <div className="search-field">
            <Search size={16} />
            <input type="search" placeholder={tr('Suchen (Titel, Benutzername, Adresse …)')} aria-label={tr('Passwörter suchen')} value={query} onChange={(e) => setQuery(e.target.value)} autoFocus={!compact} />
          </div>
          <select className={hasRail ? 'rail-alternative' : undefined} aria-label={tr('Kategorie')} value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">{tr('Alle Kategorien ({n})', { n: data.entries.length })}</option>
            {data.categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.count})
              </option>
            ))}
            {uncategorized > 0 && <option value="-">{tr('Ohne Kategorie ({uncategorized})', { uncategorized })}</option>}
          </select>
        </div>
        {!list.length ? (
          <p className="muted">{tr('Keine Treffer.')}</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{tr('Titel')}</th>
                  <th>{tr('Benutzername')}</th>
                  <th>{tr('Passwort')}</th>
                  {!compact && <th>{tr('Adresse')}</th>}
                  {!compact && <th>{tr('Kategorie')}</th>}
                  {!compact && <th>{tr('Passwort geändert')}</th>}
                </tr>
              </thead>
              <tbody>
                {list.map((e) => (
                  <tr key={e.id} className={`clickable ${e.id === selected ? 'selected' : ''}`} onClick={() => e.id !== selected && onOpen(e)}>
                    <td>
                      <button type="button" className="link-button cell-title">
                        {e.title}
                      </button>
                      {compact && e.url && <div className="cell-sub">{hostOf(e.url)}</div>}
                    </td>
                    <td>
                      {e.username ? (
                        <span className="secret-cell">
                          <span className="truncate">{e.username}</span>
                          <CopyButton value={() => e.username!} title={tr('Benutzername kopieren')} />
                        </span>
                      ) : (
                        <span className="muted">–</span>
                      )}
                    </td>
                    <td>
                      <span className="secret-cell">
                        <span className="muted">••••••••</span>
                        <CopyButton value={() => secretOf(e.id).then((s) => s.password)} title={tr('Passwort kopieren')} />
                      </span>
                    </td>
                    {!compact && (
                      <>
                        <td>
                          {e.url && (
                            <a href={hrefOf(e.url)} target="_blank" rel="noreferrer noopener" onClick={(ev) => ev.stopPropagation()}>
                              {hostOf(e.url)}
                            </a>
                          )}
                        </td>
                        <td>
                          <CategoryBadge category={byId.get(e.categoryId ?? '')} />
                        </td>
                        <td className="nowrap">{fmtDate(e.passwordChangedAt, false)}</td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

function EntryPanel({ entry, categories, onClose, onSaved }: { entry: Entry | null; categories: Category[]; onClose: () => void; onSaved: () => void }) {
  const can = useCan();
  const isNew = !entry;
  const readOnly = !isNew && !can('passwords', 'edit');
  const [initial] = useState({
    title: entry?.title ?? '',
    username: entry?.username ?? '',
    url: entry?.url ?? '',
    categoryId: entry?.categoryId ?? (categories.length === 1 ? categories[0].id : ''),
  });
  const [form, setForm] = useState(initial);
  /** Geheimnis: bei neuen Einträgen sofort bearbeitbar, sonst erst nach "Anzeigen" */
  const [secret, setSecret] = useState<Secret | null>(isNew ? { password: '', notes: '' } : null);
  const [show, setShow] = useState(isNew);
  const [changed, setChanged] = useState(false);
  const load = useAction();
  const save = useAction();
  const { data: log } = useApi<LogEntry[]>(entry ? `/api/passwords/${entry.id}/log` : null);

  const dirty = changed || JSON.stringify(form) !== JSON.stringify(initial);
  const close = () => {
    if (!dirty || window.confirm(tr('Änderungen verwerfen?'))) onClose();
  };

  const reveal = () =>
    load.run(async () => {
      const s = await secretOf(entry!.id);
      setSecret(s);
      setShow(true);
    });

  const setSecretField = (key: keyof Secret, value: string) => {
    setSecret((s) => ({ ...(s ?? { password: '', notes: '' }), [key]: value }));
    setChanged(true);
  };

  const submit = () =>
    save.run(async () => {
      const body = { ...form, ...(changed && secret ? secret : {}) };
      if (isNew) await api.post('/api/passwords', { ...body, password: secret?.password ?? '', notes: secret?.notes ?? '' });
      else await api.patch(`/api/passwords/${entry!.id}`, body);
      onSaved();
    });

  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value }));

  return (
    <Panel
      title={isNew ? tr('Neuer Eintrag') : entry.title}
      dirty={dirty && !save.busy}
      onClose={onClose}
      footer={
        <>
          {!isNew && can('passwords', 'delete') && (
            <ConfirmButton
              icon={Trash2}
              question={tr('„{title}“ wirklich löschen? Das Passwort lässt sich nicht wiederherstellen.', { title: entry.title })}
              onConfirm={async () => {
                await api.del(`/api/passwords/${entry.id}`);
                onSaved();
              }}
              style={{ marginRight: 'auto' }}
            />
          )}
          <Button onClick={close}>{readOnly ? tr('Schliessen') : tr('Abbrechen')}</Button>
          {!readOnly && (
            <Button variant="primary" busy={save.busy} onClick={submit} disabled={!form.title.trim()}>
              {isNew ? tr('Erstellen') : tr('Speichern')}
            </Button>
          )}
        </>
      }
    >
      <div className="stack">
        <div className="grid grid-2">
          <Field label={tr('Titel *')}>
            <input type="text" value={form.title} onChange={set('title')} readOnly={readOnly} placeholder={tr('z.B. YouTube-Konto, WLAN Saal')} autoFocus={isNew} />
          </Field>
          <Field label={tr('Kategorie')}>
            <select value={form.categoryId} onChange={set('categoryId')} disabled={readOnly}>
              <option value="">{tr('Ohne Kategorie (für alle sichtbar)')}</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.groupIds.length ? ' 🔒' : ''}
                </option>
              ))}
            </select>
          </Field>
          <Field label={tr('Benutzername / E-Mail')}>
            <div className="row" style={{ flexWrap: 'nowrap' }}>
              <input type="text" value={form.username} onChange={set('username')} readOnly={readOnly} autoComplete="off" />
              {form.username && <CopyButton value={() => form.username} title={tr('Benutzername kopieren')} />}
            </div>
          </Field>
          <Field label={tr('Passwort')}>
            {secret ? (
              <div className="row" style={{ flexWrap: 'nowrap' }}>
                <input
                  type={show ? 'text' : 'password'}
                  value={secret.password}
                  onChange={(e) => setSecretField('password', e.target.value)}
                  readOnly={readOnly}
                  autoComplete="new-password"
                  style={{ fontFamily: show ? 'ui-monospace, monospace' : undefined }}
                />
                <Button size="small" variant="ghost" icon={show ? EyeOff : Eye} title={show ? tr('Verbergen') : tr('Anzeigen')} aria-label={show ? tr('Verbergen') : tr('Anzeigen')} onClick={() => setShow(!show)} />
                <CopyButton value={() => secret.password} title={tr('Passwort kopieren')} />
                {!readOnly && (
                  <Button
                    size="small"
                    variant="ghost"
                    icon={Dices}
                    title={tr('Sicheres Passwort erzeugen')}
                    aria-label={tr('Sicheres Passwort erzeugen')}
                    onClick={() => {
                      setSecretField('password', generatePassword());
                      setShow(true);
                    }}
                  />
                )}
              </div>
            ) : (
              <div className="row" style={{ flexWrap: 'nowrap' }}>
                <input type="password" value="••••••••••" readOnly disabled />
                <Button size="small" icon={Eye} busy={load.busy} onClick={reveal}>
                  {tr('Anzeigen')}
                </Button>
              </div>
            )}
          </Field>
        </div>
        <Field label={tr('Adresse (Login-Seite)')}>
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <input type="text" value={form.url} onChange={set('url')} readOnly={readOnly} placeholder="https://…" />
            {form.url && (
              <a className="btn small icon-only ghost" href={hrefOf(form.url)} target="_blank" rel="noreferrer noopener" title={tr('Öffnen')} aria-label={tr('Öffnen')}>
                <ExternalLink size={15} />
              </a>
            )}
          </div>
        </Field>
        <Field label={tr('Notizen')} hint={secret ? tr('Werden wie das Passwort verschlüsselt gespeichert, z.B. für Wiederherstellungscodes oder PIN.') : undefined}>
          {secret ? (
            <textarea rows={4} value={secret.notes} onChange={(e) => setSecretField('notes', e.target.value)} readOnly={readOnly} />
          ) : (
            <p className="muted" style={{ margin: 0 }}>
              {tr('Verschlüsselt – mit „Anzeigen“ beim Passwort einblenden.')}
            </p>
          )}
        </Field>
        <Alert>{load.error ?? save.error}</Alert>
        {!isNew && (
          <div className="section">
            <h3>{tr('Verlauf')}</h3>
            {!log ? (
              <Spinner />
            ) : (
              <ul className="log-list">
                {log.map((l) => (
                  <li key={l.id}>
                    <span className="muted">{fmtDate(l.createdAt)}</span> {l.userName} – {ACTION_LABEL[l.action]}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </Panel>
  );
}

function AuditLog() {
  const { data, error } = useApi<LogEntry[]>('/api/passwords-log');
  if (error) return <Alert>{error.message}</Alert>;
  if (!data) return <Spinner />;
  return (
    <Card>
      <p className="muted" style={{ marginTop: 0 }}>
        {tr('Die letzten 200 Aktionen. Mehrfaches Anzeigen desselben Eintrags innert 10 Minuten wird einmal erfasst.')}
      </p>
      {!data.length ? (
        <p className="muted">{tr('Noch keine Einträge.')}</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{tr('Zeit')}</th>
                <th>{tr('Person')}</th>
                <th>{tr('Aktion')}</th>
                <th>{tr('Eintrag')}</th>
              </tr>
            </thead>
            <tbody>
              {data.map((l) => (
                <tr key={l.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>{fmtDate(l.createdAt)}</td>
                  <td>{l.userName}</td>
                  <td>{ACTION_LABEL[l.action]}</td>
                  <td>{l.title}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function CategoryModal({ data, onClose, onChanged }: { data: Overview; onClose: () => void; onChanged: () => void }) {
  const [editing, setEditing] = useState<Category | 'new' | null>(data.categories.length ? null : 'new');
  return (
    <Modal title={tr('Kategorien')} onClose={onClose}>
      {editing ? (
        <CategoryForm
          category={editing === 'new' ? null : editing}
          groups={data.groups}
          onDone={() => {
            setEditing(null);
            onChanged();
          }}
          onCancel={() => setEditing(null)}
        />
      ) : (
        <div className="stack">
          <p className="muted" style={{ margin: 0 }}>
            {tr('Kategorien ordnen die Einträge. Ist eine Kategorie auf Gruppen eingeschränkt, sehen ihre Einträge nur Mitglieder dieser Gruppen und Administratoren.')}
          </p>
          {data.categories.map((c) => (
            <div key={c.id} className="row file-row" style={{ flexWrap: 'nowrap' }}>
              <CategoryBadge category={c} />
              <span className="muted" style={{ flex: 1 }}>
                {c.count} {c.count === 1 ? tr('Eintrag') : tr('Einträge')}
                {c.groupIds.length > 0 && ` · ${tr('nur {names}', { names: c.groupIds.map((g) => data.groups.find((x) => x.id === g)?.name ?? '?').join(', ') })}`}
              </span>
              <Button size="small" onClick={() => setEditing(c)}>
                {tr('Bearbeiten')}
              </Button>
            </div>
          ))}
          <div>
            <Button icon={Plus} onClick={() => setEditing('new')}>
              {tr('Neue Kategorie')}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

function CategoryForm({ category, groups, onDone, onCancel }: { category: Category | null; groups: Overview['groups']; onDone: () => void; onCancel: () => void }) {
  const [name, setName] = useState(category?.name ?? '');
  const [color, setColor] = useState<Color>(category?.color ?? 'blue');
  const [groupIds, setGroupIds] = useState<string[]>(category?.groupIds ?? []);
  const action = useAction();
  const submit = () =>
    action.run(async () => {
      const body = { name, color, groupIds };
      if (category) await api.patch(`/api/passwords-categories/${category.id}`, body);
      else await api.post('/api/passwords-categories', body);
      onDone();
    });
  return (
    <div className="stack">
      <div className="grid grid-2">
        <Field label={tr('Name *')}>
          <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder={tr('z.B. Technik, Social Media')} autoFocus />
        </Field>
        <Field label={tr('Farbe')}>
          <select value={color} onChange={(e) => setColor(e.target.value as Color)}>
            {COLORS.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field label={tr('Wer sieht die Einträge?')} hint={tr('Keine Gruppe gewählt = alle mit dem Recht „Passwörter ansehen“.')}>
        {groups.length ? (
          <div className="stack" style={{ gap: 6 }}>
            {groups.map((g) => (
              <Checkbox key={g.id} checked={groupIds.includes(g.id)} onChange={(on) => setGroupIds((ids) => (on ? [...ids, g.id] : ids.filter((x) => x !== g.id)))} label={tr('Nur Gruppe {name}', { name: g.name })} />
            ))}
          </div>
        ) : (
          <p className="muted" style={{ margin: 0 }}>
            {tr('Es gibt noch keine Gruppen. Unter Einstellungen → Gruppen anlegen, um Kategorien einzuschränken.')}
          </p>
        )}
      </Field>
      <Alert>{action.error}</Alert>
      <div className="row">
        {category && (
          <ConfirmButton
            icon={Trash2}
            question={tr('Kategorie „{name}“ löschen?', { name: category.name })}
            onConfirm={() =>
              action.run(async () => {
                await api.del(`/api/passwords-categories/${category.id}`);
                onDone();
              })
            }
            style={{ marginRight: 'auto' }}
          />
        )}
        <Button onClick={onCancel}>{tr('Zurück')}</Button>
        <Button variant="primary" busy={action.busy} disabled={!name.trim()} onClick={submit}>
          {tr('Speichern')}
        </Button>
      </div>
    </div>
  );
}

import { locale, tr } from '../../lib/i18n';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Alert, Button, Checkbox, ConfirmButton, Field, Modal, Spinner } from '../../components/ui';
import { api, useAction, useApi } from '../../lib/api';
import { fmtDate } from '../../lib/format';
import { Thumb, type Article } from '../material/shared';
import { flatten, type WikiOverview, type WikiPageDetail, type WikiPageInfo, type WikiSpace } from './types';
import { WikiContent } from './WikiContent';

/** Bereich und übergeordnete Seite wählen */
function PlaceFields({ data, spaceId, parentId, exclude, onChange }: { data: WikiOverview; spaceId: string; parentId: string | null; exclude?: string; onChange: (spaceId: string, parentId: string | null) => void }) {
  const options: { page: WikiPageInfo; depth: number }[] = [];
  let skip: number | null = null;
  for (const entry of flatten(data.pages, spaceId)) {
    // Die Seite selbst und ihre Unterseiten kommen nicht als Ziel in Frage
    if (skip !== null && entry.depth > skip) continue;
    skip = entry.page.id === exclude ? entry.depth : null;
    if (skip === null) options.push(entry);
  }
  return (
    <div className="grid grid-2">
      <Field label={tr('Bereich')}>
        <select value={spaceId} onChange={(e) => onChange(e.target.value, null)}>
          {data.spaces.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label={tr('Übergeordnete Seite')}>
        <select value={parentId ?? ''} onChange={(e) => onChange(spaceId, e.target.value || null)}>
          <option value="">{tr('Keine (oberste Ebene)')}</option>
          {options.map(({ page, depth }) => (
            <option key={page.id} value={page.id}>
              {'   '.repeat(depth)}
              {page.title}
            </option>
          ))}
        </select>
      </Field>
    </div>
  );
}

export function NewPageModal({ data, spaceId: initialSpace, parentId: initialParent, onClose, onCreated }: { data: WikiOverview; spaceId: string; parentId: string | null; onClose: () => void; onCreated: (id: string) => void }) {
  const [title, setTitle] = useState('');
  const [place, setPlace] = useState({ spaceId: initialSpace, parentId: initialParent });
  const create = useAction();
  const submit = async () => {
    const page = await create.run(() => api.post<WikiPageDetail>('/api/wiki/pages', { ...place, title }));
    if (page) onCreated(page.id);
  };
  return (
    <Modal
      title={tr('Neue Seite')}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{tr('Abbrechen')}</Button>
          <Button variant="primary" busy={create.busy} disabled={create.busy || !title.trim()} onClick={submit}>
            {tr('Erstellen und schreiben')}
          </Button>
        </>
      }
    >
      <Alert>{create.error}</Alert>
      <Field label={tr('Titel')}>
        <input type="text" value={title} autoFocus onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && title.trim() && !create.busy && void submit()} placeholder={tr('z.B. Mischpult einschalten')} />
      </Field>
      <PlaceFields data={data} {...place} onChange={(spaceId, parentId) => setPlace({ spaceId, parentId })} />
    </Modal>
  );
}

export function MoveModal({ data, page, onClose, onMoved }: { data: WikiOverview; page: WikiPageInfo; onClose: () => void; onMoved: () => void }) {
  const siblings = (spaceId: string, parentId: string | null) => data.pages.filter((p) => p.spaceId === spaceId && p.parentId === parentId && p.id !== page.id);
  const before = data.pages.filter((p) => p.spaceId === page.spaceId && p.parentId === page.parentId);
  const [place, setPlace] = useState({ spaceId: page.spaceId, parentId: page.parentId });
  const [afterId, setAfterId] = useState<string | null>(before[before.findIndex((p) => p.id === page.id) - 1]?.id ?? null);
  const move = useAction();
  return (
    <Modal
      title={tr('„{title}“ verschieben', { title: page.title })}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{tr('Abbrechen')}</Button>
          <Button
            variant="primary"
            busy={move.busy}
            onClick={() =>
              void move.run(async () => {
                await api.post(`/api/wiki/pages/${page.id}/move`, { ...place, afterId });
                onMoved();
              })
            }
          >
            {tr('Verschieben')}
          </Button>
        </>
      }
    >
      <Alert>{move.error}</Alert>
      <PlaceFields
        data={data}
        {...place}
        exclude={page.id}
        onChange={(spaceId, parentId) => {
          setPlace({ spaceId, parentId });
          setAfterId(siblings(spaceId, parentId).at(-1)?.id ?? null);
        }}
      />
      <Field label={tr('Reihenfolge')} hint={tr('Unterseiten werden mitverschoben.')}>
        <select value={afterId ?? ''} onChange={(e) => setAfterId(e.target.value || null)}>
          <option value="">{tr('Zuoberst')}</option>
          {siblings(place.spaceId, place.parentId).map((p) => (
            <option key={p.id} value={p.id}>
              {tr('Nach „{title}“', { title: p.title })}
            </option>
          ))}
        </select>
      </Field>
    </Modal>
  );
}

interface Revision {
  version: number;
  title: string;
  userName: string;
  createdAt: string;
}

export function HistoryModal({ page, canRestore, onClose, onRestored }: { page: WikiPageDetail; canRestore: boolean; onClose: () => void; onRestored: () => void }) {
  const { data, error } = useApi<Revision[]>(`/api/wiki/pages/${page.id}/revisions`);
  const [version, setVersion] = useState(page.version);
  const { data: shown, error: shownError } = useApi<Revision & { content: string }>(`/api/wiki/pages/${page.id}/revisions/${version}`);
  const restore = useAction();
  return (
    <Modal
      title={tr('Verlauf: {title}', { title: page.title })}
      onClose={onClose}
      wide
      footer={
        <>
          <Button onClick={onClose}>{tr('Schliessen')}</Button>
          {canRestore && version !== page.version && (
            <Button
              variant="primary"
              busy={restore.busy}
              onClick={() =>
                void restore.run(async () => {
                  await api.post(`/api/wiki/pages/${page.id}/revisions/${version}/restore`);
                  onRestored();
                })
              }
            >
              {tr('Diese Fassung wiederherstellen')}
            </Button>
          )}
        </>
      }
    >
      <Alert>{error?.message ?? shownError?.message ?? restore.error}</Alert>
      <div className="history">
        <div className="history-list">
          {!data && !error && <Spinner />}
          {data?.map((r) => (
            <button key={r.version} type="button" className={`history-item ${r.version === version ? 'active' : ''}`} aria-pressed={r.version === version} onClick={() => setVersion(r.version)}>
              <b>{r.version === page.version ? tr('Aktuelle Fassung') : fmtDate(r.createdAt)}</b>
              <small className="muted">
                {r.version === page.version && `${fmtDate(r.createdAt)} · `}
                {r.userName}
              </small>
            </button>
          ))}
        </div>
        <div className="history-preview">
          {shown?.version === version ? (
            <>
              {shown.title !== page.title && <h2>{shown.title}</h2>}
              {shown.content.trim() ? <WikiContent content={shown.content} /> : <p className="muted">{tr('Leere Seite')}</p>}
            </>
          ) : (
            !shownError && <Spinner />
          )}
        </div>
      </div>
    </Modal>
  );
}

/** Material-Artikel wählen, zu denen die Seite gehört */
export function ArticlesModal({ page, onClose, onSaved }: { page: WikiPageDetail; onClose: () => void; onSaved: () => void }) {
  const { data, error } = useApi<Article[]>('/api/material/articles');
  const [ids, setIds] = useState(() => page.articles.map((a) => a.id));
  const [query, setQuery] = useState('');
  const save = useAction();
  const q = query.trim().toLowerCase();
  const list = (data ?? [])
    .filter((a) => ids.includes(a.id) || a.status !== 'retired')
    .filter((a) => [a.name, a.brand, a.model, a.category].some((v) => v?.toLowerCase().includes(q)))
    .sort((a, b) => a.name.localeCompare(b.name, locale()));
  return (
    <Modal
      title={tr('Material verknüpfen')}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{tr('Abbrechen')}</Button>
          <Button
            variant="primary"
            busy={save.busy}
            onClick={() =>
              void save.run(async () => {
                await api.put(`/api/wiki/pages/${page.id}/articles`, { articleIds: ids });
                onSaved();
              })
            }
          >
            {tr('Speichern')}
          </Button>
        </>
      }
    >
      <Alert>{error?.message ?? save.error}</Alert>
      <p className="muted">{tr('Beim Artikel erscheint dann ein Link auf diese Seite.')}</p>
      <input type="search" placeholder={tr('Artikel suchen')} aria-label={tr('Artikel suchen')} value={query} autoFocus onChange={(e) => setQuery(e.target.value)} />
      {!data && !error && <Spinner />}
      <div className="stack" style={{ gap: 8, maxHeight: 340, overflow: 'auto' }}>
        {list.map((a) => (
          <Checkbox
            key={a.id}
            checked={ids.includes(a.id)}
            onChange={(on) => setIds((v) => (on ? [...v, a.id] : v.filter((x) => x !== a.id)))}
            label={
              <>
                <Thumb url={a.imageUrl} small /> {a.name}
              </>
            }
          />
        ))}
        {data && !list.length && <p className="muted">{tr('Nichts gefunden.')}</p>}
      </div>
    </Modal>
  );
}

export function SpaceModal({ space, data, onClose, onSaved }: { space: WikiSpace | null; data: WikiOverview; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(space?.name ?? '');
  const [groupIds, setGroupIds] = useState(space?.groupIds ?? []);
  const save = useAction();
  const submit = () =>
    void save.run(async () => {
      if (space) await api.put(`/api/wiki/spaces/${space.id}`, { name, groupIds });
      else await api.post('/api/wiki/spaces', { name, groupIds });
      onSaved();
    });
  return (
    <Modal
      title={space ? tr('Bereich „{name}“', { name: space.name }) : tr('Neuer Bereich')}
      onClose={onClose}
      footer={
        <>
          {space && (
            <ConfirmButton
              icon={Trash2}
              question={tr('Bereich „{name}“ löschen?', { name: space.name })}
              style={{ marginRight: 'auto' }}
              onConfirm={() =>
                save
                  .run(async () => {
                    await api.del(`/api/wiki/spaces/${space.id}`);
                    onSaved();
                  })
                  .then(() => undefined)
              }
            />
          )}
          <Button onClick={onClose}>{tr('Abbrechen')}</Button>
          <Button variant="primary" busy={save.busy} disabled={save.busy || !name.trim()} onClick={submit}>
            {tr('Speichern')}
          </Button>
        </>
      }
    >
      <Alert>{save.error}</Alert>
      <Field label={tr('Name')}>
        <input type="text" value={name} autoFocus onChange={(e) => setName(e.target.value)} placeholder={tr('z.B. Technik, Kinderdienst')} />
      </Field>
      <Field label={tr('Wer sieht den Bereich?')} hint={tr('Keine Gruppe gewählt = alle mit dem Recht „Wiki ansehen“. Administratoren sehen immer alles.')}>
        {data.groups.length ? (
          <div className="stack" style={{ gap: 6 }}>
            {data.groups.map((g) => (
              <Checkbox key={g.id} checked={groupIds.includes(g.id)} onChange={(on) => setGroupIds((v) => (on ? [...v, g.id] : v.filter((x) => x !== g.id)))} label={tr('Nur Gruppe {name}', { name: g.name })} />
            ))}
          </div>
        ) : (
          <p className="muted" style={{ margin: 0 }}>
            {tr('Es gibt noch keine Gruppen. Unter Einstellungen → Gruppen anlegen, um Bereiche einzuschränken.')}
          </p>
        )}
      </Field>
    </Modal>
  );
}

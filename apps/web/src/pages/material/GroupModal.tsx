import { tr } from '../../lib/i18n';
import { Boxes, Plus, Search, X } from 'lucide-react';
import { useState } from 'react';
import { Alert, Badge, Button, ConfirmButton, Field, Spinner } from '../../components/ui';
import { Panel } from '../../components/Workspace';
import { confirmLeave } from '../../lib/unsaved';
import { api, useAction } from '../../lib/api';
import { useCan } from '../../lib/auth';
import { ImagePicker } from './ImagePicker';
import { ARTICLE_STATUS, byName, CategoryFields, Disclosure, Thumb, totals, type Article, type ArticleGroup } from './shared';

/** Baugruppe bearbeiten: Angaben und zugehörige Artikel */
export function GroupModal({
  id,
  groups,
  articles,
  onOpen,
  onClose,
  onSaved,
  onDeleted,
}: {
  id: string | null;
  groups: ArticleGroup[];
  articles: Article[];
  onOpen: (id: string) => void;
  onClose: () => void;
  onSaved: (id: string) => void;
  onDeleted: () => void;
}) {
  const can = useCan();
  const group = groups.find((g) => g.id === id);
  const [initial] = useState({ name: group?.name ?? '', category: group?.category ?? '', subcategory: group?.subcategory ?? '', description: group?.description ?? '' });
  const [form, setForm] = useState(initial);
  const [memberIds, setMemberIds] = useState<string[]>(() => articles.filter((a) => id && a.groupId === id).map((a) => a.id));
  /** Anzahl je Artikel in der Baugruppe (Eingabe, gespeichert mit der Baugruppe) */
  const [quantities, setQuantities] = useState<Record<string, string>>(() => Object.fromEntries(articles.map((a) => [a.id, String(a.quantity)])));
  /** Neues Bild bzw. entfernt (null), undefined = unverändert; gespeichert mit der Baugruppe */
  const [image, setImage] = useState<Blob | null | undefined>(undefined);
  const [imageBusy, setImageBusy] = useState(false);
  const save = useAction();
  const editable = id ? can('material', 'edit') : can('material', 'create');
  const members = articles.filter((a) => memberIds.includes(a.id)).sort(byName);
  const groupName = (gid: string | null) => groups.find((g) => g.id === gid)?.name;
  /** Hinzufügen: Artikel ohne Baugruppe zuerst, Artikel anderer Baugruppen werden verschoben */
  const candidates = articles.filter((a) => !memberIds.includes(a.id)).sort((a, b) => Number(Boolean(a.groupId)) - Number(Boolean(b.groupId)) || byName(a, b));
  const changed =
    image !== undefined ||
    memberIds.length !== articles.filter((a) => id && a.groupId === id).length ||
    memberIds.some((m) => articles.find((a) => a.id === m)?.groupId !== id) ||
    members.some((m) => !m.purchases.length && quantities[m.id] !== String(m.quantity));

  const dirty = editable && (changed || JSON.stringify(form) !== JSON.stringify(initial));
  const close = () => {
    if (!dirty || window.confirm(tr('Änderungen verwerfen?'))) onClose();
  };

  const add = (a: Article) => {
    setMemberIds((ids) => [...ids, a.id]);
    // Baugruppe ohne Kategorie: die des ersten Artikels vorschlagen
    setForm((f) => (f.category.trim() ? f : { ...f, category: a.category ?? '', subcategory: a.subcategory ?? '' }));
  };

  const submit = async (then?: (id: string) => void) => {
    const body = {
      ...form,
      subcategory: form.category.trim() ? form.subcategory : null,
      articleIds: memberIds,
      // Anzahl nur bei Artikeln ohne Käufe (sonst ergibt sie sich aus den Käufen)
      quantities: Object.fromEntries(
        memberIds.filter((m) => !articles.find((a) => a.id === m)?.purchases.length).map((m) => [m, Math.max(0, Math.round(Number(quantities[m]) || 0))]),
      ),
    };
    const res = await save.run(() => (id ? api.patch<ArticleGroup>(`/api/material/groups/${id}`, body) : api.post<ArticleGroup>('/api/material/groups', body)));
    if (!res) return;
    // Die Baugruppe ist schon gespeichert: ein Fehler beim Bild darf sie nicht ein zweites Mal anlegen
    const imageUrl = `/api/material/groups/${res.id}/image`;
    try {
      if (image) await api.upload(imageUrl, image);
      else if (image === null && group?.imageUrl) await api.del(imageUrl);
    } catch (e) {
      window.alert(tr('Die Baugruppe ist gespeichert, aber das Bild nicht: {error}', { error: (e as Error).message }));
    }
    if (then) return then(res.id);
    onSaved(res.id);
    if (id) onClose();
  };

  if (id && !group)
    return (
      <Panel title={tr('Baugruppe')} onClose={onClose}>
        {groups.length ? <Alert>{tr('Diese Baugruppe gibt es nicht mehr.')}</Alert> : <Spinner />}
      </Panel>
    );

  return (
    <Panel
      title={id ? form.name || tr('Baugruppe') : tr('Neue Baugruppe')}
      dirty={dirty}
      onClose={onClose}
      wide
      footer={
        <div className="row between" style={{ width: '100%' }}>
          <div>
            {id && can('material', 'delete') && (
              <ConfirmButton question={tr('Baugruppe auflösen? Die Artikel bleiben erhalten und erscheinen wieder einzeln.')} onConfirm={async () => (await api.del(`/api/material/groups/${id}`), onDeleted())}>
                {tr('Auflösen')}
              </ConfirmButton>
            )}
          </div>
          <div className="row">
            <Button onClick={close}>{editable ? tr('Abbrechen') : tr('Schliessen')}</Button>
            {editable && (
              <Button variant="primary" busy={save.busy} disabled={save.busy || imageBusy || !form.name.trim()} onClick={() => void submit()}>
                {id ? tr('Speichern') : tr('Erstellen')}
              </Button>
            )}
          </div>
        </div>
      }
    >
      <div className="stack">
        {!id && <p className="muted">{tr('Fasst Artikel zusammen, die gemeinsam verwendet werden, z.B. eine Stagebox in ihrem Case.')}</p>}
        <Alert>{save.error}</Alert>
        <div className="article-head">
          <ImagePicker
            url={image === null ? null : (group?.imageUrl ?? null)}
            file={image ?? null}
            busy={imageBusy}
            onBusy={setImageBusy}
            icon={Boxes}
            editable={editable && can('material', 'edit')}
            onFile={setImage}
            onRemove={() => setImage(null)}
          />
          <div className="stack" style={{ flex: 1, width: '100%' }}>
            <Field label={tr('Name *')}>
              <input type="text" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} disabled={!editable} placeholder={tr('z.B. DL32 Stagebox im Case')} autoFocus={!id} />
            </Field>
            <div className="grid grid-2">
              <CategoryFields
                category={form.category}
                subcategory={form.subcategory}
                onChange={(category, subcategory) => setForm((f) => ({ ...f, category, subcategory }))}
                articles={articles}
                groups={groups}
                disabled={!editable}
              />
            </div>
          </div>
        </div>

        <div className="section">
          <div className="row between">
            <h3>{tr('Artikel in dieser Baugruppe')}</h3>
            {editable && can('material', 'create') && (
              <Button
                size="small"
                icon={Plus}
                busy={save.busy}
                onClick={() => (id && !changed ? onOpen(`new:${id}`) : void submit((gid) => onOpen(`new:${gid}`)))}
                disabled={save.busy || imageBusy || !form.name.trim()}
                title={form.name.trim() ? undefined : tr('Zuerst einen Namen eingeben')}
              >
                {tr('Neuer Artikel')}
              </Button>
            )}
          </div>
          {members.length === 0 ? (
            <p className="muted">{tr('Noch keine Artikel. Vorhandene unten auswählen oder mit „Neuer Artikel“ direkt in dieser Baugruppe erfassen.')}</p>
          ) : (
            <div className="stack" style={{ gap: 6 }}>
              {members.map((p) => (
                <div key={p.id} className="row between file-row" style={{ flexWrap: 'nowrap' }}>
                  <button className="link-button row" style={{ gap: 10, textAlign: 'left' }} onClick={() => confirmLeave() && onOpen(p.id)}>
                    <Thumb url={p.imageUrl} small />
                    <span>
                      <span className="cell-title">{p.name}</span>
                      <span className="cell-sub" style={{ display: 'block' }}>
                        {[[p.brand, p.model].filter(Boolean).join(' '), p.groupId && p.groupId !== id && tr('wird aus „{groupId}“ verschoben', { groupId: groupName(p.groupId) })].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                  </button>
                  <div className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
                    {p.status !== 'ok' && <Badge color={ARTICLE_STATUS[p.status].color}>{ARTICLE_STATUS[p.status].label}</Badge>}
                    <label className="row" style={{ gap: 4, flexWrap: 'nowrap' }} title={tr('Anzahl in der Baugruppe')}>
                      <span className="muted">×</span>
                      <input
                        type="number"
                        min={0}
                        className="qty-input"
                        aria-label={tr('Anzahl {name}', { name: p.name })}
                        value={p.purchases.length ? String(p.quantity) : (quantities[p.id] ?? String(p.quantity))}
                        onChange={(e) => setQuantities((q) => ({ ...q, [p.id]: e.target.value }))}
                        disabled={!editable || p.purchases.length > 0}
                        title={p.purchases.length ? tr('Ergibt sich aus den Käufen (im Artikel ändern)') : undefined}
                      />
                    </label>
                    <small className="muted" style={{ whiteSpace: 'nowrap', minWidth: 90, textAlign: 'right' }} title={tr('Kaufwert (alle Käufe)')}>
                      {totals([p]) || '–'}
                    </small>
                    {editable && (
                      <Button size="small" variant="ghost" icon={X} title={tr('Aus der Baugruppe entfernen')} aria-label={tr('Entfernen')} onClick={() => setMemberIds((ids) => ids.filter((m) => m !== p.id))} />
                    )}
                  </div>
                </div>
              ))}
              <small className="muted">{tr('Kaufwert gesamt: {text}', { text: totals(members) || '–' })}</small>
            </div>
          )}
          {editable && candidates.length > 0 && <MemberPicker candidates={candidates} groupName={groupName} onAdd={add} />}
          {editable && changed && id && <small className="muted">{tr('Änderungen an den Artikeln werden mit „Speichern“ übernommen.')}</small>}
        </div>
        <Disclosure title={tr('Beschreibung')} summary={form.description || tr('leer')}>
          <textarea className="prose" aria-label={tr('Beschreibung')} rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} disabled={!editable} />
        </Disclosure>
      </div>
    </Panel>
  );
}

/** Artikel suchen und zur Baugruppe hinzufügen */
function MemberPicker({ candidates, groupName, onAdd }: { candidates: Article[]; groupName: (id: string | null) => string | undefined; onAdd: (a: Article) => void }) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const q = query.trim().toLowerCase();
  const list = candidates.filter((a) => [a.name, a.brand, a.model, a.category, a.inventoryNumber].some((v) => v?.toLowerCase().includes(q)));
  return (
    <div onFocus={() => setOpen(true)}>
      <div className="search-field">
        <Search size={16} />
        <input type="search" placeholder={tr('Vorhandenen Artikel suchen und hinzufügen')} aria-label={tr('Artikel hinzufügen')} value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      {(open || q) && (
        <div className="picker-list">
          {list.map((a) => (
            <button
              key={a.id}
              type="button"
              className="picker-item"
              onClick={() => {
                onAdd(a);
                setQuery('');
              }}
            >
              <Plus size={15} />
              <span className="cell-title">{a.name}</span>
              <small className="muted">{a.groupId ? tr('aus „{groupId}“ verschieben', { groupId: groupName(a.groupId) }) : [a.category, a.subcategory].filter(Boolean).join(' › ')}</small>
            </button>
          ))}
          {!list.length && <p className="muted">{tr('Nichts gefunden.')}</p>}
        </div>
      )}
    </div>
  );
}

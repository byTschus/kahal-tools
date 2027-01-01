import { tr } from '../../lib/i18n';
import { useState } from 'react';
import { Alert, Button, Field, Modal } from '../../components/ui';
import { api, useAction } from '../../lib/api';
import { useCan } from '../../lib/auth';
import { ARTICLE_STATUS, byName, CategoryFields, type Article, type ArticleGroup } from './shared';

const KEEP = '__keep';
const NEW = '__new';

/** Mehrere Artikel auf einmal ändern; nur ausgefüllte Felder werden gesetzt */
export function BulkModal({
  articles,
  allArticles,
  groups,
  onClose,
  onChanged,
  onDone,
}: {
  articles: Article[];
  allArticles: Article[];
  groups: ArticleGroup[];
  onClose: () => void;
  /** Liste neu laden (auch wenn erst ein Teil geändert ist) */
  onChanged: () => void;
  onDone: () => void;
}) {
  const can = useCan();
  const [category, setCategory] = useState('');
  const [subcategory, setSubcategory] = useState('');
  const [status, setStatus] = useState(KEEP);
  const [group, setGroup] = useState(KEEP);
  const [groupName, setGroupName] = useState('');
  const save = useAction();
  const nothing = !category.trim() && status === KEEP && group === KEEP;

  const submit = async () => {
    const ok = await save.run(async () => {
      const body: Record<string, unknown> = {};
      if (category.trim()) Object.assign(body, { category, subcategory });
      if (status !== KEEP) body.status = status;
      if (group !== KEEP && group !== NEW) body.groupId = group || null;
      if (Object.keys(body).length) for (const a of articles) await api.patch(`/api/material/articles/${a.id}`, body);
      // Zuletzt, damit ein zweiter Versuch nach einem Fehler keine doppelte Baugruppe anlegt
      if (group === NEW) {
        const from = category.trim() ? { category, subcategory } : { category: articles[0]?.category, subcategory: articles[0]?.subcategory };
        await api.post('/api/material/groups', { name: groupName, ...from, articleIds: articles.map((a) => a.id) });
      }
      return true;
    });
    onChanged();
    if (ok) onDone();
  };

  return (
    <Modal
      title={tr('{n} Artikel gemeinsam ändern', { n: articles.length })}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{tr('Abbrechen')}</Button>
          <Button variant="primary" busy={save.busy} disabled={nothing || (group === NEW && !groupName.trim())} onClick={submit}>
            {tr('Ändern')}
          </Button>
        </>
      }
    >
      <Alert>{save.error}</Alert>
      <p className="muted">{tr('Leere Felder bleiben bei allen Artikeln, wie sie sind.')}</p>
      <div className="grid grid-2">
        <CategoryFields
          category={category}
          subcategory={subcategory}
          onChange={(c, s) => {
            setCategory(c);
            setSubcategory(s);
          }}
          articles={allArticles}
          groups={groups}
          disabled={false}
        />
        <Field label={tr('Status')}>
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value={KEEP}>{tr('Nicht ändern')}</option>
            {Object.entries(ARTICLE_STATUS).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label={tr('Baugruppe')}>
          <select value={group} onChange={(e) => setGroup(e.target.value)}>
            <option value={KEEP}>{tr('Nicht ändern')}</option>
            {can('material', 'create') && <option value={NEW}>{tr('Neue Baugruppe …')}</option>}
            <option value="">{tr('Aus Baugruppe entfernen')}</option>
            {[...groups].sort(byName).map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {group === NEW && (
        <Field label={tr('Name der neuen Baugruppe')}>
          <input type="text" value={groupName} onChange={(e) => setGroupName(e.target.value)} autoFocus placeholder="z.B. Funkmikrofon-Set 1" />
        </Field>
      )}
    </Modal>
  );
}

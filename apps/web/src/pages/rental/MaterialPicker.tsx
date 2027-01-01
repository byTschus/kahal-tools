import { tr } from '../../lib/i18n';
import { Boxes, Plus, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { fold } from '../../components/SuggestInput';
import { Button, Card } from '../../components/ui';
import { ARTICLE_STATUS, categoryTree, Thumb } from '../material/shared';
import { chf, type Catalog, type CatalogArticle } from './shared';

/** Material zusammenklicken: jeder Klick legt ein Stück auf die Liste, bei Baugruppen den ganzen Inhalt */
export function MaterialPicker({ catalog, free, tentative, inList, onAdd }: {
  catalog: Catalog;
  /** Im Zeitraum nicht definitiv vermietete Anzahl */
  free: (a: CatalogArticle) => number;
  /** In anderen Offerten vorgesehene Anzahl */
  tentative: (a: CatalogArticle) => number;
  inList: Map<string, number>;
  onAdd: (articles: { article: CatalogArticle; quantity: number }[]) => void;
}) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const categories = useMemo(() => categoryTree(catalog.articles).map(([c]) => c), [catalog]);
  const words = fold(query).split(/\s+/).filter(Boolean);
  const matches = (...texts: (string | null | undefined)[]) => {
    const text = fold(texts.filter(Boolean).join(' '));
    return words.every((w) => text.includes(w));
  };
  const articles = catalog.articles.filter((a) => (!category || (a.category ?? '') === category) && matches(a.name, a.brand, a.model, a.category, a.subcategory));
  const groups = catalog.groups
    .map((g) => ({ ...g, members: catalog.articles.filter((a) => a.groupId === g.id) }))
    .filter((g) => g.members.length && (!category || g.members.some((a) => a.category === category)) && matches(g.name));

  return (
    <Card title={tr('Material hinzufügen')}>
      <div className="rental-search">
        <div className="search">
          <Search size={15} />
          <input type="search" value={query} placeholder={tr('Suchen …')} aria-label={tr('Material suchen')} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <select value={category} aria-label={tr('Kategorie')} onChange={(e) => setCategory(e.target.value)}>
          <option value="">{tr('Alle Kategorien')}</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>
      <div className="rental-picker">
        {groups.map((g) => (
          <button key={g.id} type="button" className="rental-pick" onClick={() => onAdd(g.members.map((article) => ({ article, quantity: Math.max(1, article.quantity) })))}>
            <Thumb url={null} icon={Boxes} small />
            <span className="rental-pick-text">
              <b>{g.name}</b>
              <small>{tr('Baugruppe · {n} Artikel', { n: g.members.length })}</small>
            </span>
            <Plus size={16} />
          </button>
        ))}
        {articles.map((a) => {
          const left = free(a) - (inList.get(a.id) ?? 0);
          const offered = tentative(a);
          return (
            <button key={a.id} type="button" className={`rental-pick ${left <= 0 ? 'none' : ''}`} onClick={() => onAdd([{ article: a, quantity: 1 }])}>
              <Thumb url={a.imageUrl} small />
              <span className="rental-pick-text">
                <b>{a.name}</b>
                <small>
                  <span className={left <= 0 ? 'danger-text' : undefined}>
                    {left <= 0 ? tr('Keines mehr frei') : tr('{left} von {quantity} frei', { left, quantity: a.quantity })}
                  </span>
                  {offered > 0 && ` ${tr('· {offered} in Offerten', { offered })}`}
                  {a.status !== 'ok' && <span className="danger-text"> · {ARTICLE_STATUS[a.status].label}</span>}
                </small>
              </span>
              <span className="rental-pick-price">{a.price == null ? tr('kein Preis') : chf(a.price)}</span>
              {inList.has(a.id) ? <span className="rental-pick-count">{inList.get(a.id)}</span> : <Plus size={16} />}
            </button>
          );
        })}
        {!articles.length && !groups.length && (
          <div className="stack" style={{ padding: 14 }}>
            <span className="muted">{catalog.articles.length ? tr('Nichts gefunden.') : tr('Noch kein Material erfasst.')}</span>
            {(query || category) && (
              <div>
                <Button size="small" onClick={() => (setQuery(''), setCategory(''))}>
                  {tr('Suche zurücksetzen')}
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}

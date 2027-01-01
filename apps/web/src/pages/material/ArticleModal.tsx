import { tr } from '../../lib/i18n';
import { BookOpen, Boxes, ExternalLink, Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Button, ConfirmButton, Spinner, Tabs } from '../../components/ui';
import { Panel } from '../../components/Workspace';
import { api, useAction, useApi } from '../../lib/api';
import { useCan } from '../../lib/auth';
import { PurchaseReceipts } from './ArticleFiles';
import { ArticleForm } from './ArticleForm';
import { ReportsSection } from './Reports';
import { today } from '../../lib/rental';
import { chf, period, type CalendarRental } from '../rental/shared';
import { ARTICLE_STATUS, dateOnly, imageSrc, lastPurchaseOf, totals, type Article, type ArticleDetail, type ArticleGroup } from './shared';

/** Artikel: zuerst die Übersicht, bearbeitet wird erst auf Knopfdruck */
export function ArticleModal({
  id,
  initialGroupId,
  initialMode = 'view',
  articles,
  groups,
  onOpen,
  onClose,
  onChanged,
  onDeleted,
}: {
  id: string | null;
  /** Neuer Artikel direkt in einer Baugruppe */
  initialGroupId: string | null;
  /** Gleich im Formular für einen weiteren Kauf öffnen */
  initialMode?: 'view' | 'purchase';
  articles: Article[];
  groups: ArticleGroup[];
  onOpen: (id: string) => void;
  onClose: () => void;
  /** Liste neu laden */
  onChanged: () => void;
  onDeleted: () => void;
}) {
  const { data: detail, reload, error } = useApi<ArticleDetail>(id ? `/api/material/articles/${id}` : null);
  const [mode, setMode] = useState<'view' | 'edit' | 'purchase'>(initialMode);
  const shared = { articles, groups, onOpen, onChanged, onOpenPurchase: (articleId: string) => onOpen(`purchase:${articleId}`) };

  if (!id) return <ArticleForm {...shared} article={null} initialGroupId={initialGroupId} onClose={onClose} onSaved={onOpen} />;
  if (!detail)
    return (
      <Panel title={tr('Artikel')} onClose={onClose} wide>
        {error ? <Alert>{error.message}</Alert> : <Spinner />}
      </Panel>
    );
  if (mode !== 'view')
    return (
      <ArticleForm
        {...shared}
        article={detail}
        addPurchase={mode === 'purchase'}
        initialGroupId={null}
        onClose={() => setMode('view')}
        onSaved={() => {
          void reload();
          setMode('view');
        }}
      />
    );
  return (
    <ArticleView
      article={detail}
      group={groups.find((g) => g.id === detail.groupId)}
      onOpen={onOpen}
      onClose={onClose}
      onEdit={() => setMode('edit')}
      onAddPurchase={() => setMode('purchase')}
      onChanged={() => {
        void reload();
        onChanged();
      }}
      onDeleted={onDeleted}
    />
  );
}

type Tab = 'info' | 'purchases' | 'reports';

function ArticleView({
  article: a,
  group,
  onOpen,
  onClose,
  onEdit,
  onAddPurchase,
  onChanged,
  onDeleted,
}: {
  article: ArticleDetail;
  group: ArticleGroup | undefined;
  onOpen: (id: string) => void;
  onClose: () => void;
  onEdit: () => void;
  onAddPurchase: () => void;
  onChanged: () => void;
  onDeleted: () => void;
}) {
  const can = useCan();
  const [tab, setTab] = useState<Tab>('info');
  const status = useAction();
  const editable = can('material', 'edit');
  const open = a.reports.filter((r) => r.status !== 'resolved').length;
  const lastPurchase = lastPurchaseOf(a);
  const from = today();
  const { data: rentals } = useApi<CalendarRental[]>(`/api/rental/calendar?article=${a.id}&from=${from}&to=${Number(from.slice(0, 4)) + 1}${from.slice(4).replace('-02-29', '-02-28')}`);
  const count = (n: number) => (n ? ` (${n})` : '');
  /** Nur ausgefüllte Angaben zeigen */
  const facts = [
    [tr('Anzahl'), String(a.quantity)],
    [tr('Kaufwert'), totals([a])],
    [tr('Letzter Kauf'), lastPurchase && dateOnly(lastPurchase)],
    [tr('Inventar-Nr.'), a.inventoryNumber],
    [tr('Mietpreis'), a.rentalPrice != null && `CHF ${chf(a.rentalPrice)}`],
    [tr('Kategorie'), [a.category, a.subcategory].filter(Boolean).join(' › ')],
  ].filter((f): f is [string, string] => Boolean(f[1]));

  return (
    <Panel
      title={a.name}
      onClose={onClose}
      wide
      footer={
        <div className="row between" style={{ width: '100%' }}>
          <div>
            {can('material', 'delete') && (
              <ConfirmButton
                question={tr('Artikel mit Meldungen löschen? Quittungen, die zu keinem anderen Artikel gehören, werden ebenfalls gelöscht.')}
                onConfirm={async () => (await api.del(`/api/material/articles/${a.id}`), onDeleted())}
              >
                {tr('Löschen')}
              </ConfirmButton>
            )}
          </div>
          <div className="row">
            <Button onClick={onClose}>{tr('Schliessen')}</Button>
            {editable && (
              <Button variant="primary" icon={Pencil} onClick={onEdit}>
                {tr('Bearbeiten')}
              </Button>
            )}
          </div>
        </div>
      }
    >
      <div className="article-head">
        {a.imageUrl && <img className="article-image" src={imageSrc(a.imageUrl)} alt="" />}
        <div className="stack" style={{ flex: 1, minWidth: 0, width: '100%' }}>
          <div className="row between">
            <span className="muted">{[a.brand, a.model].filter(Boolean).join(' · ')}</span>
            <select
              className="status-select"
              aria-label={tr('Status')}
              value={a.status}
              disabled={!editable || status.busy}
              onChange={(e) =>
                void status.run(async () => {
                  await api.patch(`/api/material/articles/${a.id}`, { status: e.target.value });
                  onChanged();
                })
              }
            >
              {Object.entries(ARTICLE_STATUS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
          </div>
          <dl className="facts">
            {facts.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
            {group && (
              <div>
                <dt>{tr('Baugruppe')}</dt>
                <dd>
                  <button type="button" className="link-button accent-text" onClick={() => onOpen(`group:${group.id}`)}>
                    <Boxes size={14} /> {group.name}
                  </button>
                </dd>
              </div>
            )}
          </dl>
        </div>
      </div>
      <Alert>{status.error}</Alert>
      {rentals && rentals.length > 0 && (
        <Alert kind="info">
          {rentals.slice(0, 4).map((r) => (
            <div key={r.id}>
              <b>{period(r.startDate, r.endDate)}</b>: {r.items.reduce((sum, i) => sum + i.quantity, 0)} {r.status === 'confirmed' ? tr('vermietet') : tr('in einer Offerte')} ({r.title})
            </div>
          ))}
          {rentals.length > 4 && <div>{tr('und {n} weitere', { n: rentals.length - 4 })}</div>}
        </Alert>
      )}

      <div>
        <Tabs<Tab>
          variant="underline"
          tabs={[
            { key: 'info', label: tr('Angaben') },
            { key: 'purchases', label: tr('Käufe & Quittungen{n}', { n: count(a.purchases.length) }) },
            { key: 'reports', label: open ? tr('Meldungen ({open} offen)', { open }) : `${tr('Meldungen')}${count(a.reports.length)}` },
          ]}
          value={tab}
          onChange={setTab}
        />
        <div className="stack tab-panel">
          {tab === 'info' && (
            <>
              {a.description && <div className="prose-text">{a.description}</div>}
              {a.notes && (
                <div className="card-subtle">
                  <small className="muted">{tr('Interne Notiz')}</small>
                  <div className="prose-text">{a.notes}</div>
                </div>
              )}
              {a.productUrl && /^https?:\/\//i.test(a.productUrl) && (
                <a href={a.productUrl} target="_blank" rel="noreferrer" className="row" style={{ gap: 6 }}>
                  <ExternalLink size={15} />{' '}{tr('Produktseite öffnen')}
                </a>
              )}
              {can('wiki', 'view') && <WikiLinks articleId={a.id} />}
              {!a.description && !a.notes && !a.productUrl && <p className="muted">{tr('Keine Beschreibung oder Notiz erfasst.')}</p>}
            </>
          )}
          {tab === 'purchases' && (
            <>
              <div className="section">
                <div className="row between">
                  <h3>{tr('Käufe')}</h3>
                  {editable && (
                    <Button size="small" icon={Plus} onClick={onAddPurchase}>
                      {tr('Kauf hinzufügen')}
                    </Button>
                  )}
                </div>
                {!a.purchases.length && <p className="muted">{tr('Noch kein Kauf erfasst.')}</p>}
                <PurchaseReceipts article={a} onChanged={onChanged} />
              </div>
            </>
          )}
          {tab === 'reports' && <ReportsSection article={a} onChanged={onChanged} />}
        </div>
      </div>
    </Panel>
  );
}

/** Wiki-Seiten zu diesem Artikel */
function WikiLinks({ articleId }: { articleId: string }) {
  const { data } = useApi<{ id: string; title: string }[]>(`/api/wiki/by-article/${articleId}`);
  if (!data?.length) return null;
  return (
    <div className="stack" style={{ gap: 6 }}>
      <small className="muted">{tr('Anleitungen im Wiki')}</small>
      <div className="row">
        {data.map((p) => (
          <Link key={p.id} className="file-chip saved" to={`/wiki/${p.id}`}>
            <BookOpen size={14} /> <span>{p.title}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}

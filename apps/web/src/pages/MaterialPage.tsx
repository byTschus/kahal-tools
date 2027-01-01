import { tr } from '../lib/i18n';
import { ArrowUpDown, Boxes, HandCoins, Plus } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button, PageHeader, Tabs } from '../components/ui';
import { Workspace } from '../components/Workspace';
import { useApi } from '../lib/api';
import { useCan } from '../lib/auth';
import { confirmLeave } from '../lib/unsaved';
import { useWide } from '../lib/useWide';
import { ArticleList } from './material/ArticleList';
import { ArticleModal } from './material/ArticleModal';
import { GroupModal } from './material/GroupModal';
import { ReportList } from './material/Reports';
import type { Article, ArticleGroup, DefectReport } from './material/shared';
import { MaterialTransferModal } from './MaterialTransfer';
import { RentalCalendar } from './rental/RentalCalendar';
import { RentalEditor } from './rental/RentalEditor';
import { RentalList } from './rental/RentalList';
import type { RentalSummary } from './rental/shared';

type Tab = 'articles' | 'reports' | 'rentals' | 'calendar';

/**
 * Was gerade bearbeitet wird: Artikel-ID, "new" (neuer Artikel), "new:<baugruppe>" (neuer Artikel in einer Baugruppe),
 * "group:<id>" bzw. "group:new" (Baugruppe)
 */
type Editing = string;

export function MaterialPage() {
  const can = useCan();
  const [params, setParams] = useSearchParams();
  const material = can('material', 'view');
  const rental = can('rental', 'view');
  const allowed: Tab[] = [...(material ? (['articles', 'reports'] as const) : []), ...(rental ? (['rentals'] as const) : []), ...(material || rental ? (['calendar'] as const) : [])];
  const tab = allowed.find((t) => t === params.get('tab')) ?? allowed[0] ?? 'articles';
  /** Geöffnete Vermietung: ID oder "new" */
  const openRental = tab === 'rentals' ? params.get('rental') : null;
  const { data: articles, loading, error, reload } = useApi<Article[]>(material ? '/api/material/articles' : null);
  const { data: groups, reload: reloadGroups } = useApi<ArticleGroup[]>(material ? '/api/material/groups' : null);
  const { data: reports, reload: reloadReports } = useApi<DefectReport[]>(material ? '/api/material/reports' : null);
  const rentals = useApi<RentalSummary[]>(rental ? '/api/rental/rentals' : null);
  /** Artikel für eine neue Vermietung; gerade erstellte Vermietung (der Editor bleibt dabei offen) */
  const [preselect, setPreselect] = useState<string[]>([]);
  const [created, setCreated] = useState<string | null>(null);
  const [editorKey, setEditorKey] = useState(0);
  const [editing, setEditing] = useState<Editing | null>(params.get('article'));
  const [transfer, setTransfer] = useState(false);
  const docked = useWide();
  /** Aus Liste und Kopfzeile: zuerst nach nicht gespeicherten Änderungen fragen */
  const open = (next: Editing) => next !== editing && confirmLeave() && setEditing(next);
  const openCount = reports?.filter((r) => r.status !== 'resolved').length ?? 0;
  const articleCount = articles?.filter((a) => a.status !== 'retired').length;

  const setTab = (t: string) => setParams(t === 'articles' ? {} : { tab: t });
  const showRental = (id: string, ids: string[] = []) => {
    setPreselect(ids);
    setCreated(null);
    setEditorKey((k) => k + 1);
    setEditing(null);
    setParams({ tab: 'rentals', rental: id });
  };
  const close = () => {
    setEditing(null);
    if (params.get('article')) setParams(tab === 'articles' ? {} : { tab });
  };
  const refresh = () => {
    void reload();
    void reloadGroups();
    void reloadReports();
  };

  return (
    <>
      <PageHeader title={tr('Material')} description={tr('Geräte, Quittungen und Defekte der Technik.')}>
        {tab === 'articles' && material && (
          <Button icon={ArrowUpDown} onClick={() => setTransfer(true)}>
            {tr('Import / Export')}
          </Button>
        )}
        {(tab === 'rentals' || tab === 'calendar') && can('rental', 'create') && openRental !== 'new' && (
          <Button variant="primary" icon={HandCoins} onClick={() => confirmLeave() && showRental('new')}>
            {tr('Neue Vermietung')}
          </Button>
        )}
        {(tab === 'articles' || tab === 'reports') && can('material', 'create') && (
          <>
            <Button icon={Boxes} onClick={() => open('group:new')}>
              {tr('Neue Baugruppe')}
            </Button>
            <Button variant="primary" icon={Plus} onClick={() => open('new')}>
              {tr('Neuer Artikel')}
            </Button>
          </>
        )}
      </PageHeader>
      <Tabs
        variant="underline"
        tabs={[
          { key: 'articles', label: `${tr('Material')}${articleCount != null ? ` (${articleCount})` : ''}` },
          { key: 'reports', label: openCount ? tr('Meldungen ({openCount} offen)', { openCount }) : tr('Meldungen') },
          { key: 'rentals', label: tr('Vermietungen') },
          { key: 'calendar', label: tr('Kalender') },
        ].filter((t) => allowed.includes(t.key as Tab))}
        value={tab}
        onChange={(t) => confirmLeave() && (close(), setTab(t))}
      />
      <Workspace>
        {tab === 'articles' ? (
          <ArticleList articles={articles} groups={groups} loading={loading} error={error?.message} selected={editing} compact={docked && Boolean(editing)} onOpen={open} onChanged={refresh} onRent={can('rental', 'create') ? (ids) => confirmLeave() && showRental('new', ids) : undefined} />
        ) : tab === 'reports' ? (
          <ReportList reports={reports} articles={articles ?? []} groups={groups ?? []} highlight={params.get('report')} onChanged={refresh} onOpenArticle={open} />
        ) : tab === 'calendar' ? (
          <RentalCalendar onOpen={rental ? showRental : undefined} />
        ) : openRental ? (
          <RentalEditor
            key={`${editorKey}:${openRental === created ? 'new' : openRental}`}
            id={openRental === 'new' ? null : openRental}
            preselect={preselect}
            onCreated={(id) => {
              setCreated(id);
              setParams({ tab: 'rentals', rental: id }, { replace: true });
            }}
            onClose={() => setTab('rentals')}
            onChanged={() => void rentals.reload()}
          />
        ) : (
          <RentalList rentals={rentals.data} loading={rentals.loading} error={rentals.error?.message} onOpen={showRental} />
        )}
        {transfer && <MaterialTransferModal onClose={() => setTransfer(false)} onImported={refresh} />}
        {/* Erst anzeigen, wenn Baugruppen und Artikel geladen sind (Startwerte der Dialoge) */}
        {editing && groups && articles &&
          (editing.startsWith('group:') ? (
            <GroupModal
              key={editing}
              id={editing === 'group:new' ? null : editing.slice(6)}
              groups={groups}
              articles={articles}
              onOpen={setEditing}
              onClose={close}
              onSaved={(id) => {
                refresh();
                setEditing(`group:${id}`);
              }}
              onDeleted={() => {
                refresh();
                close();
              }}
            />
          ) : (
            <ArticleModal
              key={editing}
              id={editing.startsWith('new') ? null : editing.replace(/^purchase:/, '')}
              initialMode={editing.startsWith('purchase:') ? 'purchase' : 'view'}
              initialGroupId={editing.startsWith('new:') ? editing.slice(4) : null}
              articles={articles}
              groups={groups}
              onOpen={setEditing}
              onClose={close}
              onChanged={refresh}
              onDeleted={() => {
                refresh();
                close();
              }}
            />
          ))}
      </Workspace>
    </>
  );
}

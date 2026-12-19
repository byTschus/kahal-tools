import { ArrowUpDown, Boxes, Plus } from 'lucide-react';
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

/**
 * Was gerade bearbeitet wird: Artikel-ID, "new" (neuer Artikel), "new:<baugruppe>" (neuer Artikel in einer Baugruppe),
 * "group:<id>" bzw. "group:new" (Baugruppe)
 */
type Editing = string;

export function MaterialPage() {
  const can = useCan();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'reports' ? 'reports' : 'articles';
  const { data: articles, loading, error, reload } = useApi<Article[]>('/api/material/articles');
  const { data: groups, reload: reloadGroups } = useApi<ArticleGroup[]>('/api/material/groups');
  const { data: reports, reload: reloadReports } = useApi<DefectReport[]>('/api/material/reports');
  const [editing, setEditing] = useState<Editing | null>(params.get('article'));
  const [transfer, setTransfer] = useState(false);
  const docked = useWide();
  /** Aus Liste und Kopfzeile: zuerst nach nicht gespeicherten Änderungen fragen */
  const open = (next: Editing) => next !== editing && confirmLeave() && setEditing(next);
  const openCount = reports?.filter((r) => r.status !== 'resolved').length ?? 0;
  const articleCount = articles?.filter((a) => a.status !== 'retired').length;

  const setTab = (t: string) => setParams(t === 'reports' ? { tab: t } : {});
  const close = () => {
    setEditing(null);
    if (params.get('article')) setParams(tab === 'reports' ? { tab } : {});
  };
  const refresh = () => {
    void reload();
    void reloadGroups();
    void reloadReports();
  };

  return (
    <>
      <PageHeader title="Material" description="Geräte, Quittungen und Defekte der Technik.">
        <Button icon={ArrowUpDown} onClick={() => setTransfer(true)}>
          Import / Export
        </Button>
        {can('material', 'create') && (
          <>
            <Button icon={Boxes} onClick={() => open('group:new')}>
              Neue Baugruppe
            </Button>
            <Button variant="primary" icon={Plus} onClick={() => open('new')}>
              Neuer Artikel
            </Button>
          </>
        )}
      </PageHeader>
      <Tabs
        variant="underline"
        tabs={[
          { key: 'articles', label: `Material${articleCount != null ? ` (${articleCount})` : ''}` },
          { key: 'reports', label: openCount ? `Meldungen (${openCount} offen)` : 'Meldungen' },
        ]}
        value={tab}
        onChange={(t) => confirmLeave() && (close(), setTab(t))}
      />
      <Workspace>
        {tab === 'articles' ? (
          <ArticleList articles={articles} groups={groups} loading={loading} error={error?.message} selected={editing} compact={docked && Boolean(editing)} onOpen={open} onChanged={refresh} />
        ) : (
          <ReportList reports={reports} articles={articles ?? []} groups={groups ?? []} highlight={params.get('report')} onChanged={refresh} onOpenArticle={open} />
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

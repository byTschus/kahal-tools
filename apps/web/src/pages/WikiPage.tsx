import { tr } from '../lib/i18n';
import { BookOpen, ChevronRight, Download, FileText, Globe, History, Lock, MoreHorizontal, MoveRight, Package, Pencil, Plus, Search, Settings2, Trash2 } from 'lucide-react';
import { Collapse } from '../components/Collapse';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Alert, Button, Card, Empty, PageHeader, Spinner } from '../components/ui';
import { ApiError, api, useApi } from '../lib/api';
import { useCan } from '../lib/auth';
import { fmtBytes, fmtDate } from '../lib/format';
import { downloadText } from '../lib/download';
import { shrinkImage } from '../lib/image';
import { confirmLeave, useUnsaved } from '../lib/unsaved';
import { usePref } from '../lib/usePref';
import { ancestorsOf, childrenOf, type WikiFile, type WikiOverview, type WikiPageDetail, type WikiPageInfo, type WikiSpace } from './wiki/types';
import { parseMarkdown } from './wiki/markdown';
import { WikiContent } from './wiki/WikiContent';
import { fileUrl, isDrawing, WikiEditor } from './wiki/WikiEditor';
import { ArticlesModal, HistoryModal, MoveModal, NewPageModal, SpaceModal } from './wiki/WikiModals';
import { ShareModal } from './wiki/ShareModal';

type Dialog = { kind: 'page'; spaceId: string; parentId: string | null } | { kind: 'space'; space: WikiSpace | null } | null;

export function WikiPage() {
  const { id } = useParams();
  const can = useCan();
  const navigate = useNavigate();
  const { data, error, reload } = useApi<WikiOverview>('/api/wiki');
  const [dialog, setDialog] = useState<Dialog>(null);
  /** Seite, die gerade bearbeitet wird */
  const [editing, setEditing] = useState<string | null>(null);
  const [params] = useSearchParams();

  const go = (pageId: string, edit = false) => {
    setEditing(edit ? pageId : null);
    navigate(`/wiki/${pageId}`);
  };
  const open = (pageId: string) => confirmLeave() && go(pageId);
  const newPage = (spaceId: string, parentId: string | null) => confirmLeave() && setDialog({ kind: 'page', spaceId, parentId });
  // Direkt von der Übersicht: neue Seite
  const firstSpace = data?.spaces[0]?.id;
  useEffect(() => {
    if (params.get('new') && firstSpace) setDialog({ kind: 'page', spaceId: firstSpace, parentId: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [Boolean(firstSpace)]);

  if (error) return <Alert>{error.message}</Alert>;
  if (!data) return <Spinner />;
  const current = data.pages.find((p) => p.id === id);
  const manage = can('wiki', 'settings');

  return (
    <>
      <PageHeader title={tr('Wiki')} description={tr('Anleitungen und Wissen der Gemeinde.')}>
        {manage && data.spaces.length > 0 && <Button onClick={() => setDialog({ kind: 'space', space: null })}>{tr('Neuer Bereich')}</Button>}
        {manage && data.pages.length > 0 && (
          <a className="btn" href="/api/wiki/export" download title={tr('Alle Bereiche, die du siehst, als ZIP mit Markdown-Dateien, Bildern und Anhängen')}>
            <Download size={16} /> {tr('Exportieren')}
          </a>
        )}
        {can('wiki', 'create') && data.spaces.length > 0 && (
          <Button variant="primary" icon={Plus} onClick={() => newPage(current?.spaceId ?? data.spaces[0]!.id, current?.parentId ?? null)}>
            {tr('Neue Seite')}
          </Button>
        )}
      </PageHeader>
      {!data.spaces.length ? (
        <Card>
          <Empty icon={BookOpen} title={tr('Noch kein Bereich')}>
            <p>{manage ? tr('Seiten liegen in Bereichen, z.B. „Technik“. Ein Bereich kann für alle offen oder nur für bestimmte Gruppen sichtbar sein.') : tr('Es gibt noch keinen Bereich, den du sehen darfst.')}</p>
            {manage && (
              <Button variant="primary" icon={Plus} onClick={() => setDialog({ kind: 'space', space: null })}>
                {tr('Ersten Bereich anlegen')}
              </Button>
            )}
          </Empty>
        </Card>
      ) : (
        <div className="wiki-layout">
          <Sidebar data={data} currentId={id} onOpen={open} onNewPage={can('wiki', 'create') ? newPage : undefined} onSpace={manage ? (space) => setDialog({ kind: 'space', space }) : undefined} />
          <div className="wiki-main">
            {id ? (
              <PageView
                key={id}
                id={id}
                data={data}
                editing={editing === id}
                onEdit={(on) => setEditing(on ? id : null)}
                onOpen={open}
                onNewPage={newPage}
                onChanged={() => void reload()}
              />
            ) : (
              <Start data={data} onOpen={open} />
            )}
          </div>
        </div>
      )}
      {dialog?.kind === 'page' && (
        <NewPageModal
          data={data}
          spaceId={dialog.spaceId}
          parentId={dialog.parentId}
          onClose={() => setDialog(null)}
          onCreated={(pageId) => {
            setDialog(null);
            void reload();
            go(pageId, true);
          }}
        />
      )}
      {dialog?.kind === 'space' && (
        <SpaceModal
          space={dialog.space}
          data={data}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            void reload();
          }}
        />
      )}
    </>
  );
}

/** Startseite: zuletzt geänderte Seiten */
function Start({ data, onOpen }: { data: WikiOverview; onOpen: (id: string) => void }) {
  const recent = [...data.pages].sort((a, b) => b.editedAt.localeCompare(a.editedAt)).slice(0, 10);
  return (
    <Card title={tr('Zuletzt geändert')}>
      {recent.length ? (
        <div className="stack" style={{ gap: 4 }}>
          {recent.map((p) => (
            <button key={p.id} type="button" className="picker-item recent-item" onClick={() => onOpen(p.id)}>
              <FileText size={15} />
              <span>
                <span className="cell-title">{p.title}</span>
                <small className="muted"> {data.spaces.find((s) => s.id === p.spaceId)?.name}</small>
              </span>
              <small className="muted">
                {fmtDate(p.editedAt, false)} · {p.updatedBy}
              </small>
            </button>
          ))}
        </div>
      ) : (
        <p className="muted">{tr('Noch keine Seiten. Mit „Neue Seite“ die erste Anleitung schreiben.')}</p>
      )}
    </Card>
  );
}

interface Hit {
  id: string;
  title: string;
  spaceId: string;
  snippet: string;
}

function Sidebar({
  data,
  currentId,
  onOpen,
  onNewPage,
  onSpace,
}: {
  data: WikiOverview;
  currentId: string | undefined;
  onOpen: (id: string) => void;
  onNewPage?: (spaceId: string, parentId: string | null) => void;
  onSpace?: (space: WikiSpace) => void;
}) {
  const [closed, setClosed] = usePref<string[]>('wiki.closed', []);
  const [expanded, setExpanded] = usePref<string[]>('wiki.expanded', []);
  const [query, setQuery] = useState('');
  const [term, setTerm] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setTerm(query.trim()), 250);
    return () => clearTimeout(timer);
  }, [query]);
  const { data: hits, error } = useApi<Hit[]>(term ? `/api/wiki/search?q=${encodeURIComponent(term)}` : null);
  const current = data.pages.find((p) => p.id === currentId);
  const path = current ? ancestorsOf(data.pages, current).map((p) => p.id) : [];
  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  const tree = (spaceId: string, parentId: string | null, depth: number): ReactNode =>
    childrenOf(data.pages, spaceId, parentId).map((p) => {
      const hasChildren = data.pages.some((c) => c.parentId === p.id);
      // Der Weg zur geöffneten Seite ist immer sichtbar
      const open = expanded.includes(p.id) || path.includes(p.id);
      return (
        <li key={p.id}>
          <div className={`tree-row ${p.id === currentId ? 'active' : ''}`} style={{ paddingLeft: 6 + depth * 14 }}>
            {hasChildren ? (
              <button type="button" className="tree-toggle" aria-label={tr('Unterseiten von {title}', { title: p.title })} aria-expanded={open} onClick={() => setExpanded(toggle(expanded, p.id))}>
                <ChevronRight size={14} className={`chevron ${open ? 'open' : ''}`} />
              </button>
            ) : (
              <span className="tree-toggle" />
            )}
            <button type="button" className="tree-link" aria-current={p.id === currentId ? 'page' : undefined} onClick={() => onOpen(p.id)}>
              {p.title}
              {p.shared && <Globe size={12} className="shared-mark" aria-label={tr('Öffentlich geteilt')} />}
            </button>
          </div>
          {hasChildren && (
            <Collapse open={open}>
              <ul>{tree(spaceId, p.id, depth + 1)}</ul>
            </Collapse>
          )}
        </li>
      );
    });

  return (
    <nav className="wiki-tree" aria-label={tr('Wiki-Seiten')}>
      <div className="search-field">
        <Search size={16} />
        <input type="search" placeholder={tr('Wiki durchsuchen')} aria-label={tr('Wiki durchsuchen')} value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      {query.trim() ? (
        <div className="stack" style={{ gap: 4 }}>
          <Alert>{error?.message}</Alert>
          {!hits && !error && <Spinner label={tr('Wird gesucht …')} />}
          {hits?.map((h) => (
            <button key={h.id} type="button" className="search-hit" onClick={() => onOpen(h.id)}>
              <b>{h.title}</b>
              <small className="muted">{h.snippet || data.spaces.find((s) => s.id === h.spaceId)?.name}</small>
            </button>
          ))}
          {hits && !hits.length && <p className="muted">{tr('Nichts gefunden.')}</p>}
        </div>
      ) : (
        data.spaces.map((s) => {
          const open = !closed.includes(s.id) || current?.spaceId === s.id;
          return (
            <section key={s.id}>
              <div className="tree-space">
                <button type="button" aria-expanded={open} onClick={() => setClosed(toggle(closed, s.id))}>
                  <ChevronRight size={15} className={`chevron ${open ? 'open' : ''}`} />
                  {s.name}
                  {s.restricted && <Lock size={12} aria-label={tr('Nur für bestimmte Gruppen')} />}
                </button>
                {onSpace && <Button size="small" variant="ghost" icon={Settings2} title={tr('Bereich bearbeiten')} aria-label={tr('Bereich {name} bearbeiten', { name: s.name })} onClick={() => onSpace(s)} />}
                {onNewPage && <Button size="small" variant="ghost" icon={Plus} title={tr('Neue Seite')} aria-label={tr('Neue Seite in {name}', { name: s.name })} onClick={() => onNewPage(s.id, null)} />}
              </div>
              <Collapse open={open}>
                <ul>{childrenOf(data.pages, s.id, null).length ? tree(s.id, null, 0) : <li className="muted tree-empty">{tr('Noch keine Seiten')}</li>}</ul>
              </Collapse>
            </section>
          );
        })
      )}
    </nav>
  );
}

interface Draft {
  title: string;
  content: string;
  version: number;
}
const draftKey = (id: string) => `kahal.wiki.draft.${id}`;
/** Entwurf im Browser: übersteht ein versehentliches Schliessen oder Wegklicken */
const drafts = {
  load(id: string): Draft | null {
    try {
      return JSON.parse(localStorage.getItem(draftKey(id)) ?? 'null') as Draft | null;
    } catch {
      return null;
    }
  },
  save(id: string, draft: Draft | null) {
    try {
      if (draft) localStorage.setItem(draftKey(id), JSON.stringify(draft));
      else localStorage.removeItem(draftKey(id));
    } catch {
      // Speicher gesperrt oder voll: dann ohne Entwurf
    }
  },
};

function PageView({
  id,
  data,
  editing,
  onEdit,
  onOpen,
  onNewPage,
  onChanged,
}: {
  id: string;
  data: WikiOverview;
  editing: boolean;
  onEdit: (on: boolean) => void;
  onOpen: (id: string) => void;
  onNewPage: (spaceId: string, parentId: string | null) => void;
  onChanged: () => void;
}) {
  const can = useCan();
  const navigate = useNavigate();
  const { data: page, error, reload } = useApi<WikiPageDetail>(`/api/wiki/pages/${id}`);
  const [dialog, setDialog] = useState<'move' | 'history' | 'articles' | 'share' | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  if (error && !page) return <Alert>{error.status === 404 ? tr('Diese Seite gibt es nicht, oder du darfst sie nicht sehen.') : error.message}</Alert>;
  if (!page) return <Spinner />;
  const refresh = () => {
    setDialog(null);
    void reload();
    onChanged();
  };
  const path = ancestorsOf(data.pages, page);
  const children = childrenOf(data.pages, page.spaceId, page.id);
  const editable = can('wiki', 'edit');
  // Verlinkte Dateien stehen schon im Text
  // (frühere Fassungen von Zeichnungen braucht nur noch der Verlauf)
  const attachments = page.files.filter((f) => !page.content.includes(fileUrl(f)) && !isDrawing(f));

  if (editing && editable)
    return (
      <PageForm
        // Nach dem Neuladen (z.B. wegen eines Konflikts) bleibt der Text im Formular
        page={page}
        pages={data.pages.filter((p) => p.id !== id)}
        onDone={() => {
          onEdit(false);
          refresh();
        }}
      />
    );

  const download = () => downloadText(`${page.title.replace(/[\\/:*?"<>|]/g, '_')}.md`, `# ${page.title}\n\n${page.content}\n`, 'text/markdown');
  const remove = async () => {
    if (!window.confirm(tr('Seite „{title}“ mit Verlauf und Anhängen löschen?{text}', { title: page.title, text: children.length ? ` ${tr('Die Unterseiten bleiben und rücken eine Ebene nach oben.')}` : '' }))) return;
    try {
      await api.del(`/api/wiki/pages/${id}`);
      drafts.save(id, null);
      onChanged();
      navigate(page.parentId ? `/wiki/${page.parentId}` : '/wiki');
    } catch (e) {
      setActionError((e as Error).message);
    }
  };

  return (
    <div className="wiki-view">
      <Card className="wiki-page">
        <div className="breadcrumb">
          <span>{data.spaces.find((s) => s.id === page.spaceId)?.name}</span>
          {path.map((p) => (
            <span key={p.id}>
              {' › '}
              <button type="button" className="link-button" onClick={() => onOpen(p.id)}>
                {p.title}
              </button>
            </span>
          ))}
        </div>
        <div className="wiki-head">
          <h1>
            {page.title}
            {page.shared && (
              <button type="button" className="shared-badge" title={page.canShare ? tr('Öffentlichen Link anzeigen') : tr('Öffentlich geteilt{text}', { text: page.sharedBy ? ` ${tr('von {name}', { name: page.sharedBy })}` : '' })} disabled={!page.canShare} onClick={() => setDialog('share')}>
                <Globe size={13} />{' '}{tr('Öffentlich')}
              </button>
            )}
          </h1>
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            {editable && (
              <Button icon={Pencil} onClick={() => onEdit(true)}>
                {tr('Bearbeiten')}
              </Button>
            )}
            <Menu>
              {can('wiki', 'create') && <MenuItem icon={Plus} label={tr('Neue Unterseite')} onClick={() => onNewPage(page.spaceId, page.id)} />}
              {editable && <MenuItem icon={MoveRight} label={tr('Verschieben')} onClick={() => setDialog('move')} />}
              {editable && can('material', 'view') && <MenuItem icon={Package} label={tr('Material verknüpfen')} onClick={() => setDialog('articles')} />}
              {page.canShare && <MenuItem icon={Globe} label={page.shared ? tr('Öffentlicher Link') : tr('Öffentlich teilen')} onClick={() => setDialog('share')} />}
              <MenuItem icon={History} label={tr('Verlauf')} onClick={() => setDialog('history')} />
              <MenuItem icon={Download} label={tr('Als Markdown herunterladen')} onClick={download} />
              {can('wiki', 'delete') && <MenuItem icon={Trash2} label={tr('Löschen')} danger onClick={() => void remove()} />}
            </Menu>
          </div>
        </div>
        <Alert>{actionError}</Alert>
        {drafts.load(id) && editable && (
          <Alert kind="warning">
            {tr('Auf diesem Gerät liegt ein nicht gespeicherter Entwurf dieser Seite.')}{' '}
            <button type="button" className="link-button accent-text" onClick={() => onEdit(true)}>
              {tr('Weiterschreiben')}
            </button>
          </Alert>
        )}
        {page.content.trim() ? <WikiContent content={page.content} /> : <p className="muted">{tr('Diese Seite ist noch leer.')}</p>}
        {dialog === 'move' && <MoveModal data={data} page={page} onClose={() => setDialog(null)} onMoved={refresh} />}
        {dialog === 'history' && <HistoryModal page={page} canRestore={editable} onClose={() => setDialog(null)} onRestored={refresh} />}
        {dialog === 'articles' && <ArticlesModal page={page} onClose={() => setDialog(null)} onSaved={refresh} />}
        {dialog === 'share' && (
          <ShareModal
            page={page}
            onClose={() => setDialog(null)}
            onChanged={() => {
              void reload();
              onChanged();
            }}
          />
        )}
      </Card>
      <aside className="wiki-side">
        <Contents content={page.content} />
        {attachments.length > 0 && (
          <div className="wiki-side-block">
            <h3>{tr('Anhänge')}</h3>
            <FileList files={attachments} />
          </div>
        )}
        {page.articles.length > 0 && (
          <div className="wiki-side-block">
            <h3>{tr('Material')}</h3>
            <div className="stack" style={{ gap: 6 }}>
              {page.articles.map((a) => (
                <Link key={a.id} className="file-chip saved" to={`/material?article=${a.id}`}>
                  <Package size={14} /> <span>{a.name}</span>
                </Link>
              ))}
            </div>
          </div>
        )}
        {children.length > 0 && (
          <div className="wiki-side-block">
            <h3>{tr('Unterseiten')}</h3>
            <div className="stack" style={{ gap: 6 }}>
              {children.map((c) => (
                <button key={c.id} type="button" className="file-chip saved child-chip" onClick={() => onOpen(c.id)}>
                  <FileText size={14} /> <span>{c.title}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        <small className="muted">
          {tr('Zuletzt geändert am {editedAt} von {updatedBy}', { editedAt: fmtDate(page.editedAt), updatedBy: page.updatedBy })}
        </small>
      </aside>
    </div>
  );
}

/** Inhaltsverzeichnis aus den Titeln der Seite */
function Contents({ content }: { content: string }) {
  const headings = useMemo(() => {
    try {
      return (parseMarkdown(content).content ?? []).filter((n) => n.type === 'heading').map((n) => ({ level: Number(n.attrs?.level ?? 1), text: (n.content ?? []).map((c) => c.text ?? '').join('') }));
    } catch {
      return [];
    }
  }, [content]);
  if (headings.length < 2) return null;
  const top = Math.min(...headings.map((h) => h.level));
  const jump = (index: number) => document.querySelectorAll('.wiki-page .tiptap > :is(h1, h2, h3, h4, h5, h6)')[index]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  return (
    <nav className="wiki-side-block wiki-contents" aria-label={tr('Auf dieser Seite')}>
      <h3>{tr('Auf dieser Seite')}</h3>
      {headings.map((h, i) => (
        <button key={i} type="button" style={{ paddingLeft: 10 + (h.level - top) * 12 }} onClick={() => jump(i)}>
          {h.text}
        </button>
      ))}
    </nav>
  );
}

function FileList({ files, onDelete }: { files: WikiFile[]; onDelete?: (f: WikiFile) => void }) {
  return (
    <div className="stack" style={{ gap: 6 }}>
      {files.map((f) => (
        <div key={f.id} className="row between file-row">
          <a href={fileUrl(f)} target="_blank" rel="noreferrer" className="row file-name">
            <FileText size={16} />
            <span>{f.fileName}</span>
          </a>
          <div className="row" style={{ gap: 6 }}>
            <small className="muted">{fmtBytes(f.size)}</small>
            <a className="btn small ghost icon-only" href={`${fileUrl(f)}?download=1`} title={tr('Herunterladen')} aria-label={tr('{fileName} herunterladen', { fileName: f.fileName })}>
              <Download size={15} />
            </a>
            {onDelete && <Button size="small" variant="ghost" icon={Trash2} title={tr('Datei löschen')} aria-label={tr('{fileName} löschen', { fileName: f.fileName })} onClick={() => onDelete(f)} />}
          </div>
        </div>
      ))}
    </div>
  );
}

function PageForm({ page, pages, onDone }: { page: WikiPageDetail; pages: WikiPageInfo[]; onDone: () => void }) {
  const [draft] = useState(() => drafts.load(page.id));
  const [title, setTitle] = useState(draft?.title ?? page.title);
  const [content, setContent] = useState(draft?.content ?? page.content);
  /** Fassung, auf der die Änderungen beruhen */
  const [baseVersion, setBaseVersion] = useState(draft?.version ?? page.version);
  const [files, setFiles] = useState(page.files);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  /** Ohne Zeichnungen, die im Text ersetzt wurden (der Verlauf braucht sie noch) */
  const shownFiles = files.filter((f) => !isDrawing(f) || content.includes(fileUrl(f)));
  const changed = title !== page.title || content !== page.content;

  useUnsaved(changed);
  useEffect(() => {
    const timer = setTimeout(() => drafts.save(page.id, changed ? { title, content, version: baseVersion } : null), 400);
    return () => clearTimeout(timer);
  }, [changed, title, content, baseVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  const finish = () => {
    drafts.save(page.id, null);
    onDone();
  };
  const save = async (version: number) => {
    setBusy(true);
    setError(null);
    setConflict(false);
    try {
      if (changed) await api.patch(`/api/wiki/pages/${page.id}`, { title, content, baseVersion: version });
      finish();
    } catch (e) {
      setError((e as Error).message);
      setConflict(e instanceof ApiError && e.code === 'conflict');
    } finally {
      setBusy(false);
    }
  };
  const overwrite = async () => {
    const latest = await api.get<WikiPageDetail>(`/api/wiki/pages/${page.id}`).catch(() => null);
    if (!latest) return setError(tr('Die Seite konnte nicht geladen werden. Bitte nochmals versuchen.'));
    setBaseVersion(latest.version);
    await save(latest.version);
  };
  const upload = async (file: File) => {
    // Fotos verkleinern; GIFs bleiben unverändert (Animation)
    const image = !isDrawing({ fileName: file.name }) && file.type.startsWith('image/') && file.type !== 'image/gif' && file.type !== 'image/svg+xml';
    const body = image ? await shrinkImage(file, 1600) : file;
    const name = image ? file.name.replace(/\.[^.]+$/, '') + '.jpg' : file.name;
    const saved = await api.upload<WikiFile>(`/api/wiki/pages/${page.id}/files?name=${encodeURIComponent(name)}`, body);
    setFiles((list) => [...list, saved]);
    return saved;
  };
  const removeFile = async (f: WikiFile) => {
    const used = content.includes(fileUrl(f));
    if (!window.confirm(tr('„{fileName}“ löschen?{text}', { fileName: f.fileName, text: used ? ` ${tr('Die Datei wird im Text noch verwendet und fehlt dann dort.')}` : '' }))) return;
    try {
      await api.del(fileUrl(f));
      setFiles((list) => list.filter((x) => x.id !== f.id));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <Card className="wiki-page">
      <div className="wiki-form-head">
        <input type="text" className="title-input" aria-label={tr('Titel')} value={title} onChange={(e) => setTitle(e.target.value)} />
        <div className="row" style={{ flexWrap: 'nowrap' }}>
          <Button onClick={() => (!changed || window.confirm(tr('Änderungen verwerfen?'))) && finish()}>{tr('Abbrechen')}</Button>
          <Button variant="primary" busy={busy} disabled={busy || !title.trim()} onClick={() => void save(baseVersion)}>
            {tr('Speichern')}
          </Button>
        </div>
      </div>
      {draft && <Alert kind="info">{tr('Dein nicht gespeicherter Entwurf ist geladen. „Abbrechen“ verwirft ihn.')}</Alert>}
      {conflict ? (
        <Alert kind="warning">
          {tr('{error} Dein Text ist noch nicht gespeichert.', { error })}{' '}
          <button type="button" className="link-button accent-text" onClick={() => void overwrite()}>
            {tr('Meine Fassung speichern')}
          </button>{' '}
          {tr('(die andere bleibt im Verlauf).')}
        </Alert>
      ) : (
        <Alert>{error}</Alert>
      )}
      <WikiEditor value={content} onChange={setContent} upload={upload} pages={pages} files={files} />
      {shownFiles.length > 0 && (
        <div className="section">
          <h3>{tr('Dateien dieser Seite')}</h3>
          <FileList files={shownFiles} onDelete={(f) => void removeFile(f)} />
        </div>
      )}
    </Card>
  );
}

function Menu({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return (
    <div className="menu-anchor" ref={ref}>
      <Button icon={MoreHorizontal} aria-label={tr('Weitere Aktionen')} aria-expanded={open} onClick={() => setOpen(!open)} />
      {open && (
        <div className="menu actions-menu" onClick={() => setOpen(false)}>
          {children}
        </div>
      )}
    </div>
  );
}

function MenuItem({ icon: Icon, label, danger, onClick }: { icon: typeof Plus; label: string; danger?: boolean; onClick: () => void }) {
  return (
    <button type="button" className={`menu-item ${danger ? 'danger-text' : ''}`} onClick={onClick}>
      <Icon size={16} /> {label}
    </button>
  );
}

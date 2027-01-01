import { rich, tr } from '../lib/i18n';
import { ArrowLeft, CalendarDays, ExternalLink, Pencil, Plus, Radio, RefreshCw, Trash2 } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { EventPicker } from '../components/EventPicker';
import { PlanLink } from '../components/PlanLink';
import { PlaylistSelect, ThumbnailPicker, type ThumbnailChoice } from '../components/StreamExtras';
import { Alert, Badge, Button, Card, ConfirmButton, Empty, Field, Modal, PageHeader, Spinner } from '../components/ui';
import { Panel, Workspace } from '../components/Workspace';
import { api, useAction, useApi } from '../lib/api';
import { useCan } from '../lib/auth';
import { fmtDate, fmtNumber, fromLocalInput, toLocalInput } from '../lib/format';
import { toThumbnail } from '../lib/image';
import type { Broadcast, PlanningEvent } from '../lib/types';
import { confirmLeave } from '../lib/unsaved';

const STATUS_BADGE: Record<Broadcast['status'], ReactNode> = {
  upcoming: <Badge color="blue">{tr('Geplant')}</Badge>,
  live: <Badge color="live">{tr('Live')}</Badge>,
  completed: <Badge>{tr('Beendet')}</Badge>,
};

const PRIVACY: Record<Broadcast['privacy'], string> = { public: tr('Öffentlich'), unlisted: tr('Nicht gelistet'), private: tr('Privat') };

type Open = { kind: 'edit'; broadcast: Broadcast } | { kind: 'new'; plan: PlanningEvent | null };

export function LivestreamPage() {
  const can = useCan();
  const live = useApi<{ items: Broadcast[] }>('/api/livestreams?status=active');
  const upcoming = useApi<{ items: Broadcast[] }>('/api/livestreams?status=upcoming');
  const past = useApi<{ items: Broadcast[] }>('/api/livestreams?status=completed');
  const mayCreate = can('livestream', 'create');
  const plans = useApi<PlanningEvent[]>(mayCreate && upcoming.data ? '/api/planning/events?range=upcoming&tool=livestream' : null);
  const [params] = useSearchParams();
  const [open, setOpen] = useState<Open | null>(() => (params.get('new') && mayCreate ? { kind: 'new', plan: null } : null));
  const [linking, setLinking] = useState<Broadcast | null>(null);
  const [message, setMessage] = useState<{ kind: 'success' | 'warning'; text: string } | null>(null);

  const reload = () => {
    for (const list of [live, upcoming, past, plans]) void list.reload();
  };
  const show = (next: Open) => confirmLeave() && setOpen(next);
  const remove = async (b: Broadcast) => {
    await api.del(`/api/livestreams/${b.id}`);
    setMessage({ kind: 'success', text: tr('„{title}“ wurde gelöscht.', { title: b.title }) });
    setOpen(null);
    reload();
  };

  const next = [...(live.data?.items ?? []), ...(upcoming.data?.items ?? [])];
  const soon = Date.now() + 21 * 86_400_000;
  /** Pläne der nächsten drei Wochen, für die es noch keinen Stream gibt */
  const missing = (plans.data ?? []).filter((p) => !p.linked && p.startsAt && new Date(p.startsAt).getTime() > Date.now() && new Date(p.startsAt).getTime() < soon).slice(0, 6);
  const error = upcoming.error ?? live.error ?? past.error;
  const selected = open?.kind === 'edit' ? open.broadcast.id : null;
  const rowActions = (b: Broadcast) => (
    <div className="actions">
      {b.editUrl && (
        <a className="btn small icon-only" href={b.editUrl} target="_blank" rel="noreferrer" title={tr('In YouTube Studio bearbeiten')} aria-label={tr('In YouTube Studio bearbeiten')}>
          <ExternalLink size={15} />
        </a>
      )}
      {can('livestream', 'edit') && <Button size="small" icon={CalendarDays} title={tr('Plan verknüpfen')} aria-label={tr('Plan verknüpfen')} onClick={() => setLinking(b)} />}
      {can('livestream', 'delete') && (
        <ConfirmButton icon={Trash2} title={tr('Löschen')} aria-label={tr('Löschen')} question={tr('Livestream „{title}“ auf YouTube löschen?', { title: b.title })} onConfirm={() => remove(b)}>
          {null}
        </ConfirmButton>
      )}
    </div>
  );

  return (
    <>
      <PageHeader title={tr('Livestream')} description={tr('Streams für die kommenden Gottesdienste planen und verwalten.')}>
        {mayCreate && (
          <Button variant="primary" icon={Plus} onClick={() => show({ kind: 'new', plan: null })}>
            {tr('Neuer Livestream')}
          </Button>
        )}
      </PageHeader>
      {message && <Alert kind={message.kind}>{message.text}</Alert>}
      {error?.code === 'no-streaming' ? (
        <Card>
          <Empty icon={Radio} title={tr('Noch kein YouTube-Kanal verbunden')}>
            <Link to="/settings/livestream">{tr('In den Einstellungen verbinden')}</Link>
          </Empty>
        </Card>
      ) : (
        <Workspace>
          <div className="split halves">
            <div className="split-col">
              <Card title={tr('Als Nächstes')}>
                {upcoming.error || live.error ? (
                  <Alert>{(upcoming.error ?? live.error)!.message}</Alert>
                ) : !upcoming.data || !live.data ? (
                  <Spinner />
                ) : !next.length ? (
                  <p className="muted">{tr('Es ist kein Livestream geplant.')}</p>
                ) : (
                  <div className="stack" style={{ gap: 10 }}>
                    {next.map((b) => (
                      <div key={b.id} className={`stream-card ${selected === b.id ? 'selected' : ''}`}>
                        {b.thumbnailUrl ? <img src={b.thumbnailUrl} alt="" /> : <span className="stream-noimage"><Radio size={22} /></span>}
                        <div className="stream-info">
                          <div className="row between" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
                            <a className="cell-title title-link" href={b.url} target="_blank" rel="noreferrer" title={tr('Video auf YouTube ansehen')}>
                              {b.title}
                            </a>
                            {STATUS_BADGE[b.status]}
                          </div>
                          <div>{fmtDate(b.actualStart ?? b.scheduledStart)}</div>
                          <div className="cell-sub">
                            {PRIVACY[b.privacy]} · {b.planTitle ? tr('Plan: {planTitle}', { planTitle: b.planTitle }) : tr('Kein Plan verknüpft')}
                          </div>
                          <div className="row between stream-actions">
                            {can('livestream', 'edit') ? (
                              <Button size="small" icon={Pencil} onClick={() => show({ kind: 'edit', broadcast: b })}>
                                {tr('Bearbeiten')}
                              </Button>
                            ) : (
                              <span />
                            )}
                            {rowActions(b)}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
              {mayCreate && (missing.length > 0 || plans.error) && (
                <Card title={tr('Noch ohne Livestream')}>
                  <Alert>{plans.error?.message}</Alert>
                  <div className="stack" style={{ gap: 6 }}>
                    {missing.map((p) => (
                      <div key={p.id} className={`todo-row ${open?.kind === 'new' && open.plan?.id === p.id ? 'selected' : ''}`}>
                        <CalendarDays size={16} />
                        <span>
                          <span className="cell-title">{p.title}</span>
                          <small className="muted">
                            {fmtDate(p.startsAt)}
                            {p.sourceName ? ` · ${p.sourceName}` : ''}
                          </small>
                        </span>
                        <Button size="small" icon={Plus} onClick={() => show({ kind: 'new', plan: p })}>
                          {tr('Livestream erstellen')}
                        </Button>
                      </div>
                    ))}
                  </div>
                </Card>
              )}
            </div>
            <Card title={tr('Vergangen')}>
              {past.error ? (
                <Alert>{past.error.message}</Alert>
              ) : !past.data ? (
                <Spinner />
              ) : !past.data.items.length ? (
                <p className="muted">{tr('Noch keine vergangenen Livestreams.')}</p>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th></th>
                        <th>{tr('Titel')}</th>
                        <th className="num" title={tr('Höchstzahl gleichzeitiger Zuschauer')}>{tr('Gleichzeitig')}</th>
                        <th className="num">{tr('Aufrufe')}</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      {past.data.items.map((b) => (
                        <tr key={b.id}>
                          <td style={{ width: 92 }}>{b.thumbnailUrl && <img className="thumb" style={{ width: 80 }} src={b.thumbnailUrl} alt="" loading="lazy" />}</td>
                          <td>
                            <a className="cell-title title-link" href={b.url} target="_blank" rel="noreferrer" title={tr('Video auf YouTube ansehen')}>
                              {b.title}
                            </a>
                            <div className="cell-sub">
                              {fmtDate(b.actualStart ?? b.scheduledStart)}
                              {b.planTitle ? ` · ${b.planTitle}` : ''}
                              {b.privacy !== 'public' ? ` · ${PRIVACY[b.privacy]}` : ''}
                            </div>
                          </td>
                          <td className="num">{fmtNumber(b.peakConcurrent)}</td>
                          <td className="num">{fmtNumber(b.viewCount)}</td>
                          <td>{rowActions(b)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>
          {open && (
            <LivestreamPanel
              key={open.kind === 'edit' ? open.broadcast.id : `new-${open.plan?.id ?? ''}`}
              broadcast={open.kind === 'edit' ? open.broadcast : null}
              plan={open.kind === 'new' ? open.plan : null}
              onClose={() => setOpen(null)}
              onSaved={(msg) => {
                setOpen(null);
                setMessage(msg);
                // YouTube braucht einen Moment, bis ein neues Thumbnail in der Liste erscheint
                setTimeout(reload, 4000);
                reload();
              }}
            />
          )}
        </Workspace>
      )}
      {linking && (
        <LinkPlanModal
          broadcast={linking}
          onClose={() => setLinking(null)}
          onSaved={() => {
            setLinking(null);
            setMessage({ kind: 'success', text: tr('Plan-Verknüpfung wurde gespeichert.') });
            reload();
          }}
        />
      )}
    </>
  );
}

interface Prepared {
  title: string;
  description: string;
  scheduledStart: string | null;
  startSource: string;
  privacy: Broadcast['privacy'];
  playlistId: string | null;
  thumbnailUrl: string | null;
}

function LivestreamPanel({
  broadcast,
  plan,
  onClose,
  onSaved,
}: {
  broadcast: Broadcast | null;
  /** Neuer Livestream direkt zu diesem Plan */
  plan: PlanningEvent | null;
  onClose: () => void;
  onSaved: (msg: { kind: 'success' | 'warning'; text: string }) => void;
}) {
  const [event, setEvent] = useState<PlanningEvent | null>(plan);
  const [step, setStep] = useState<'event' | 'form'>(broadcast ? 'form' : 'event');
  const [freitext, setFreitext] = useState('');
  const [title, setTitle] = useState(broadcast?.title ?? '');
  const [description, setDescription] = useState(broadcast?.description ?? '');
  const [start, setStart] = useState(toLocalInput(broadcast?.scheduledStart));
  const [privacy, setPrivacy] = useState<Broadcast['privacy']>(broadcast?.privacy ?? 'public');
  const [startSource, setStartSource] = useState<string | null>(null);
  const [playlistId, setPlaylistId] = useState('');
  const [planImage, setPlanImage] = useState<string | null>(null);
  const [thumbnail, setThumbnail] = useState<ThumbnailChoice>({ kind: 'none' });
  const prep = useAction();
  const save = useAction();

  const prepare = async (ev: PlanningEvent, text = freitext) => {
    const res = await prep.run(() => api.post<Prepared>('/api/livestreams/prepare', { eventId: ev.id, freitext: text }));
    if (!res) return;
    setTitle(res.title);
    setDescription(res.description);
    setPlanImage(res.thumbnailUrl);
    if (!broadcast) {
      setStart(toLocalInput(res.scheduledStart));
      setPrivacy(res.privacy);
      setStartSource(res.startSource);
      setPlaylistId(res.playlistId ?? '');
      setThumbnail(res.thumbnailUrl ? { kind: 'url', url: res.thumbnailUrl } : { kind: 'none' });
    }
    setStep('form');
  };

  useEffect(() => {
    if (plan) void prepare(plan);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const dirty = broadcast
    ? title !== broadcast.title || description !== broadcast.description || start !== toLocalInput(broadcast.scheduledStart) || privacy !== broadcast.privacy || Boolean(playlistId) || thumbnail.kind !== 'none'
    : step === 'form';

  const submit = async () => {
    const body = {
      title,
      description,
      scheduledStart: fromLocalInput(start),
      privacy,
      playlistId: playlistId || null,
      ...(event ? { eventId: event.id, eventTitle: event.title } : {}),
    };
    const saved = await save.run(() =>
      broadcast ? api.patch<Broadcast & { warning?: string }>(`/api/livestreams/${broadcast.id}`, body) : api.post<Broadcast & { warning?: string }>('/api/livestreams', body),
    );
    if (!saved) return;
    const warnings = saved.warning ? [saved.warning] : [];
    // Thumbnail erst nach dem Speichern setzen; ein Fehler macht den Stream nicht ungültig
    if (thumbnail.kind !== 'none') {
      try {
        const image = await toThumbnail(thumbnail.kind === 'file' ? thumbnail.file : thumbnail.url);
        await api.upload(`/api/livestreams/${saved.id}/thumbnail`, image, 'image/jpeg');
      } catch (err) {
        warnings.push(tr('Thumbnail konnte nicht gesetzt werden: {error}', { error: (err as Error).message }));
      }
    }
    const done = broadcast ? tr('Livestream wurde aktualisiert.') : tr('Livestream wurde auf YouTube erstellt.');
    onSaved(warnings.length ? { kind: 'warning', text: `${done} ${warnings.join(' ')}` } : { kind: 'success', text: done });
  };

  return (
    <Panel
      title={broadcast ? tr('Livestream bearbeiten') : tr('Neuer Livestream')}
      dirty={dirty && !save.busy}
      onClose={onClose}
      wide={step === 'event'}
      footer={
        step === 'form' ? (
          <>
            {!broadcast && (
              <Button variant="ghost" icon={ArrowLeft} onClick={() => setStep('event')}>
                {tr('Anderer Plan')}
              </Button>
            )}
            {broadcast && (
              <Button icon={RefreshCw} onClick={() => setStep('event')} title={tr('Titel und Beschreibung aus einem Plan neu generieren')}>
                {tr('Aus Plan neu generieren')}
              </Button>
            )}
            <Button variant="primary" busy={save.busy} onClick={submit} disabled={!title || !start}>
              {broadcast ? tr('Speichern') : tr('Livestream erstellen')}
            </Button>
          </>
        ) : null
      }
    >
      {step === 'event' ? (
        <>
          <p className="muted">{tr('Wähle den Plan aus, für den der Livestream erstellt werden soll.')}</p>
          <Alert>{prep.error}</Alert>
          {prep.busy && <Spinner label={tr('Plan wird ausgewertet …')} />}
          <EventPicker
            tool="livestream"
            ownPlanId={broadcast?.planId}
            value={event?.id ?? broadcast?.planId ?? null}
            onChange={(ev) => {
              setEvent(ev);
              void prepare(ev);
            }}
          />
        </>
      ) : (
        <>
          <Alert>{save.error ?? prep.error}</Alert>
          {event && (
            <Alert kind="info">
              {rich('Plan: {b} ({startsAt})', { b: <b>{event.title}</b>, startsAt: fmtDate(event.startsAt) })}
            </Alert>
          )}
          <Field label={tr('Titel')} hint={tr('{n}/100 Zeichen', { n: title.length })}>
            <input type="text" value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <Field label={tr('Beschreibung')}>
            <textarea className="prose" rows={7} value={description} onChange={(e) => setDescription(e.target.value)} />
          </Field>
          {event && (
            <Field label={tr('Freitext')} hint={tr('Wird im Template als {{freitext}} eingesetzt')}>
              <div className="row" style={{ flexWrap: 'nowrap' }}>
                <input type="text" value={freitext} onChange={(e) => setFreitext(e.target.value)} />
                <Button busy={prep.busy} onClick={() => prepare(event, freitext)}>
                  {tr('Übernehmen')}
                </Button>
              </div>
            </Field>
          )}
          <div className="grid grid-2">
            <Field label={tr('Start')} hint={startSource ? tr('Aus Plan: {startSource}', { startSource }) : undefined}>
              <input type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} />
            </Field>
            <Field label={tr('Sichtbarkeit')}>
              <select value={privacy} onChange={(e) => setPrivacy(e.target.value as Broadcast['privacy'])}>
                <option value="public">{tr('Öffentlich')}</option>
                <option value="unlisted">{tr('Nicht gelistet')}</option>
                <option value="private">{tr('Privat')}</option>
              </select>
            </Field>
          </div>
          <Field label={broadcast ? tr('Zu Playlist hinzufügen') : tr('Playlist')}>
            <PlaylistSelect value={playlistId} onChange={setPlaylistId} emptyLabel={broadcast ? tr('Keine weitere Playlist') : tr('Keine Playlist')} />
          </Field>
          <Field label={tr('Thumbnail')}>
            <ThumbnailPicker planImageUrl={planImage} value={thumbnail} onChange={setThumbnail} currentUrl={broadcast?.thumbnailUrl} />
          </Field>
        </>
      )}
    </Panel>
  );
}

function LinkPlanModal({ broadcast, onClose, onSaved }: { broadcast: Broadcast; onClose: () => void; onSaved: () => void }) {
  const save = useAction();
  return (
    <Modal title={tr('Plan verknüpfen')} onClose={onClose}>
      <p className="muted">
        {tr('Livestream „{title}“. Jeder Plan kann nur einem Livestream zugeordnet werden. Der Stream auf YouTube bleibt unverändert.', { title: broadcast.title })}
      </p>
      <Alert>{save.error}</Alert>
      <PlanLink
        tool="livestream"
        ownPlanId={broadcast.planId}
        value={broadcast.planId ? { id: broadcast.planId, title: broadcast.planTitle ?? null } : null}
        onChange={async (plan) => {
          const ok = await save.run(() => api.put(`/api/livestreams/${broadcast.id}/plan`, { eventId: plan?.id ?? null, eventTitle: plan?.title ?? null }));
          if (ok) onSaved();
        }}
      />
    </Modal>
  );
}

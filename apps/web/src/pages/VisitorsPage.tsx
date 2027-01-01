import { locale, rich, tr } from '../lib/i18n';
import { Download, Plus, RefreshCw, Trash2, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BarChart } from '../components/BarChart';
import { EventPicker } from '../components/EventPicker';
import { PlanLink } from '../components/PlanLink';
import { Alert, Badge, Button, Card, Checkbox, ConfirmButton, Empty, Field, PageHeader, Spinner, Tabs } from '../components/ui';
import { Panel, Workspace } from '../components/Workspace';
import { api, useAction, useApi } from '../lib/api';
import { useCan } from '../lib/auth';
import { fmtDate, fmtNumber, fromLocalInput, isoDate, toLocalInput } from '../lib/format';
import type { PlanningEvent, VisitorCount, VisitorLocation } from '../lib/types';
import { confirmLeave } from '../lib/unsaved';
import { useWide } from '../lib/useWide';

interface Stats {
  summary: {
    events: number;
    onSite: number;
    livestream: number;
    total: number;
    avgOnSite: number;
    avgLivestream: number;
    avgTotal: number;
    maxEvent: { title: string; date: string; total: number } | null;
  };
  perLocation: { id: string; name: string; active: boolean; sum: number; avg: number; max: number; entries: number }[];
  perMonth: { month: string; events: number; onSite: number; livestream: number; total: number; avgOnSite: number; avgTotal: number }[];
  events: { id: string; date: string; title: string; onSite: number; livestream: number; total: number; values: Record<string, number> }[];
}

const COLORS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-6)'];
const LIVESTREAM_COLOR = 'var(--chart-5)';

const DAY = 86_400_000;
const RANGES = [
  { key: '3m', label: tr('3 Monate'), from: () => isoDate(new Date(Date.now() - 91 * DAY)) },
  { key: '12m', label: tr('12 Monate'), from: () => isoDate(new Date(Date.now() - 365 * DAY)) },
  { key: 'year', label: tr('Dieses Jahr'), from: () => `${new Date().getFullYear()}-01-01` },
  { key: 'all', label: tr('Alles'), from: () => '2000-01-01' },
];

type Open = { kind: 'edit'; count: VisitorCount } | { kind: 'new'; plan: PlanningEvent | null };

export function VisitorsPage() {
  const can = useCan();
  const wide = useWide(1100);
  const mayCreate = can('visitors', 'create');
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState<'list' | 'stats'>('list');
  const [from, setFrom] = useState(RANGES[1]!.from());
  const [to, setTo] = useState(isoDate(new Date()));
  const query = `from=${from}T00:00:00Z&to=${to}T23:59:59Z`;
  const { data: locations } = useApi<VisitorLocation[]>('/api/visitors/locations');
  const { data: counts, loading, error, reload } = useApi<VisitorCount[]>(`/api/visitors/counts?${query}`);
  const stats = useApi<Stats>(`/api/visitors/stats?${query}`);
  const plans = useApi<PlanningEvent[]>(mayCreate ? '/api/planning/events?range=past&tool=visitors' : null);
  const [open, setOpen] = useState<Open | null>(() => (params.get('new') && mayCreate ? { kind: 'new', plan: null } : null));
  const show = (next: Open) => confirmLeave() && setOpen(next);
  const close = () => {
    setOpen(null);
    if (params.size) setParams({}, { replace: true });
  };

  const usedLocationIds = new Set(counts?.flatMap((c) => c.values.map((v) => v.locationId)));
  // Steht rechts eine Erfassung offen, stehen die Zahlen pro Ort dort
  const compact = useWide() && Boolean(open);
  const columns = compact ? [] : (locations ?? []).filter((l) => l.active || usedLocationIds.has(l.id));
  const openId = open?.kind === 'edit' ? open.count.id : null;
  const editable = can('visitors', 'edit');
  /** Vergangene Pläne der letzten Wochen, die noch niemand erfasst hat */
  const missing = (plans.data ?? []).filter((p) => !p.linked && p.startsAt && Date.now() - new Date(p.startsAt).getTime() < 35 * DAY).slice(0, 5);
  const refresh = () => {
    void reload();
    void stats.reload();
    void plans.reload();
  };
  const remove = async (c: VisitorCount) => {
    await api.del(`/api/visitors/counts/${c.id}`);
    if (openId === c.id) close();
    refresh();
  };

  const table = error ? (
    <Alert>{error.message}</Alert>
  ) : loading && !counts ? (
    <Spinner />
  ) : !counts?.length ? (
    <Empty icon={Users} title={tr('Keine Erfassungen')}>
      {tr('Im gewählten Zeitraum wurden keine Besucher erfasst.')}
    </Empty>
  ) : (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>{tr('Datum')}</th>
            <th>{tr('Event')}</th>
            {columns.map((l) => (
              <th key={l.id} className="num">
                {l.name}
              </th>
            ))}
            <th className="num">{tr('Livestream')}</th>
            <th className="num">{tr('Total')}</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {counts.map((c) => {
            const onSite = c.values.reduce((s, v) => s + v.value, 0);
            const ls = c.livestreamEnabled ? (c.livestreamCount ?? 0) : 0;
            return (
              <tr key={c.id} className={`${editable ? 'clickable' : ''} ${c.id === openId ? 'selected' : ''}`} onClick={() => editable && c.id !== openId && show({ kind: 'edit', count: c })}>
                <td className="nowrap">{fmtDate(c.eventDate)}</td>
                <td>
                  {editable ? (
                    <button type="button" className="link-button cell-title">
                      {c.eventTitle}
                    </button>
                  ) : (
                    <div className="cell-title">{c.eventTitle}</div>
                  )}
                  {c.notes && <div className="cell-sub">{c.notes}</div>}
                  {c.imported && !c.planId && <Badge plain>{tr('Importiert')}</Badge>}
                </td>
                {columns.map((l) => (
                  <td key={l.id} className="num">
                    {fmtNumber(c.values.find((v) => v.locationId === l.id)?.value)}
                  </td>
                ))}
                <td className="num" title={c.livestreamMode === 'views' ? tr('Aufrufe') : tr('Gleichzeitige Zuschauer')}>
                  {c.livestreamEnabled ? fmtNumber(c.livestreamCount) : '–'}
                </td>
                <td className="num">
                  <b>{fmtNumber(onSite + ls)}</b>
                </td>
                <td onClick={(e) => e.stopPropagation()}>
                  <div className="actions">
                    {can('visitors', 'delete') && (
                      <ConfirmButton icon={Trash2} title={tr('Löschen')} aria-label={tr('Erfassung {eventTitle} löschen', { eventTitle: c.eventTitle })} question={tr('Erfassung „{eventTitle}“ löschen?', { eventTitle: c.eventTitle })} onConfirm={() => remove(c)}>
                        {null}
                      </ConfirmButton>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
  const todo = missing.length > 0 && (
    <Card title={tr('Noch nicht erfasst')}>
      <div className="stack" style={{ gap: 6 }}>
        {missing.map((p) => (
          <div key={p.id} className={`todo-row ${open?.kind === 'new' && open.plan?.id === p.id ? 'selected' : ''}`}>
            <span>
              <span className="cell-title">{p.title}</span>
              <small className="muted">{fmtDate(p.startsAt)}</small>
            </span>
            <Button size="small" icon={Plus} onClick={() => show({ kind: 'new', plan: p })}>
              {tr('Erfassen')}
            </Button>
          </div>
        ))}
      </div>
    </Card>
  );
  const selectEvent = (id: string) => {
    const count = counts?.find((c) => c.id === id);
    if (count && editable && id !== openId) show({ kind: 'edit', count });
  };
  const overview = stats.error ? (
    <Alert>{stats.error.message}</Alert>
  ) : !stats.data ? (
    <Spinner />
  ) : (
    <>
      <KeyFigures stats={stats.data} />
      <Card title={tr('Besucher pro Event')}>
        <EventChart stats={stats.data} selected={openId} onSelect={selectEvent} />
      </Card>
    </>
  );

  return (
    <>
      <PageHeader title={tr('Besucherzähler')} description={tr('Besucher vor Ort und im Livestream erfassen und auswerten.')}>
        <a className="btn" href={`/api/visitors/export.xlsx?${query}`}>
          <Download size={16} />{' '}{tr('Excel')}
        </a>
        {mayCreate && (
          <Button variant="primary" icon={Plus} onClick={() => show({ kind: 'new', plan: null })}>
            {tr('Besucher erfassen')}
          </Button>
        )}
      </PageHeader>
      {locations && locations.length === 0 && (
        <Alert kind="warning">
          {tr('Es sind noch keine Orte definiert.')}{' '}<Link to="/settings/visitors">{tr('In den Einstellungen Orte anlegen')}</Link>
        </Alert>
      )}
      <Workspace>
        <div className="split-col">
          <div className="row between">
            <div className="chips" style={{ margin: 0 }}>
              {RANGES.map((x) => {
                const active = from === x.from() && to === isoDate(new Date());
                return (
                  <button
                    key={x.key}
                    type="button"
                    className={`chip ${active ? 'active' : ''}`}
                    aria-pressed={active}
                    onClick={() => {
                      setFrom(x.from());
                      setTo(isoDate(new Date()));
                    }}
                  >
                    {x.label}
                  </button>
                );
              })}
            </div>
            <div className="row" style={{ flexWrap: 'nowrap' }}>
              <input type="date" aria-label={tr('Von')} value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} style={{ width: 150 }} />
              <span>–</span>
              <input type="date" aria-label={tr('Bis')} value={to} onChange={(e) => e.target.value && setTo(e.target.value)} style={{ width: 150 }} />
            </div>
          </div>
          {wide ? (
            <>
              {overview}
              <div className="split wide-left">
                <Card title={tr('Erfassungen')}>{table}</Card>
                <div className="split-col">
                  {todo}
                  {stats.data && <Breakdown stats={stats.data} />}
                </div>
              </div>
            </>
          ) : (
            <>
              <Tabs
                tabs={[
                  { key: 'list', label: tr('Erfassungen') },
                  { key: 'stats', label: tr('Statistik') },
                ]}
                value={tab}
                onChange={setTab}
              />
              {tab === 'list' ? (
                <>
                  {todo}
                  <Card>{table}</Card>
                </>
              ) : (
                <>
                  {overview}
                  {stats.data && <Breakdown stats={stats.data} />}
                </>
              )}
            </>
          )}
        </div>
        {open && locations && (
          <CountPanel
            key={open.kind === 'edit' ? open.count.id : `new-${open.plan?.id ?? ''}`}
            count={open.kind === 'edit' ? open.count : null}
            plan={open.kind === 'new' ? open.plan : null}
            locations={locations}
            onClose={close}
            onSaved={() => {
              close();
              refresh();
            }}
          />
        )}
      </Workspace>
    </>
  );
}

function KeyFigures({ stats: { summary: s } }: { stats: Stats }) {
  return (
    <div className="key-figures">
      <Stat label={tr('Events')} value={fmtNumber(s.events)} />
      <Stat label={tr('Ø vor Ort')} value={fmtNumber(s.avgOnSite)} />
      <Stat label={tr('Ø Livestream')} value={fmtNumber(s.avgLivestream)} />
      <Stat label={tr('Ø Total')} value={fmtNumber(s.avgTotal)} />
      <Stat label={tr('Total Besuche')} value={fmtNumber(s.total)} />
      {s.maxEvent && <Stat label={tr('Höchstwert ({date})', { date: fmtDate(s.maxEvent.date, false) })} value={fmtNumber(s.maxEvent.total)} />}
    </div>
  );
}

function EventChart({ stats, selected, onSelect }: { stats: Stats; selected: string | null; onSelect: (id: string) => void }) {
  const series = [
    ...stats.perLocation.filter((l) => l.entries > 0).map((l, i) => ({ key: l.id, label: l.name, color: COLORS[i % COLORS.length]! })),
    { key: 'livestream', label: tr('Livestream'), color: LIVESTREAM_COLOR },
  ];
  return (
    <BarChart
      series={series}
      selected={stats.events.findIndex((e) => e.id === selected)}
      onSelect={(i) => onSelect(stats.events[i]!.id)}
      data={stats.events.map((e) => ({
        label: new Date(e.date).toLocaleDateString(locale(), { day: '2-digit', month: '2-digit', year: '2-digit' }),
        title: e.title,
        values: { ...e.values, livestream: e.livestream },
      }))}
    />
  );
}

function Breakdown({ stats }: { stats: Stats }) {
  return (
    <>
      <Card title={tr('Pro Ort')}>
        <table>
          <thead>
            <tr>
              <th>{tr('Ort')}</th>
              <th className="num">Ø</th>
              <th className="num">{tr('Max.')}</th>
              <th className="num">{tr('Summe')}</th>
            </tr>
          </thead>
          <tbody>
            {stats.perLocation.map((l) => (
              <tr key={l.id}>
                <td>
                  {l.name} {!l.active && <small>{tr('(inaktiv)')}</small>}
                </td>
                <td className="num">{fmtNumber(l.avg)}</td>
                <td className="num">{fmtNumber(l.max)}</td>
                <td className="num">{fmtNumber(l.sum)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <Card title={tr('Pro Monat')}>
        <table>
          <thead>
            <tr>
              <th>{tr('Monat')}</th>
              <th className="num">{tr('Events')}</th>
              <th className="num">{tr('Ø vor Ort')}</th>
              <th className="num">{tr('Ø Total')}</th>
            </tr>
          </thead>
          <tbody>
            {[...stats.perMonth].reverse().map((m) => (
              <tr key={m.month}>
                <td>{m.month}</td>
                <td className="num">{m.events}</td>
                <td className="num">{fmtNumber(m.avgOnSite)}</td>
                <td className="num">{fmtNumber(m.avgTotal)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="card stat">
      <div className="value">{value}</div>
      <div className="label">{label}</div>
    </div>
  );
}

function CountPanel({
  count,
  plan,
  locations,
  onClose,
  onSaved,
}: {
  count: VisitorCount | null;
  /** Neue Erfassung direkt zu diesem Plan */
  plan: PlanningEvent | null;
  locations: VisitorLocation[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { data: settings } = useApi<{ livestreamEnabled: boolean; livestreamMode: 'concurrent' | 'views' }>('/api/settings/visitors');
  const [step, setStep] = useState<'event' | 'form'>(count ? 'form' : 'event');
  const [eventId, setEventId] = useState<string | null>(count?.planId ?? null);
  const [planTitle, setPlanTitle] = useState<string | null>(null);
  const [title, setTitle] = useState(count?.eventTitle ?? '');
  const [date, setDate] = useState(toLocalInput(count?.eventDate ?? null));
  const [values, setValues] = useState<Record<string, string>>(Object.fromEntries((count?.values ?? []).map((v) => [v.locationId, String(v.value)])));
  const [lsEnabled, setLsEnabled] = useState(count?.livestreamEnabled ?? false);
  const [lsCount, setLsCount] = useState(count?.livestreamCount != null ? String(count.livestreamCount) : '');
  const [lsVideoId, setLsVideoId] = useState<string | null>(count?.livestreamVideoId ?? null);
  const [lsInfo, setLsInfo] = useState<string | null>(null);
  const [notes, setNotes] = useState(count?.notes ?? '');
  const [showBroadcasts, setShowBroadcasts] = useState(false);
  const save = useAction();
  const ls = useAction();
  const visible = locations.filter((l) => l.active || values[l.id] !== undefined);

  useEffect(() => {
    if (!count && settings) setLsEnabled(settings.livestreamEnabled);
  }, [settings, count]);

  const fetchLivestream = async (opts: { eventId?: string | null; videoId?: string | null }) => {
    const res = await ls.run(() => api.post<{ found: boolean; videoId?: string; count: number | null; message?: string; title?: string }>('/api/visitors/livestream-count', opts));
    if (!res) return;
    if (res.found) {
      setLsVideoId(res.videoId ?? null);
      if (res.count != null) setLsCount(String(res.count));
    }
    setLsInfo(res.message ?? (res.found ? tr('Wert von YouTube übernommen{text}', { text: res.title ? ` ${tr('(„{title}“)', { title: res.title })}` : '' }) : null));
  };

  const chooseEvent = (ev: PlanningEvent) => {
    setEventId(ev.id);
    setTitle(ev.title);
    setDate(toLocalInput(ev.startsAt));
    setStep('form');
    if (lsEnabled || settings?.livestreamEnabled) void fetchLivestream({ eventId: ev.id });
  };

  const submit = async () => {
    const body = {
      eventId,
      eventTitle: title,
      eventDate: fromLocalInput(date),
      values: Object.entries(values)
        .filter(([, v]) => v !== '')
        .map(([locationId, v]) => ({ locationId, value: Math.max(0, Math.round(Number(v))) })),
      livestreamEnabled: lsEnabled,
      livestreamMode: settings?.livestreamMode ?? 'concurrent',
      livestreamVideoId: lsVideoId,
      livestreamCount: lsCount === '' ? null : Math.round(Number(lsCount)),
      notes: notes || null,
    };
    const ok = await save.run(() => (count ? api.patch(`/api/visitors/counts/${count.id}`, body) : api.post('/api/visitors/counts', body)));
    if (ok) onSaved();
  };

  // Plan steht schon fest: direkt zum Formular, sobald die Einstellungen geladen sind
  const ready = Boolean(settings);
  useEffect(() => {
    if (plan && ready) chooseEvent(plan);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  /** Vergleich mit dem geladenen Stand; bei einer neuen Erfassung zählt, ob schon etwas eingetragen ist */
  const entered = (list: [string, string][]) => JSON.stringify(list.filter(([, v]) => v !== '').sort());
  const filled = entered(Object.entries(values));
  const dirty = count
    ? title !== count.eventTitle ||
      date !== toLocalInput(count.eventDate) ||
      eventId !== count.planId ||
      notes !== (count.notes ?? '') ||
      lsEnabled !== count.livestreamEnabled ||
      lsCount !== (count.livestreamCount != null ? String(count.livestreamCount) : '') ||
      filled !== entered(count.values.map((v) => [v.locationId, String(v.value)]))
    : filled !== '[]' || Boolean(notes);

  const onSiteTotal = Object.values(values).reduce((s, v) => s + (Number(v) || 0), 0);

  return (
    <Panel
      title={count ? tr('Erfassung bearbeiten') : tr('Besucher erfassen')}
      dirty={dirty && !save.busy}
      onClose={onClose}
      wide={step === 'event'}
      footer={
        step === 'form' ? (
          <>
            {!count && <Button onClick={() => setStep('event')}>{tr('Anderer Plan')}</Button>}
            <Button variant="primary" busy={save.busy} onClick={submit} disabled={!title || !date || (!count && !eventId)}>
              {tr('Speichern')}
            </Button>
          </>
        ) : null
      }
    >
      {step === 'event' ? (
        <>
          <p className="muted">{tr('Wähle den Plan, zu dem die Besucherzahlen gehören. Jeder Plan kann nur einmal erfasst werden.')}</p>
          <EventPicker tool="visitors" ownId={count?.id} defaultRange="past" value={eventId} onChange={chooseEvent} />
        </>
      ) : (
        <>
          <Alert>{save.error}</Alert>
          {count && (
            <Field label={tr('Plan')} hint={tr('Titel und Datum der Erfassung bleiben beim Verknüpfen unverändert')}>
              <PlanLink
                tool="visitors"
                ownId={count.id}
                value={eventId ? { id: eventId, title: eventId === count.planId ? count.eventTitle : planTitle } : null}
                onChange={(plan) => {
                  setEventId(plan?.id ?? null);
                  setPlanTitle(plan?.title ?? null);
                }}
              />
            </Field>
          )}
          <div className="grid grid-2">
            <Field label={tr('Event')}>
              <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} />
            </Field>
            <Field label={tr('Datum / Zeit')}>
              <input type="datetime-local" value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
          </div>
          <div className="grid grid-3">
            {visible.map((l) => (
              <Field key={l.id} label={l.name}>
                <input type="number" min={0} inputMode="numeric" aria-label={l.name} autoFocus={!count && l.id === visible[0]?.id} value={values[l.id] ?? ''} onChange={(e) => setValues({ ...values, [l.id]: e.target.value })} />
              </Field>
            ))}
          </div>
          <div className="muted">{rich('Vor Ort total: {b}', { b: <b>{onSiteTotal}</b> })}</div>
          <div className="card-subtle">
            <Checkbox
              checked={lsEnabled}
              onChange={(v) => {
                setLsEnabled(v);
                if (v && !lsCount && eventId) void fetchLivestream({ eventId });
              }}
              label={<b>{tr('Livestream ({text})', { text: settings?.livestreamMode === 'views' ? tr('Aufrufe') : tr('gleichzeitige Zuschauer') })}</b>}
            />
            {lsEnabled && (
              <div className="stack" style={{ marginTop: 10 }}>
                <div className="row" style={{ flexWrap: 'nowrap' }}>
                  <input type="number" min={0} value={lsCount} onChange={(e) => setLsCount(e.target.value)} style={{ maxWidth: 140 }} />
                  <Button size="small" icon={RefreshCw} busy={ls.busy} onClick={() => fetchLivestream({ eventId, videoId: lsVideoId })} disabled={!eventId && !lsVideoId}>
                    {tr('Von YouTube lesen')}
                  </Button>
                  <Button size="small" variant="ghost" onClick={() => setShowBroadcasts((s) => !s)}>
                    {tr('Stream wählen')}
                  </Button>
                </div>
                {(lsInfo || ls.error) && <small>{ls.error ?? lsInfo}</small>}
                {showBroadcasts && (
                  <BroadcastSelect
                    value={lsVideoId}
                    onChange={(id) => {
                      setShowBroadcasts(false);
                      void fetchLivestream({ videoId: id });
                    }}
                  />
                )}
              </div>
            )}
          </div>
          <Field label={tr('Notizen')}>
            <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
        </>
      )}
    </Panel>
  );
}

function BroadcastSelect({ value, onChange }: { value: string | null; onChange: (id: string) => void }) {
  const { data, loading } = useApi<{ id: string; title: string; date: string | null }[]>('/api/visitors/broadcasts');
  if (loading) return <Spinner />;
  return (
    <div className="scroll-list" style={{ maxHeight: 220 }}>
      {(data ?? []).map((b) => (
        <button key={b.id} type="button" className={`list-item ${value === b.id ? 'selected' : ''}`} onClick={() => onChange(b.id)}>
          <div>
            <div style={{ fontWeight: 600 }}>{b.title}</div>
            <small>{fmtDate(b.date)}</small>
          </div>
        </button>
      ))}
    </div>
  );
}

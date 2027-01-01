import { locale, rich, tr } from '../lib/i18n';
import { ArrowRight, Lock, Plus } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { BarChart } from '../components/BarChart';
import { TOOL_META } from '../components/Layout';
import { Alert, Badge, Card, Empty, PageHeader, Spinner } from '../components/ui';
import { useApi, type ApiError } from '../lib/api';
import { useCan, useMe } from '../lib/auth';
import { fmtDate, fmtNumber, isoDate } from '../lib/format';
import type { Broadcast, Podcast, ToolKey, VisitorCount } from '../lib/types';
import { today } from '../lib/rental';
import { period, rentalState, type RentalSummary } from './rental/shared';
import { ARTICLE_STATUS, type Article, type DefectReport } from './material/shared';
import type { WikiOverview } from './wiki/types';

function greeting() {
  const h = new Date().getHours();
  return h < 11 ? tr('Guten Morgen') : h < 18 ? tr('Guten Tag') : tr('Guten Abend');
}

/** Je Tool eine Kachel mit dem, was gerade wichtig ist */
const WIDGETS: Record<ToolKey, () => ReactNode> = {
  livestream: LivestreamWidget,
  podcast: PodcastWidget,
  visitors: VisitorsWidget,
  material: MaterialWidget,
  rental: RentalWidget,
  wiki: WikiWidget,
  passwords: PasswordsWidget,
};

export function Dashboard() {
  const { me } = useMe();
  const tools = me.tools.filter((t) => me.permissions[t.key]?.includes('view'));
  return (
    <>
      <PageHeader title={`${greeting()}, ${me.user.name.split(' ')[0]}`} description={me.tenant.name} />
      {tools.length === 0 ? (
        <Card>
          <Empty icon={Lock} title={tr('Noch keine Tools freigegeben')}>
            {tr('Ein Administrator deiner Gemeinde kann dir Zugriff geben.')}
          </Empty>
        </Card>
      ) : (
        <div className="dashboard">
          {tools.map((t) => {
            const ToolWidget = WIDGETS[t.key];
            return <ToolWidget key={t.key} />;
          })}
        </div>
      )}
    </>
  );
}

function Widget({ tool, action, error, loading, children }: { tool: ToolKey; action?: { to: string; label: string }; error?: ApiError | null; loading?: boolean; children: ReactNode }) {
  const { me } = useMe();
  const { icon: Icon, path } = TOOL_META[tool];
  return (
    <section className="card widget">
      <div className="widget-head">
        <Link to={path}>
          <span className="icon-tile">
            <Icon size={18} strokeWidth={1.8} />
          </span>
          <h2>{me.tools.find((t) => t.key === tool)?.label}</h2>
          <ArrowRight size={16} />
        </Link>
        {action && (
          <Link className="btn small" to={action.to}>
            <Plus size={15} /> {action.label}
          </Link>
        )}
      </div>
      <div className="widget-body">
        {error ? (
          error.code === 'no-streaming' ? (
            <p className="muted">{tr('Noch kein YouTube-Kanal verbunden.')}</p>
          ) : (
            <Alert>{error.message}</Alert>
          )
        ) : loading ? (
          <Spinner />
        ) : (
          children
        )}
      </div>
    </section>
  );
}

function WidgetRow({ to, title, sub, aside }: { to: string; title: ReactNode; sub?: ReactNode; aside?: ReactNode }) {
  return (
    <Link to={to} className="widget-row">
      <span>
        <span className="cell-title">{title}</span>
        {sub && <small className="muted">{sub}</small>}
      </span>
      {aside}
    </Link>
  );
}

function LivestreamWidget() {
  const can = useCan();
  const { data, error } = useApi<{ items: Broadcast[] }>('/api/livestreams?status=upcoming');
  return (
    <Widget tool="livestream" error={error} loading={!data} action={can('livestream', 'create') && !error ? { to: '/livestream?new=1', label: tr('Livestream') } : undefined}>
      {data?.items.length ? (
        data.items.slice(0, 4).map((b) => <WidgetRow key={b.id} to="/livestream" title={b.title} sub={fmtDate(b.scheduledStart)} aside={<Badge color="blue">{tr('Geplant')}</Badge>} />)
      ) : (
        <p className="muted">{tr('Es ist kein Livestream geplant.')}</p>
      )}
    </Widget>
  );
}

const PODCAST_STATUS: Record<Podcast['status'], ReactNode> = {
  queued: <Badge color="yellow">{tr('Wartet')}</Badge>,
  processing: <Badge color="blue">{tr('In Arbeit')}</Badge>,
  published: null,
  failed: <Badge color="red">{tr('Fehlgeschlagen')}</Badge>,
};

function PodcastWidget() {
  const can = useCan();
  const { data, error } = useApi<Podcast[]>('/api/podcasts');
  return (
    <Widget tool="podcast" error={error} loading={!data} action={can('podcast', 'create') ? { to: '/podcast/new', label: tr('Podcast') } : undefined}>
      {data?.length ? (
        data
          .slice(0, 4)
          .map((p) => (
            <WidgetRow key={p.id} to={`/podcast?open=${p.id}`} title={p.title} sub={[fmtDate(p.publishedAt ?? p.createdAt, false), p.speaker].filter(Boolean).join(' · ')} aside={PODCAST_STATUS[p.status]} />
          ))
      ) : (
        <p className="muted">{tr('Noch keine Podcasts.')}</p>
      )}
    </Widget>
  );
}

function VisitorsWidget() {
  const can = useCan();
  const from = isoDate(new Date(Date.now() - 120 * 86_400_000));
  const { data, error } = useApi<VisitorCount[]>(`/api/visitors/counts?from=${from}T00:00:00Z&to=${isoDate(new Date())}T23:59:59Z`);
  const rows = [...(data ?? [])]
    .sort((a, b) => a.eventDate.localeCompare(b.eventDate))
    .slice(-12)
    .map((c) => ({
      label: new Date(c.eventDate).toLocaleDateString(locale(), { day: '2-digit', month: '2-digit' }),
      title: c.eventTitle,
      values: { onSite: c.values.reduce((s, v) => s + v.value, 0), livestream: c.livestreamEnabled ? (c.livestreamCount ?? 0) : 0 },
    }));
  const last = rows.at(-1);
  return (
    <Widget tool="visitors" error={error} loading={!data} action={can('visitors', 'create') ? { to: '/visitors?new=1', label: tr('Erfassen') } : undefined}>
      {last ? (
        <>
          <p style={{ margin: 0 }}>
            {rich('Zuletzt {b} Besucher {text}', { b: <b>{fmtNumber(last.values.onSite + last.values.livestream)}</b>, text: <span className="muted">({last.title})</span> })}
          </p>
          <BarChart
            height={150}
            data={rows}
            series={[
              { key: 'onSite', label: tr('Vor Ort'), color: 'var(--chart-1)' },
              { key: 'livestream', label: tr('Livestream'), color: 'var(--chart-5)' },
            ]}
          />
        </>
      ) : (
        <p className="muted">{tr('In den letzten vier Monaten wurde nichts erfasst.')}</p>
      )}
    </Widget>
  );
}

function MaterialWidget() {
  const can = useCan();
  const { data: reports, error } = useApi<DefectReport[]>('/api/material/reports');
  const { data: articles } = useApi<Article[]>('/api/material/articles');
  const open = (reports ?? []).filter((r) => r.status !== 'resolved');
  const broken = (articles ?? []).filter((a) => (a.status === 'defect' || a.status === 'repair') && !open.some((r) => r.articleId === a.id));
  return (
    <Widget tool="material" error={error} loading={!reports || !articles} action={can('material', 'create') ? { to: '/material?article=new', label: tr('Artikel') } : undefined}>
      {open.slice(0, 4).map((r) => (
        <WidgetRow
          key={r.id}
          to={`/material?tab=reports&report=${r.id}`}
          title={r.article?.name ?? r.itemText ?? tr('Unbekanntes Gerät')}
          sub={r.description}
          aside={r.status === 'open' ? <Badge color="red">{tr('Gemeldet')}</Badge> : <Badge color="yellow">{tr('In Bearbeitung')}</Badge>}
        />
      ))}
      {broken.slice(0, Math.max(0, 4 - open.length)).map((a) => (
        <WidgetRow key={a.id} to={`/material?article=${a.id}`} title={a.name} aside={<Badge color={ARTICLE_STATUS[a.status].color}>{ARTICLE_STATUS[a.status].label}</Badge>} />
      ))}
      {!open.length && !broken.length && <p className="muted">{articles?.length ? tr('Keine Defekte und keine offenen Meldungen.') : tr('Noch kein Material erfasst.')}</p>}
    </Widget>
  );
}

function RentalWidget() {
  const can = useCan();
  const { data, error } = useApi<RentalSummary[]>('/api/rental/rentals');
  const now = today();
  const state = (r: RentalSummary) => rentalState(r, now);
  const overdue = (data ?? []).filter((r) => state(r).label === tr('Überfällig'));
  const next = (data ?? []).filter((r) => r.status !== 'cancelled' && r.endDate >= now && !overdue.includes(r)).sort((a, b) => a.startDate.localeCompare(b.startDate));
  const shown = [...overdue, ...next].slice(0, 4);
  return (
    <Widget tool="rental" error={error} loading={!data} action={can('rental', 'create') ? { to: '/material?tab=rentals&rental=new', label: tr('Vermietung') } : undefined}>
      {shown.map((r) => (
        <WidgetRow key={r.id} to={`/material?tab=rentals&rental=${r.id}`} title={r.title} sub={[period(r.startDate, r.endDate), r.customer].filter(Boolean).join(' · ')} aside={<Badge color={state(r).color}>{state(r).label}</Badge>} />
      ))}
      {!shown.length && <p className="muted">{tr('Keine aktuellen Vermietungen.')}</p>}
    </Widget>
  );
}

function WikiWidget() {
  const can = useCan();
  const { data, error } = useApi<WikiOverview>('/api/wiki');
  const recent = [...(data?.pages ?? [])].sort((a, b) => b.editedAt.localeCompare(a.editedAt)).slice(0, 4);
  return (
    <Widget tool="wiki" error={error} loading={!data} action={can('wiki', 'create') && data?.spaces.length ? { to: '/wiki?new=1', label: tr('Seite') } : undefined}>
      {recent.length ? (
        recent.map((p) => <WidgetRow key={p.id} to={`/wiki/${p.id}`} title={p.title} sub={`${fmtDate(p.editedAt, false)} · ${p.updatedBy}`} />)
      ) : (
        <p className="muted">{tr('Noch keine Seiten.')}</p>
      )}
    </Widget>
  );
}

function PasswordsWidget() {
  const can = useCan();
  const { data, error } = useApi<{ categories: { id: string; name: string; count: number }[]; entries: unknown[] }>('/api/passwords');
  const top = [...(data?.categories ?? [])]
    .filter((c) => c.count)
    .sort((a, b) => b.count - a.count)
    .slice(0, 4);
  return (
    <Widget tool="passwords" error={error} loading={!data} action={can('passwords', 'create') ? { to: '/passwords?new=1', label: tr('Eintrag') } : undefined}>
      {top.map((c) => (
        <WidgetRow key={c.id} to={`/passwords?category=${c.id}`} title={c.name} aside={<small className="muted">{c.count === 1 ? '1 Eintrag' : tr('{count} Einträge', { count: c.count })}</small>} />
      ))}
      {!top.length && <p className="muted">{data?.entries.length ? tr('{n} Einträge, noch ohne Kategorien.', { n: data.entries.length }) : tr('Noch keine Einträge.')}</p>}
    </Widget>
  );
}

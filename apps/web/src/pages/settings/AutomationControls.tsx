import { rich, tr } from '../../lib/i18n';
import { CalendarPlus, FlaskConical, UserCheck } from 'lucide-react';
import { useState } from 'react';
import { Alert, Badge, Button, Field, Saved } from '../../components/ui';
import { api, useAction, useApi } from '../../lib/api';
import { useCan, useMe } from '../../lib/auth';
import { fmtDate } from '../../lib/format';

/** Gemeinsame Bedienelemente der Automatiken (Livestreams aus Plänen, Podcasts aus Livestreams) */

export interface LogEntry {
  planId: string;
  title: string;
  startsAt: string | null;
  action: 'created' | 'skipped' | 'failed' | 'planned';
  reason?: string;
  streamTitle?: string;
  scheduledStart?: string | null;
  url?: string;
}

export interface RunResult {
  created: number;
  skipped: number;
  error?: string;
  log: LogEntry[];
}

export interface Run {
  id: string;
  manual: boolean;
  startedAt: string;
  finishedAt: string | null;
  created: number;
  skipped: number;
  error: string | null;
  log: LogEntry[] | null;
}

const ACTION: Record<LogEntry['action'], { label: string; color: 'green' | 'red' | 'blue' | 'yellow' | undefined }> = {
  created: { label: tr('Erstellt'), color: 'green' },
  planned: { label: tr('Wird erstellt'), color: 'blue' },
  skipped: { label: tr('Übersprungen'), color: undefined },
  failed: { label: tr('Fehler'), color: 'red' },
};

export interface AutomationLabels {
  /** z.B. "Livestream(s)" */
  plural: string;
  /** Spaltentitel: Quelle (Plan bzw. Livestream) und Ergebnis (Livestream bzw. Podcast) */
  source: string;
  target: string;
  /** Link (url) gehört zur Quelle (Video) statt zum Ergebnis (Stream) */
  urlOnSource?: boolean;
  empty: string;
}

export function AutomationControls<T extends { auto: { enabled: boolean; userId: string } }>({
  tool,
  form,
  onSaved,
  labels,
}: {
  tool: 'livestream' | 'podcast';
  form: T;
  onSaved: (settings: T) => void;
  labels: AutomationLabels;
}) {
  const can = useCan();
  const { me } = useMe();
  const base = tool === 'podcast' ? '/api/podcasts/auto' : '/api/livestreams/auto';
  const { data: info, reload } = useApi<{ user: { id: string; name: string } | null; runs: Run[] }>(base);
  const [result, setResult] = useState<{ dryRun: boolean; data: RunResult } | null>(null);
  const [openRun, setOpenRun] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const test = useAction();
  const run = useAction();
  const save = useAction();
  const auto = form.auto;

  const doSave = async (takeOver = false) => {
    setSaved(false);
    const res = await save.run(() => api.put<T>(`/api/settings/${tool}`, { ...form, auto: { ...auto, takeOver } }));
    if (res) {
      onSaved(res);
      setSaved(true);
      void reload();
    }
  };

  const execute = async (dryRun: boolean) => {
    setResult(null);
    const action = dryRun ? test : run;
    const res = await action.run(() => api.post<RunResult>(`${base}/run`, { dryRun }));
    if (res) setResult({ dryRun, data: res });
    if (!dryRun) void reload();
  };

  return (
    <>
      {info?.user && auto.userId && (
        <p className="muted">
          {rich('Läuft im Namen von {b} (Zugriff auf das Planungstool).', { b: <b>{info.user.name}</b> })}
        </p>
      )}
      <Alert>{save.error}</Alert>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <Button variant="primary" busy={save.busy} onClick={() => void doSave()}>
          {tr('Speichern')}
        </Button>
        {auto.enabled && auto.userId && info?.user && info.user.id !== me.user.id && can(tool, 'create') && (
          <Button icon={UserCheck} onClick={() => void doSave(true)} title={tr('Die Automatik läuft danach mit deinem Zugang zum Planungstool')}>
            {tr('In meinem Namen ausführen')}
          </Button>
        )}
        <Saved show={saved} />
      </div>
      {can(tool, 'create') && auto.userId && (
        <>
          <Alert>{test.error ?? run.error}</Alert>
          <div className="row">
            <Button icon={FlaskConical} busy={test.busy} onClick={() => void execute(true)} title={tr('Zeigt, was jetzt erstellt würde, ohne etwas zu ändern')}>
              {tr('Testlauf')}
            </Button>
            <Button icon={CalendarPlus} busy={run.busy} onClick={() => void execute(false)}>
              {tr('Jetzt ausführen')}
            </Button>
          </div>
        </>
      )}
      {result && (
        <div className="stack">
          {result.data.error && <Alert>{result.data.error}</Alert>}
          <Alert kind="info">
            {result.dryRun
              ? tr('Testlauf: {n} {plural} würden erstellt, {skipped} übersprungen.', { n: result.data.log.filter((l) => l.action === 'planned').length, plural: labels.plural, skipped: result.data.skipped })
              : tr('{created} {plural} erstellt, {skipped} übersprungen.', { created: result.data.created, plural: labels.plural, skipped: result.data.skipped })}
          </Alert>
          <LogTable log={result.data.log} labels={labels} />
        </div>
      )}
      {info && info.runs.length > 0 && (
        <Field label={tr('Letzte Läufe')}>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{tr('Zeit')}</th>
                  <th>{tr('Erstellt')}</th>
                  <th>{tr('Übersprungen')}</th>
                  <th>{tr('Hinweis')}</th>
                </tr>
              </thead>
              <tbody>
                {info.runs.map((r) => (
                  <RunRow key={r.id} run={r} labels={labels} open={openRun === r.id} onToggle={() => setOpenRun(openRun === r.id ? null : r.id)} />
                ))}
              </tbody>
            </table>
          </div>
        </Field>
      )}
    </>
  );
}

function RunRow({ run, open, onToggle, labels }: { run: Run; open: boolean; onToggle: () => void; labels: AutomationLabels }) {
  return (
    <>
      <tr>
        <td style={{ whiteSpace: 'nowrap' }}>
          {fmtDate(run.startedAt)} {run.manual && <small className="muted">{tr('(manuell)')}</small>}
        </td>
        <td>{run.created}</td>
        <td>{run.skipped}</td>
        <td>
          {run.error ? <span style={{ color: 'var(--danger)' }}>{run.error}</span> : !run.finishedAt ? tr('Läuft …') : ''}{' '}
          {run.log && run.log.length > 0 && (
            <Button size="small" variant="ghost" onClick={onToggle}>
              {open ? tr('Ausblenden') : tr('Details')}
            </Button>
          )}
        </td>
      </tr>
      {open && run.log && (
        <tr>
          <td colSpan={4}>
            <LogTable log={run.log} labels={labels} />
          </td>
        </tr>
      )}
    </>
  );
}

function LogTable({ log, labels }: { log: LogEntry[]; labels: AutomationLabels }) {
  if (!log.length) return <p className="muted">{labels.empty}</p>;
  return (
    <div className="table-wrap" style={{ maxHeight: 320, overflowY: 'auto' }}>
      <table>
        <thead>
          <tr>
            <th>{labels.source}</th>
            <th>{labels.target}</th>
            <th>{tr('Status')}</th>
          </tr>
        </thead>
        <tbody>
          {log.map((l) => (
            <tr key={l.planId}>
              <td>
                <div>
                  {labels.urlOnSource && l.url ? (
                    <a className="title-link" href={l.url} target="_blank" rel="noreferrer">
                      {l.title}
                    </a>
                  ) : (
                    l.title
                  )}
                </div>
                <small className="muted">{fmtDate(l.startsAt)}</small>
              </td>
              <td>
                {l.streamTitle ? (
                  <>
                    <div>
                      {l.url && !labels.urlOnSource ? (
                        <a className="title-link" href={l.url} target="_blank" rel="noreferrer">
                          {l.streamTitle}
                        </a>
                      ) : (
                        l.streamTitle
                      )}
                    </div>
                    {l.scheduledStart && <small className="muted">{tr('Start {scheduledStart}', { scheduledStart: fmtDate(l.scheduledStart) })}</small>}
                  </>
                ) : (
                  '–'
                )}
              </td>
              <td style={{ maxWidth: 280 }}>
                <Badge color={ACTION[l.action].color}>{ACTION[l.action].label}</Badge>
                {l.reason && (
                  <div>
                    <small className="muted">{l.reason}</small>
                  </div>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

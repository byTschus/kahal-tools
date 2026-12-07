import { CalendarPlus, FlaskConical, UserCheck } from 'lucide-react';
import { useState } from 'react';
import { TemplateField, type useSamplePlan } from '../../components/TemplateField';
import { Alert, Badge, Button, Card, Checkbox, Field, Saved, Tabs } from '../../components/ui';
import { api, useAction, useApi } from '../../lib/api';
import { useCan, useMe } from '../../lib/auth';
import { fmtDate } from '../../lib/format';

export interface AutoStreamSettings {
  enabled: boolean;
  time: string;
  daysAhead: number;
  sourceIds: string[];
  condition: {
    mode: 'always' | 'item' | 'variable';
    itemTitle: string;
    template: string;
    operator: 'notEmpty' | 'contains' | 'equals';
    value: string;
  };
  userId: string;
}

interface LogEntry {
  planId: string;
  title: string;
  startsAt: string | null;
  action: 'created' | 'skipped' | 'failed' | 'planned';
  reason?: string;
  streamTitle?: string;
  scheduledStart?: string | null;
  url?: string;
}

interface RunResult {
  created: number;
  skipped: number;
  error?: string;
  log: LogEntry[];
}

interface Run {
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
  created: { label: 'Erstellt', color: 'green' },
  planned: { label: 'Wird erstellt', color: 'blue' },
  skipped: { label: 'Übersprungen', color: undefined },
  failed: { label: 'Fehler', color: 'red' },
};

type FormWithAuto = { auto: AutoStreamSettings };

/** Livestreams täglich automatisch aus den kommenden Plänen erstellen */
export function AutoStreamCard<T extends FormWithAuto>({
  form,
  onChange,
  onSaved,
  sample,
}: {
  form: T;
  onChange: (auto: AutoStreamSettings) => void;
  onSaved: (settings: T) => void;
  sample: ReturnType<typeof useSamplePlan>;
}) {
  const can = useCan();
  const { me } = useMe();
  const { data: sources } = useApi<{ id: string; name: string }[]>('/api/planning/sources');
  const { data: info, reload } = useApi<{ user: { id: string; name: string } | null; runs: Run[] }>('/api/livestreams/auto');
  const [result, setResult] = useState<{ dryRun: boolean; data: RunResult } | null>(null);
  const [openRun, setOpenRun] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const test = useAction();
  const run = useAction();
  const save = useAction();
  const auto = form.auto;
  const set = (patch: Partial<AutoStreamSettings>) => onChange({ ...auto, ...patch });
  const setCond = (patch: Partial<AutoStreamSettings['condition']>) => set({ condition: { ...auto.condition, ...patch } });
  const toggleSource = (id: string, on: boolean) => set({ sourceIds: on ? [...auto.sourceIds, id] : auto.sourceIds.filter((x) => x !== id) });

  const doSave = async (takeOver = false) => {
    setSaved(false);
    const res = await save.run(() => api.put<T>('/api/settings/livestream', { ...form, auto: { ...auto, takeOver } }));
    if (res) {
      onSaved(res);
      setSaved(true);
      void reload();
    }
    return Boolean(res);
  };

  const execute = async (dryRun: boolean) => {
    setResult(null);
    const action = dryRun ? test : run;
    const res = await action.run(() => api.post<RunResult>('/api/livestreams/auto/run', { dryRun }));
    if (res) setResult({ dryRun, data: res });
    if (!dryRun) void reload();
  };

  return (
    <Card title="Livestreams automatisch erstellen">
      <div className="stack">
        <p className="muted">
          Schaut jeden Tag zur eingestellten Zeit, welche Pläne in den nächsten Tagen anstehen, und erstellt für jeden Plan ohne Livestream einen Stream nach den
          Vorlagen oben (Titel, Beschreibung, Startzeit, Sichtbarkeit, Playlist und Thumbnail). Bereits verknüpfte Pläne werden übersprungen; ein automatisch
          erstellter und danach gelöschter Stream wird nicht erneut erstellt.
        </p>
        <Checkbox checked={auto.enabled} onChange={(v) => set({ enabled: v })} label="Automatik eingeschaltet" />
        <div className="grid grid-3">
          <Field label="Täglich um" hint="Zeitzone der Gemeinde">
            <input type="time" value={auto.time} onChange={(e) => set({ time: e.target.value })} />
          </Field>
          <Field label="Tage im Voraus" hint="Pläne bis so viele Tage in der Zukunft">
            <input type="number" min={1} max={60} value={auto.daysAhead} onChange={(e) => set({ daysAhead: Number(e.target.value) })} />
          </Field>
        </div>
        {sources && sources.length > 1 && (
          <Field label="Service Types" hint="Keiner ausgewählt = wie in den Planungs-Einstellungen">
            <div className="row" style={{ flexWrap: 'wrap', gap: 16 }}>
              {sources.map((src) => (
                <Checkbox key={src.id} checked={auto.sourceIds.includes(src.id)} onChange={(v) => toggleSource(src.id, v)} label={src.name} />
              ))}
            </div>
          </Field>
        )}
        <Field label="Nur für Pläne, die …">
          <Tabs
            tabs={[
              { key: 'always', label: 'Alle Pläne' },
              { key: 'item', label: 'Item im Plan' },
              { key: 'variable', label: 'Bestimmtes Feld' },
            ]}
            value={auto.condition.mode}
            onChange={(v) => setCond({ mode: v })}
          />
        </Field>
        {auto.condition.mode === 'item' && (
          <Field label="Titel des Items enthält" hint="z.B. „Livestream“: Nur Pläne mit einem solchen Item bekommen einen Stream (Gross-/Kleinschreibung egal).">
            <input type="text" value={auto.condition.itemTitle} onChange={(e) => setCond({ itemTitle: e.target.value })} list="auto-plan-items" />
            <datalist id="auto-plan-items">
              {sample.vars?.items.map((i) => <option key={i.title} value={i.title} />)}
            </datalist>
          </Field>
        )}
        {auto.condition.mode === 'variable' && (
          <>
            <TemplateField
              label="Feld"
              value={auto.condition.template}
              onChange={(v) => setCond({ template: v })}
              sample={sample}
              hint="Eine Variable aus dem Plan, z.B. {{notes.Livestream}}, {{plan.title}} oder {{serviceType.name}}."
            />
            <div className="grid grid-2">
              <Field label="Bedingung">
                <select value={auto.condition.operator} onChange={(e) => setCond({ operator: e.target.value as AutoStreamSettings['condition']['operator'] })}>
                  <option value="notEmpty">ist nicht leer</option>
                  <option value="contains">enthält</option>
                  <option value="equals">ist gleich</option>
                </select>
              </Field>
              {auto.condition.operator !== 'notEmpty' && (
                <Field label="Wert" hint="Gross-/Kleinschreibung egal">
                  <input type="text" value={auto.condition.value} onChange={(e) => setCond({ value: e.target.value })} />
                </Field>
              )}
            </div>
          </>
        )}
        {info?.user && auto.userId && (
          <p className="muted">
            Läuft im Namen von <b>{info.user.name}</b> (Zugriff auf das Planungstool).
          </p>
        )}
        <Alert>{save.error}</Alert>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <Button variant="primary" busy={save.busy} onClick={() => void doSave()}>
            Speichern
          </Button>
          {auto.enabled && auto.userId && info?.user && info.user.id !== me.user.id && can('livestream', 'create') && (
            <Button icon={UserCheck} onClick={() => void doSave(true)} title="Die Automatik läuft danach mit deinem Planning-Center-Zugang">
              In meinem Namen ausführen
            </Button>
          )}
          <Saved show={saved} />
        </div>
        {can('livestream', 'create') && auto.userId && (
          <>
            <Alert>{test.error ?? run.error}</Alert>
            <div className="row">
              <Button icon={FlaskConical} busy={test.busy} onClick={() => void execute(true)} title="Zeigt, was jetzt erstellt würde, ohne etwas zu ändern">
                Testlauf
              </Button>
              <Button icon={CalendarPlus} busy={run.busy} onClick={() => void execute(false)}>
                Jetzt ausführen
              </Button>
            </div>
          </>
        )}
        {result && (
          <div className="stack">
            {result.data.error && <Alert>{result.data.error}</Alert>}
            <Alert kind="info">
              {result.dryRun
                ? `Testlauf: ${result.data.log.filter((l) => l.action === 'planned').length} Livestream(s) würden erstellt, ${result.data.skipped} übersprungen.`
                : `${result.data.created} Livestream(s) erstellt, ${result.data.skipped} übersprungen.`}
            </Alert>
            <LogTable log={result.data.log} />
          </div>
        )}
        {info && info.runs.length > 0 && (
          <Field label="Letzte Läufe">
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Zeit</th>
                    <th>Erstellt</th>
                    <th>Übersprungen</th>
                    <th>Hinweis</th>
                  </tr>
                </thead>
                <tbody>
                  {info.runs.map((r) => (
                    <RunRow key={r.id} run={r} open={openRun === r.id} onToggle={() => setOpenRun(openRun === r.id ? null : r.id)} />
                  ))}
                </tbody>
              </table>
            </div>
          </Field>
        )}
      </div>
    </Card>
  );
}

function RunRow({ run, open, onToggle }: { run: Run; open: boolean; onToggle: () => void }) {
  return (
    <>
      <tr>
        <td style={{ whiteSpace: 'nowrap' }}>
          {fmtDate(run.startedAt)} {run.manual && <small className="muted">(manuell)</small>}
        </td>
        <td>{run.created}</td>
        <td>{run.skipped}</td>
        <td>
          {run.error ? <span style={{ color: 'var(--danger)' }}>{run.error}</span> : !run.finishedAt ? 'Läuft …' : ''}{' '}
          {run.log && run.log.length > 0 && (
            <Button size="small" variant="ghost" onClick={onToggle}>
              {open ? 'Ausblenden' : 'Details'}
            </Button>
          )}
        </td>
      </tr>
      {open && run.log && (
        <tr>
          <td colSpan={4}>
            <LogTable log={run.log} />
          </td>
        </tr>
      )}
    </>
  );
}

function LogTable({ log }: { log: LogEntry[] }) {
  if (!log.length) return <p className="muted">Keine Pläne im gewählten Zeitraum.</p>;
  return (
    <div className="table-wrap" style={{ maxHeight: 320, overflowY: 'auto' }}>
      <table>
        <thead>
          <tr>
            <th>Plan</th>
            <th>Livestream</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {log.map((l) => (
            <tr key={l.planId}>
              <td>
                <div>{l.title}</div>
                <small className="muted">{fmtDate(l.startsAt)}</small>
              </td>
              <td>
                {l.streamTitle ? (
                  <>
                    <div>{l.url ? <a className="title-link" href={l.url} target="_blank" rel="noreferrer">{l.streamTitle}</a> : l.streamTitle}</div>
                    {l.scheduledStart && <small className="muted">Start {fmtDate(l.scheduledStart)}</small>}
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

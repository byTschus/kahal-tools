import { tr } from '../../lib/i18n';
import { TemplateField, type useSamplePlan } from '../../components/TemplateField';
import { Card, Checkbox, Field, Tabs } from '../../components/ui';
import { useApi } from '../../lib/api';
import { useMe } from '../../lib/auth';
import { AutomationControls } from './AutomationControls';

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
  const { me } = useMe();
  const { data: sources } = useApi<{ id: string; name: string }[]>('/api/planning/sources');
  const auto = form.auto;
  const set = (patch: Partial<AutoStreamSettings>) => onChange({ ...auto, ...patch });
  const setCond = (patch: Partial<AutoStreamSettings['condition']>) => set({ condition: { ...auto.condition, ...patch } });
  const toggleSource = (id: string, on: boolean) => set({ sourceIds: on ? [...auto.sourceIds, id] : auto.sourceIds.filter((x) => x !== id) });

  return (
    <Card title={tr('Livestreams automatisch erstellen')}>
      <div className="stack">
        <p className="muted">
          {tr('Schaut jeden Tag zur eingestellten Zeit, welche Pläne in den nächsten Tagen anstehen, und erstellt für jeden Plan ohne Livestream einen Stream nach den Vorlagen oben (Titel, Beschreibung, Startzeit, Sichtbarkeit, Playlist und Thumbnail). Bereits verknüpfte Pläne werden übersprungen; ein automatisch erstellter und danach gelöschter Stream wird nicht erneut erstellt.')}
        </p>
        <Checkbox checked={auto.enabled} onChange={(v) => set({ enabled: v })} label={tr('Automatik eingeschaltet')} />
        <div className="grid grid-3">
          <Field label={tr('Täglich um')} hint={tr('Zeitzone der Gemeinde')}>
            <input type="time" value={auto.time} onChange={(e) => set({ time: e.target.value })} />
          </Field>
          <Field label={tr('Tage im Voraus')} hint={tr('Pläne bis so viele Tage in der Zukunft')}>
            <input type="number" min={1} max={60} value={auto.daysAhead} onChange={(e) => set({ daysAhead: Number(e.target.value) })} />
          </Field>
        </div>
        {sources && sources.length > 1 && (
          <Field label={me.tenant.sourceLabel} hint={tr('Keiner ausgewählt = wie in den Planungs-Einstellungen')}>
            <div className="row" style={{ flexWrap: 'wrap', gap: 16 }}>
              {sources.map((src) => (
                <Checkbox key={src.id} checked={auto.sourceIds.includes(src.id)} onChange={(v) => toggleSource(src.id, v)} label={src.name} />
              ))}
            </div>
          </Field>
        )}
        <Field label={tr('Nur für Pläne, die …')}>
          <Tabs
            tabs={[
              { key: 'always', label: tr('Alle Pläne') },
              { key: 'item', label: tr('Item im Plan') },
              { key: 'variable', label: tr('Bestimmtes Feld') },
            ]}
            value={auto.condition.mode}
            onChange={(v) => setCond({ mode: v })}
          />
        </Field>
        {auto.condition.mode === 'item' && (
          <Field
            label={tr('Titel des Items enthält')}
            hint={tr('z.B. „Livestream“: Nur Pläne mit einem solchen Item bekommen einen Stream (Gross-/Kleinschreibung egal).')}
          >
            <input type="text" value={auto.condition.itemTitle} onChange={(e) => setCond({ itemTitle: e.target.value })} list="auto-plan-items" />
            <datalist id="auto-plan-items">
              {sample.vars?.items.map((i) => (
                <option key={i.title} value={i.title} />
              ))}
            </datalist>
          </Field>
        )}
        {auto.condition.mode === 'variable' && (
          <>
            <TemplateField
              label={tr('Feld')}
              value={auto.condition.template}
              onChange={(v) => setCond({ template: v })}
              sample={sample}
              hint={tr('Eine Variable aus dem Plan, z.B. {{notes.Livestream}}, {{plan.title}} oder {{serviceType.name}}.')}
            />
            <div className="grid grid-2">
              <Field label={tr('Bedingung')}>
                <select value={auto.condition.operator} onChange={(e) => setCond({ operator: e.target.value as AutoStreamSettings['condition']['operator'] })}>
                  <option value="notEmpty">{tr('ist nicht leer')}</option>
                  <option value="contains">{tr('enthält')}</option>
                  <option value="equals">{tr('ist gleich')}</option>
                </select>
              </Field>
              {auto.condition.operator !== 'notEmpty' && (
                <Field label={tr('Wert')} hint={tr('Gross-/Kleinschreibung egal')}>
                  <input type="text" value={auto.condition.value} onChange={(e) => setCond({ value: e.target.value })} />
                </Field>
              )}
            </div>
          </>
        )}
        <AutomationControls
          tool="livestream"
          form={form}
          onSaved={onSaved}
          labels={{ plural: tr('Livestream(s)'), source: tr('Plan'), target: tr('Livestream'), empty: tr('Keine Pläne im gewählten Zeitraum.') }}
        />
      </div>
    </Card>
  );
}

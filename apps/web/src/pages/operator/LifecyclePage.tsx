import { rich, tr } from '../../lib/i18n';
import { useEffect, useState, type FormEvent } from 'react';
import { Alert, Button, Card, Field, PageHeader, Saved, Spinner } from '../../components/ui';
import { api, useAction, useApi } from '../../lib/api';

interface Settings {
  restoreDays: number;
  inactiveMonths: number;
  warnDays: number;
}

const FIELDS: { key: keyof Settings; label: string; unit: string; min: number; max: number; hint: string }[] = [
  { key: 'restoreDays', label: tr('Gelöschte Gemeinde wiederherstellbar'), unit: tr('Tage'), min: 1, max: 365, hint: tr('Danach werden alle Daten endgültig gelöscht.') },
  { key: 'inactiveMonths', label: tr('Warnung, wenn niemand kahal.tools benutzt hat seit'), unit: tr('Monaten'), min: 1, max: 60, hint: tr('Die Warnung geht per E-Mail an alle Administratoren der Gemeinde.') },
  { key: 'warnDays', label: tr('Löschung nach der Warnung'), unit: tr('Tage'), min: 7, max: 365, hint: tr('Meldet sich vorher jemand an, wird nicht gelöscht.') },
];

export function LifecyclePage() {
  const { data, error } = useApi<{ settings: Settings; defaults: Settings; mailEnabled: boolean; schedulerEnabled: boolean }>('/api/operator/lifecycle');
  const [form, setForm] = useState<Record<keyof Settings, string> | null>(null);
  const [saved, setSaved] = useState(false);
  const action = useAction();

  useEffect(() => {
    if (data) setForm({ restoreDays: String(data.settings.restoreDays), inactiveMonths: String(data.settings.inactiveMonths), warnDays: String(data.settings.warnDays) });
  }, [data]);

  if (error) return <Alert>{error.message}</Alert>;
  if (!data || !form) return <Spinner />;

  const save = (e: FormEvent) => {
    e.preventDefault();
    setSaved(false);
    void action.run(async () => {
      await api.put('/api/operator/lifecycle', { restoreDays: Number(form.restoreDays), inactiveMonths: Number(form.inactiveMonths), warnDays: Number(form.warnDays) });
      setSaved(true);
    });
  };

  return (
    <>
      <PageHeader title={tr('Fristen')} description={tr('Gelten für alle Gemeinden.')} />
      {!data.mailEnabled && (
        <Alert kind="warning">{tr('Der E-Mail-Versand ist nicht eingerichtet. Inaktive Gemeinden werden deshalb weder gewarnt noch gelöscht.')}</Alert>
      )}
      {!data.schedulerEnabled && (
        <Alert kind="warning">
          {rich('Der Zeitplan ist auf diesem Server ausgeschaltet ({code}). Gewarnt und gelöscht wird nur, wenn er auf einem anderen Server läuft.', { code: <code>RUN_SCHEDULER=false</code> })}
        </Alert>
      )}
      <Card>
        <form className="stack" onSubmit={save}>
          {FIELDS.map((f) => (
            <Field key={f.key} label={f.label} hint={`${f.hint} ${tr('Standard: {value}.', { value: `${data.defaults[f.key]} ${f.unit}` })}`}>
              <div className="row">
                <input
                  type="number"
                  required
                  min={f.min}
                  max={f.max}
                  step={1}
                  style={{ width: 100 }}
                  aria-label={f.label}
                  value={form[f.key]}
                  onChange={(e) => {
                    setSaved(false);
                    setForm({ ...form, [f.key]: e.target.value });
                  }}
                />
                {f.unit}
              </div>
            </Field>
          ))}
          <p className="muted" style={{ margin: 0 }}>
            {tr('Änderungen gelten ab jetzt. Bereits gelöschte oder gewarnte Gemeinden behalten das Datum, das ihnen per E-Mail mitgeteilt wurde.')}
          </p>
          <Alert>{action.error}</Alert>
          <div className="row">
            <Button variant="primary" type="submit" busy={action.busy}>
              {tr('Speichern')}
            </Button>
            <Saved show={saved} />
          </div>
        </form>
      </Card>
    </>
  );
}

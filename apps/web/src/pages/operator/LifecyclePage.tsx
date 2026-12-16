import { useEffect, useState, type FormEvent } from 'react';
import { Alert, Button, Card, Field, PageHeader, Saved, Spinner } from '../../components/ui';
import { api, useAction, useApi } from '../../lib/api';

interface Settings {
  restoreDays: number;
  inactiveMonths: number;
  warnDays: number;
}

const FIELDS: { key: keyof Settings; label: string; unit: string; min: number; max: number; hint: string }[] = [
  { key: 'restoreDays', label: 'Gelöschte Gemeinde wiederherstellbar', unit: 'Tage', min: 1, max: 365, hint: 'Danach werden alle Daten endgültig gelöscht.' },
  { key: 'inactiveMonths', label: 'Warnung, wenn niemand kahal.tools benutzt hat seit', unit: 'Monaten', min: 1, max: 60, hint: 'Die Warnung geht per E-Mail an alle Administratoren der Gemeinde.' },
  { key: 'warnDays', label: 'Löschung nach der Warnung', unit: 'Tage', min: 7, max: 365, hint: 'Meldet sich vorher jemand an, wird nicht gelöscht.' },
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
      <PageHeader title="Fristen" description="Gelten für alle Gemeinden." />
      {!data.mailEnabled && (
        <Alert kind="warning">Der E-Mail-Versand ist nicht eingerichtet. Inaktive Gemeinden werden deshalb weder gewarnt noch gelöscht.</Alert>
      )}
      {!data.schedulerEnabled && (
        <Alert kind="warning">
          Der Zeitplan ist auf diesem Server ausgeschaltet (<code>RUN_SCHEDULER=false</code>). Gewarnt und gelöscht wird nur, wenn er auf einem anderen Server läuft.
        </Alert>
      )}
      <Card>
        <form className="stack" onSubmit={save}>
          {FIELDS.map((f) => (
            <Field key={f.key} label={f.label} hint={`${f.hint} Standard: ${data.defaults[f.key]} ${f.unit}.`}>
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
            Änderungen gelten ab jetzt. Bereits gelöschte oder gewarnte Gemeinden behalten das Datum, das ihnen per E-Mail mitgeteilt wurde.
          </p>
          <Alert>{action.error}</Alert>
          <div className="row">
            <Button variant="primary" type="submit" busy={action.busy}>
              Speichern
            </Button>
            <Saved show={saved} />
          </div>
        </form>
      </Card>
    </>
  );
}

import { Link } from 'react-router-dom';
import { CopyField } from '../../components/CopyField';
import { Alert, Button, Card, Checkbox, Field, Spinner , Saved } from '../../components/ui';
import { useApi } from '../../lib/api';
import { useMe } from '../../lib/auth';
import { useSettings } from './useSettings';

export function PlanningSettings() {
  const { me } = useMe();
  const { data: sources, loading: loadingSources, error: sourcesError } = useApi<{ id: string; name: string }[]>('/api/planning/sources');
  const s = useSettings<{ sourceIds: string[] }>('planning');
  const { data: apps } = useApi<{ loginUrl: string; address: string | null }>('/api/oauth-apps');

  return (
    <div className="split halves">
      <Card title="Verknüpftes Planungstool">
        <p>
          Gemeinde <b>{me.tenant.name}</b> ist mit <b>{me.tenant.providerLabel}</b> verknüpft{apps?.address ? ` (${apps.address})` : ''}. Alle Benutzer melden
          sich mit ihrem Planungstool-Konto an und sehen nur die Pläne, auf die sie dort Zugriff haben.
        </p>
        <small>Zeitzone: {me.tenant.timeZone}</small>
        {apps && (
          <div style={{ marginTop: 12 }}>
            <Field label="Login-Link der Gemeinde" hint="Diesen Link an alle Mitarbeitenden weitergeben (z.B. als Lesezeichen).">
              <CopyField value={apps.loginUrl} />
            </Field>
            {apps.address && (
              <small>
                OAuth-Client in ChurchTools geändert? <Link to={`/login?churchtools=${encodeURIComponent(apps.address)}&setup=1`}>Zugangsdaten ersetzen</Link>
              </small>
            )}
          </div>
        )}
      </Card>
      <Card title={`Berücksichtigte ${me.tenant.sourceLabel}`}>
        <p className="muted">Welche {me.tenant.sourceLabel} (z.B. „Gottesdienst“, „Jugend“) sollen in den Tools zur Auswahl stehen? Ohne Auswahl werden alle angezeigt.</p>
        <Alert>{sourcesError?.message ?? s.error}</Alert>
        {loadingSources || !s.form ? (
          <Spinner />
        ) : (
          <div className="stack">
            {sources?.map((src) => (
              <Checkbox
                key={src.id}
                checked={s.form!.sourceIds.includes(src.id)}
                onChange={(on) => s.set('sourceIds', on ? [...s.form!.sourceIds, src.id] : s.form!.sourceIds.filter((id) => id !== src.id))}
                label={src.name}
              />
            ))}
            <div className="row">
              <Button variant="primary" busy={s.busy} onClick={s.save}>
                Speichern
              </Button>
              <Saved show={s.saved} />
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}

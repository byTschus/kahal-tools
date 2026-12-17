import { RefreshCw } from 'lucide-react';
import { Link } from 'react-router-dom';
import { CopyField } from '../../components/CopyField';
import { Alert, Button, Card, Checkbox, ConfirmButton, Saved, Spinner } from '../../components/ui';
import { api, useApi } from '../../lib/api';
import { useMe } from '../../lib/auth';
import { useSettings } from './useSettings';

interface MaterialSettingsData {
  reportToken: string;
  reportEnabled: boolean;
}

interface ReportLink {
  url: string;
  recipients: { fallbackToAdmins: boolean; users: { id: string; name: string; email: string | null }[] };
}

export function MaterialSettings() {
  const { me } = useMe();
  const s = useSettings<MaterialSettingsData>('material');
  const { data: link, reload } = useApi<ReportLink>('/api/material/report-link');

  return (
    <div className="split halves">
      <Card title="Öffentliche Meldeseite für Defekte">
        {!s.form || !link ? (
          <Spinner />
        ) : (
          <div className="stack">
            <p className="muted">
              Über diesen Link kann jede Person ohne Anmeldung einen Defekt melden: Gerät nennen, beschreiben, Fotos anhängen, Name und Kontakt angeben. Die Meldung ordnest du danach unter Material → Meldungen einem Artikel zu. Der Link enthält einen zufälligen
              Schlüssel und wird nicht von Suchmaschinen gefunden. Jeder Artikel hat zusätzlich einen direkten Link (im Artikel unten), z.B. für einen QR-Code auf
              dem Gerät.
            </p>
            <Checkbox checked={s.form.reportEnabled} onChange={(v) => s.set('reportEnabled', v)} label="Meldeseite aktiv" />
            <CopyField value={link.url} />
            <Alert>{s.error}</Alert>
            <div className="row" style={{ flexWrap: 'wrap' }}>
              <Button variant="primary" busy={s.busy} onClick={s.save}>
                Speichern
              </Button>
              <Saved show={s.saved} />
              <ConfirmButton
                icon={RefreshCw}
                question="Neuen Link erzeugen? Der bisherige Link und alle Artikel-Links (z.B. auf QR-Codes) funktionieren danach nicht mehr."
                onConfirm={async () => {
                  await api.post('/api/material/report-link/renew');
                  void reload();
                }}
              >
                Neuen Link erzeugen
              </ConfirmButton>
            </div>
          </div>
        )}
      </Card>
      <Card title="Wer wird benachrichtigt?">
        {!link ? (
          <Spinner />
        ) : (
          <div className="stack">
            <p className="muted">
              Neue Meldungen gehen per E-Mail an alle Personen mit dem Recht <b>Material → Meldungen erhalten</b> (direkt oder über eine Gruppe). Ist dieses Recht
              niemandem vergeben, werden die Administratoren benachrichtigt.
            </p>
            {link.recipients.fallbackToAdmins && <Alert kind="warning">Noch niemand hat das Recht „Meldungen erhalten“. Zurzeit werden die Administratoren benachrichtigt.</Alert>}
            {link.recipients.users.length ? (
              <ul style={{ margin: 0, paddingLeft: 20 }}>
                {link.recipients.users.map((u) => (
                  <li key={u.id}>
                    {u.name} {u.email ? <span className="muted">({u.email})</span> : <span style={{ color: 'var(--danger)' }}>– keine E-Mail-Adresse</span>}
                  </li>
                ))}
              </ul>
            ) : (
              <Alert kind="warning">Niemand wird benachrichtigt.</Alert>
            )}
            {me.user.isAdmin && (
              <div>
                Rechte vergeben unter <Link to="/settings/users">Benutzer</Link> oder <Link to="/settings/groups">Gruppen</Link>.
              </div>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}

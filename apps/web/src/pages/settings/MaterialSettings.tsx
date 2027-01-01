import { rich, tr } from '../../lib/i18n';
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
      <Card title={tr('Öffentliche Meldeseite für Defekte')}>
        {!s.form || !link ? (
          <Spinner />
        ) : (
          <div className="stack">
            <p className="muted">
              {tr('Über diesen Link kann jede Person ohne Anmeldung einen Defekt melden: Gerät nennen, beschreiben, Fotos anhängen, Name und Kontakt angeben. Die Meldung ordnest du danach unter Material → Meldungen einem Artikel zu. Der Link enthält einen zufälligen Schlüssel und wird nicht von Suchmaschinen gefunden. Jeder Artikel hat zusätzlich einen direkten Link (im Artikel unten), z.B. für einen QR-Code auf dem Gerät.')}
            </p>
            <Checkbox checked={s.form.reportEnabled} onChange={(v) => s.set('reportEnabled', v)} label={tr('Meldeseite aktiv')} />
            <CopyField value={link.url} />
            <Alert>{s.error}</Alert>
            <div className="row" style={{ flexWrap: 'wrap' }}>
              <Button variant="primary" busy={s.busy} onClick={s.save}>
                {tr('Speichern')}
              </Button>
              <Saved show={s.saved} />
              <ConfirmButton
                icon={RefreshCw}
                question={tr('Neuen Link erzeugen? Der bisherige Link und alle Artikel-Links (z.B. auf QR-Codes) funktionieren danach nicht mehr.')}
                onConfirm={async () => {
                  await api.post('/api/material/report-link/renew');
                  void reload();
                }}
              >
                {tr('Neuen Link erzeugen')}
              </ConfirmButton>
            </div>
          </div>
        )}
      </Card>
      <Card title={tr('Wer wird benachrichtigt?')}>
        {!link ? (
          <Spinner />
        ) : (
          <div className="stack">
            <p className="muted">
              {rich('Neue Meldungen gehen per E-Mail an alle Personen mit dem Recht {b} (direkt oder über eine Gruppe). Ist dieses Recht niemandem vergeben, werden die Administratoren benachrichtigt.', { b: <b>{tr('Material → Meldungen erhalten')}</b> })}
            </p>
            {link.recipients.fallbackToAdmins && <Alert kind="warning">{tr('Noch niemand hat das Recht „Meldungen erhalten“. Zurzeit werden die Administratoren benachrichtigt.')}</Alert>}
            {link.recipients.users.length ? (
              <ul style={{ margin: 0, paddingLeft: 20 }}>
                {link.recipients.users.map((u) => (
                  <li key={u.id}>
                    {u.name} {u.email ? <span className="muted">({u.email})</span> : <span style={{ color: 'var(--danger)' }}>{tr('– keine E-Mail-Adresse')}</span>}
                  </li>
                ))}
              </ul>
            ) : (
              <Alert kind="warning">{tr('Niemand wird benachrichtigt.')}</Alert>
            )}
            {me.user.isAdmin && (
              <div>
                {rich('Rechte vergeben unter {link} oder {link2}.', { link: <Link to="/settings/users">{tr('Benutzer')}</Link>, link2: <Link to="/settings/groups">{tr('Gruppen')}</Link> })}
              </div>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}

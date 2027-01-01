import { LANGUAGE_NAMES } from '../../components/LanguageSwitch';
import { getLanguage, tr, type Language } from '../../lib/i18n';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { DeleteTenantModal } from '../../components/DeleteTenantModal';
import { Alert, Button, Card, Field, Spinner } from '../../components/ui';
import { api, useAction, useApi } from '../../lib/api';
import { useMe } from '../../lib/auth';

export function TenantSettings() {
  const { me, reload } = useMe();
  const { data: info, error } = useApi<{ restoreDays: number; streaming: boolean; podcastHost: boolean }>('/api/tenant/deletion-info');
  const [open, setOpen] = useState(false);
  if (error) return <Alert>{error.message}</Alert>;
  if (!info) return <Spinner />;
  return (
    <>
    <LanguageCard />
    <Card title={tr('Gemeinde löschen')} className="narrow-card">
      <p className="muted" style={{ marginTop: 0 }}>
        {tr('Löscht {name} mit allen Benutzern und Daten. Danach könnt ihr die Gemeinde noch {text} wiederherstellen.', { name: me.tenant.name, text: tr('{n} {n|Tag|Tage}', { n: info.restoreDays }) })}
      </p>
      <Button variant="danger" icon={Trash2} onClick={() => setOpen(true)}>
        {tr('Gemeinde löschen')}
      </Button>
      {open && (
        <DeleteTenantModal
          name={me.tenant.name}
          {...info}
          onClose={() => setOpen(false)}
          onDelete={async (name) => {
            await api.post('/api/tenant/delete', { name });
            // Zeigt danach die Seite "Gemeinde gelöscht" mit dem Knopf zum Wiederherstellen
            reload();
          }}
        />
      )}
    </Card>
    </>
  );
}

/** Sprache der Gemeinde: gilt für alle, die selbst keine gewählt haben, und für alles, was nach aussen geht */
function LanguageCard() {
  const { data, error, reload } = useApi<{ choice: Language | null; automatic: Language }>('/api/tenant/language');
  const save = useAction();
  if (error) return <Alert>{error.message}</Alert>;
  if (!data) return null;
  return (
    <Card title={tr('Sprache')} className="narrow-card">
      <Field
        label={tr('Sprache der Gemeinde')}
        hint={tr('Gilt für alle Personen, die selbst keine Sprache gewählt haben, und für E-Mails, Offerten, Rechnungen, die Meldeseite und das Podcast-Widget. „Automatisch“ richtet sich nach Land und Zeitzone im Planungstool.')}
      >
        <select
          aria-label={tr('Sprache der Gemeinde')}
          value={data.choice ?? 'auto'}
          disabled={save.busy}
          onChange={(e) => {
            const language = e.target.value === 'auto' ? null : e.target.value;
            void save.run(async () => {
              await api.put('/api/tenant/language', { language });
              // Die eigene Ansicht ändert sich nur, wenn man selbst keine Sprache gewählt hat
              const mine = await api.get<{ choice: Language | null; automatic: Language }>('/api/language');
              if ((mine.choice ?? mine.automatic) !== getLanguage()) window.location.reload();
              else await reload();
            });
          }}
        >
          <option value="auto">{`${tr('Automatisch')} (${LANGUAGE_NAMES[data.automatic]})`}</option>
          {Object.entries(LANGUAGE_NAMES).map(([key, name]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </select>
      </Field>
      <Alert>{save.error}</Alert>
    </Card>
  );
}

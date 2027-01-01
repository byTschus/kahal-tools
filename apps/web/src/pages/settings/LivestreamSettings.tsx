import { rich, tr } from '../../lib/i18n';
import { Fragment } from 'react';
import { useSearchParams } from 'react-router-dom';
import { SamplePlanSelect, TemplateField, useSamplePlan } from '../../components/TemplateField';
import { Alert, Avatar, Button, Card, Checkbox, ConfirmButton, Field, Spinner , Saved } from '../../components/ui';
import { api, useApi } from '../../lib/api';
import { useCan } from '../../lib/auth';
import type { Integrations } from '../../lib/types';
import { AutoStreamCard, type AutoStreamSettings } from './AutoStreamCard';
import { LivestreamPlanMatchCard } from './ImportCards';
import { useSettings } from './useSettings';

interface LivestreamSettingsData {
  titleTemplate: string;
  descriptionTemplate: string;
  startItemTitle: string;
  startOffsetMinutes: number;
  privacy: 'public' | 'unlisted' | 'private';
  streamKeyId: string;
  playlistId: string;
  thumbnailTemplate: string;
  autoStart: boolean;
  autoStop: boolean;
  auto: AutoStreamSettings;
}

export function LivestreamSettings() {
  const [params] = useSearchParams();
  const { data: integrations, reload } = useApi<Integrations>('/api/integrations');
  const connected = integrations?.streaming;
  const can = useCan();
  const { data: options } = useApi<{ streamKeys: { id: string; name: string }[]; playlists: { id: string; name: string }[] }>(
    connected ? '/api/integrations/streaming/options' : null,
  );
  const s = useSettings<LivestreamSettingsData>('livestream');
  const sample = useSamplePlan();

  return (
    <div className="split halves">
      <div className="split-col">
          {s.form && (
            <Card title={tr('Vorlagen für neue Livestreams')}>
              <div className="stack">
                <Alert>{s.error}</Alert>
                {sample.events.length > 0 && <SamplePlanSelect sample={sample} />}
                <TemplateField label={tr('Titel')} value={s.form.titleTemplate} onChange={(v) => s.set('titleTemplate', v)} sample={sample} hint={tr('Max. 100 Zeichen bei YouTube')} />
                <TemplateField label={tr('Beschreibung')} multiline value={s.form.descriptionTemplate} onChange={(v) => s.set('descriptionTemplate', v)} sample={sample} />
                <TemplateField
                  label={tr('Thumbnail-Vorschlag (Bild-URL)')}
                  value={s.form.thumbnailTemplate}
                  onChange={(v) => s.set('thumbnailTemplate', v)}
                  sample={sample}
                  hint={tr('z.B. {{series.artwork}} für das Serienbild (nur mit Planning Center). Beim Erstellen kann auch ein eigenes Bild hochgeladen werden.')}
                />
                <div className="grid grid-2">
                  <Field
                    label={tr('Startzeit aus Plan-Item')}
                    hint={tr('Titel (oder Teil davon) des Items im Plan, bei dem der Stream starten soll. Leer = Beginn des Gottesdienstes.')}
                  >
                    <input type="text" value={s.form.startItemTitle} onChange={(e) => s.set('startItemTitle', e.target.value)} list="plan-items" />
                    <datalist id="plan-items">
                      {sample.vars?.items.map((i) => <option key={i.title} value={i.title} />)}
                    </datalist>
                  </Field>
                  <Field label={tr('Verschiebung (Minuten)')} hint={tr('z.B. -5 = 5 Minuten früher starten')}>
                    <input type="number" value={s.form.startOffsetMinutes} onChange={(e) => s.set('startOffsetMinutes', Number(e.target.value))} />
                  </Field>
                  <Field label={tr('Standard-Sichtbarkeit')}>
                    <select value={s.form.privacy} onChange={(e) => s.set('privacy', e.target.value as LivestreamSettingsData['privacy'])}>
                      <option value="public">{tr('Öffentlich')}</option>
                      <option value="unlisted">{tr('Nicht gelistet')}</option>
                      <option value="private">{tr('Privat')}</option>
                    </select>
                  </Field>
                  <Field label={tr('Streamschlüssel')} hint={tr('Wird automatisch mit neuen Livestreams verknüpft (OBS/Encoder muss nicht umgestellt werden)')}>
                    <select value={s.form.streamKeyId} onChange={(e) => s.set('streamKeyId', e.target.value)} disabled={!options}>
                      <option value="">{tr('– keiner (manuell in YouTube Studio) –')}</option>
                      {options?.streamKeys.map((k) => (
                        <option key={k.id} value={k.id}>
                          {k.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label={tr('Playlist (Vorauswahl)')} hint={tr('Wird beim Erstellen vorgeschlagen und kann pro Livestream geändert werden')}>
                    <select value={s.form.playlistId} onChange={(e) => s.set('playlistId', e.target.value)} disabled={!options}>
                      <option value="">{tr('– keine –')}</option>
                      {options?.playlists.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <div className="stack" style={{ justifyContent: 'center' }}>
                    <Checkbox checked={s.form.autoStart} onChange={(v) => s.set('autoStart', v)} label={tr('Automatisch starten, sobald der Encoder sendet')} />
                    <Checkbox checked={s.form.autoStop} onChange={(v) => s.set('autoStop', v)} label={tr('Automatisch beenden, wenn der Encoder stoppt')} />
                  </div>
                </div>
                <div className="row">
                  <Button variant="primary" busy={s.busy} onClick={s.save}>
                    {tr('Speichern')}
                  </Button>
                  <Saved show={s.saved} />
                </div>
              </div>
            </Card>
          )}
      </div>
      <div className="split-col">
          <Card title={tr('Streaming-Plattform')}>
            {params.get('connected') && <Alert kind="success">{tr('YouTube wurde erfolgreich verbunden.')}</Alert>}
            <Alert>{params.get('error')}</Alert>
            {!integrations ? (
              <Spinner />
            ) : connected ? (
              <div className="row between">
                <div className="row">
                  <Avatar name={connected.config.accountName ?? 'YouTube'} url={connected.config.avatarUrl} />
                  <div>
                    <b>{connected.config.accountName}</b>
                    <div>
                      <small>{tr('YouTube-Kanal verbunden')}</small>
                    </div>
                  </div>
                </div>
                <div className="row">
                  <a className="btn small" href="/api/integrations/streaming/youtube/connect">
                    {tr('Neu verbinden')}
                  </a>
                  <ConfirmButton
                    question={tr('YouTube-Verbindung trennen?')}
                    onConfirm={async () => {
                      await api.del('/api/integrations/streaming');
                      void reload();
                    }}
                  >
                    {tr('Trennen')}
                  </ConfirmButton>
                </div>
              </div>
            ) : (
              <div className="stack">
                <p className="muted">{tr('Verbinde den YouTube-Kanal der Gemeinde. Du wirst zu Google weitergeleitet und musst den Zugriff erlauben.')}</p>
                {integrations.available.streaming.map((p) =>
                  p.globalApp ? (
                    <Fragment key={p.key}>
                      {!p.verified && <Alert kind="info">{tr('Google hat kahal.tools noch nicht geprüft und zeigt deshalb vor der Freigabe eine Warnung. Zum Verbinden dort auf „Erweitert“ und dann auf den Link zu kahal.tools klicken.')}</Alert>}
                      <a className="btn primary" href={`/api/integrations/streaming/${p.key}/connect`} style={{ alignSelf: 'flex-start' }}>
                        {tr('Mit {label} verbinden', { label: p.label })}
                      </a>
                    </Fragment>
                  ) : (
                    <Alert key={p.key} kind="warning">
                      {rich('Für {label} sind auf dem Server noch keine API-Zugangsdaten hinterlegt ({code} / {code2} in der .env). Bitte den Betreiber von kahal.tools kontaktieren.', { label: p.label, code: <code>GOOGLE_CLIENT_ID</code>, code2: <code>GOOGLE_CLIENT_SECRET</code> })}
                    </Alert>
                  ),
                )}
              </div>
            )}
          </Card>
          {connected && s.form && <AutoStreamCard form={s.form} onChange={(auto) => s.set('auto', auto)} onSaved={s.setForm} sample={sample} />}
          {connected && can('livestream', 'edit') && <LivestreamPlanMatchCard />}
      </div>
    </div>
  );
}

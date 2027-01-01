import { tr } from '../../lib/i18n';
import type { useSamplePlan } from '../../components/TemplateField';
import { Card, Checkbox, Field, Tabs } from '../../components/ui';
import { useApi } from '../../lib/api';
import { AutomationControls } from './AutomationControls';

export interface AutoPodcastSettings {
  enabled: boolean;
  onTrimmed: boolean;
  playlistId: string;
  triggerText: string;
  cut: 'video' | 'item';
  itemTitle: string;
  maxAgeDays: number;
  userId: string;
}

/** Podcasts automatisch erstellen, sobald ein Livestream geschnitten, in eine Playlist gelegt oder markiert wurde */
export function AutoPodcastCard<T extends { auto: AutoPodcastSettings }>({
  form,
  onChange,
  onSaved,
  sample,
}: {
  form: T;
  onChange: (auto: AutoPodcastSettings) => void;
  onSaved: (settings: T) => void;
  sample: ReturnType<typeof useSamplePlan>;
}) {
  const { data: playlists, error: playlistError } = useApi<{ id: string; name: string }[]>('/api/podcasts/auto/playlists');
  const auto = form.auto;
  const set = (patch: Partial<AutoPodcastSettings>) => onChange({ ...auto, ...patch });

  return (
    <Card title={tr('Podcasts automatisch erstellen')}>
      <div className="stack">
        <p className="muted">
          {tr('Prüft alle 30 Minuten die vergangenen Livestreams. Sobald bei einem Livestream ohne Podcast ein Auslöser zutrifft, wird die Episode nach den Vorlagen oben erstellt und veröffentlicht. Der Plan kommt vom Livestream oder wird anhand der Startzeit gesucht; Pläne mit Podcast werden übersprungen.')}
        </p>
        <Checkbox checked={auto.enabled} onChange={(v) => set({ enabled: v })} label={tr('Automatik eingeschaltet')} />

        <Field label={tr('Auslöser (einer genügt)')}>
          <div className="stack" style={{ gap: 10 }}>
            <Checkbox
              checked={auto.onTrimmed}
              onChange={(v) => set({ onTrimmed: v })}
              label={tr('Das Video wurde auf YouTube geschnitten (in YouTube Studio gekürzt; das ganze geschnittene Video wird zum Podcast)')}
            />
          </div>
        </Field>
        <div className="grid grid-2">
          <Field label={tr('Video wurde dieser Playlist hinzugefügt')} hint={playlistError ? playlistError.message : tr('z.B. eine Playlist „Predigten“')}>
            <select value={auto.playlistId} onChange={(e) => set({ playlistId: e.target.value })} disabled={!playlists}>
              <option value="">{tr('– keine –')}</option>
              {playlists?.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label={tr('Text in der Videobeschreibung')} hint={tr('z.B. #podcast. Mit Zeiten dahinter wird nur dieser Teil verwendet: #podcast 12:30-55:10')}>
            <input type="text" value={auto.triggerText} placeholder="– aus –" onChange={(e) => set({ triggerText: e.target.value })} />
          </Field>
        </div>

        <Field label={tr('Ausschnitt')} hint={tr('Gilt, wenn das Video nicht geschnitten ist und in der Beschreibung keine Zeiten stehen.')}>
          <Tabs
            tabs={[
              { key: 'video', label: tr('Ganzes Video') },
              { key: 'item', label: tr('Item aus dem Plan') },
            ]}
            value={auto.cut}
            onChange={(v) => set({ cut: v })}
          />
        </Field>
        <div className="grid grid-2">
          {auto.cut === 'item' && (
            <Field
              label={tr('Titel des Items enthält')}
              hint={tr('Start und Länge des Items im Plan, gerechnet ab Streamstart. Weicht der Ablauf vom Plan ab, stimmt der Ausschnitt nicht genau.')}
            >
              <input type="text" value={auto.itemTitle} onChange={(e) => set({ itemTitle: e.target.value })} list="auto-podcast-items" />
              <datalist id="auto-podcast-items">
                {sample.vars?.items.map((i) => <option key={i.title} value={i.title} />)}
              </datalist>
            </Field>
          )}
          <Field label={tr('Livestreams der letzten … Tage')} hint={tr('Ältere Livestreams werden nicht mehr berücksichtigt')}>
            <input type="number" min={1} max={60} value={auto.maxAgeDays} onChange={(e) => set({ maxAgeDays: Number(e.target.value) })} />
          </Field>
        </div>

        <AutomationControls
          tool="podcast"
          form={form}
          onSaved={onSaved}
          labels={{ plural: tr('Podcast(s)'), source: tr('Livestream'), target: tr('Podcast'), urlOnSource: true, empty: tr('Keine Livestreams im gewählten Zeitraum ohne Podcast.') }}
        />
      </div>
    </Card>
  );
}

import { tr } from '../lib/i18n';
import { Check, Code, Copy, Mic, Plus, RotateCcw, Search, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { PlanLink, type PlanRef } from '../components/PlanLink';
import { Alert, Badge, Button, Card, ConfirmButton, Empty, Field, Modal, PageHeader, Progress, Spinner, Tabs } from '../components/ui';
import { Panel, Workspace } from '../components/Workspace';
import { api, useAction, useApi } from '../lib/api';
import { useCan, useMe } from '../lib/auth';
import { fmtBytes, fmtDate, fmtDuration, fromLocalInput, toLocalInput } from '../lib/format';
import type { Integrations, Podcast } from '../lib/types';
import { confirmLeave } from '../lib/unsaved';
import { useWide } from '../lib/useWide';

const STATUS: Record<Podcast['status'], { label: string; color?: 'green' | 'red' | 'blue' | 'yellow' }> = {
  queued: { label: tr('In Warteschlange'), color: 'yellow' },
  processing: { label: tr('Wird verarbeitet'), color: 'blue' },
  published: { label: tr('Veröffentlicht'), color: 'green' },
  failed: { label: tr('Fehlgeschlagen'), color: 'red' },
};

const durationOf = (p: Podcast) => p.durationSec ?? (p.endSec != null && p.startSec != null ? p.endSec - p.startSec : null);

export function PodcastPage() {
  const can = useCan();
  const { data, loading, error, reload } = useApi<Podcast[]>('/api/podcasts');
  const { data: integrations } = useApi<Integrations>('/api/integrations');
  const [params] = useSearchParams();
  const [openId, setOpenId] = useState<string | null>(params.get('open'));
  const [embedding, setEmbedding] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'working' | 'failed' | 'noplan'>('all');
  const [message, setMessage] = useState<{ kind: 'success' | 'warning'; text: string } | null>(null);
  const compact = useWide() && Boolean(openId);

  // Solange Podcasts verarbeitet werden, regelmässig aktualisieren
  const pending = data?.some((p) => p.status === 'queued' || p.status === 'processing');
  useEffect(() => {
    if (!pending) return;
    const t = setInterval(() => void reload(), 5000);
    return () => clearInterval(t);
  }, [pending, reload]);

  const remove = async (p: Podcast) => {
    const res = await api.del<{ warning?: string }>(`/api/podcasts/${p.id}`);
    setMessage(res.warning ? { kind: 'warning', text: res.warning } : { kind: 'success', text: tr('„{title}“ wurde gelöscht.', { title: p.title }) });
    setOpenId(null);
    void reload();
  };

  const retry = async (p: Podcast) => {
    await api.post(`/api/podcasts/${p.id}/retry`);
    void reload();
  };

  const FILTERS: { key: typeof filter; label: string; test: (p: Podcast) => boolean }[] = [
    { key: 'all', label: tr('Alle'), test: () => true },
    { key: 'working', label: tr('In Arbeit'), test: (p) => p.status === 'queued' || p.status === 'processing' },
    { key: 'failed', label: tr('Fehlgeschlagen'), test: (p) => p.status === 'failed' },
    { key: 'noplan', label: tr('Ohne Plan'), test: (p) => !p.planId },
  ];
  const q = query.trim().toLowerCase();
  const list = (data ?? []).filter((p) => FILTERS.find((f) => f.key === filter)!.test(p) && (!q || [p.title, p.speaker, p.scripture, p.planTitle].some((v) => v?.toLowerCase().includes(q))));
  const opened = data?.find((p) => p.id === openId);

  return (
    <>
      <PageHeader title={tr('Podcast')} description={tr('Predigten aus vergangenen Streams schneiden und veröffentlichen.')}>
        {integrations && <CopyButton text={integrations.feedUrl} label={tr('RSS-Feed kopieren')} size={undefined} title={tr('Adresse für Apple Podcasts, Spotify & Co.: {feedUrl}', { feedUrl: integrations.feedUrl })} />}
        <Button icon={Code} onClick={() => setEmbedding(true)}>
          {tr('Einbetten')}
        </Button>
        {can('podcast', 'create') && (
          <Link to="/podcast/new" className="btn primary">
            <Plus size={16} />{' '}{tr('Neuer Podcast')}
          </Link>
        )}
      </PageHeader>
      {message && <Alert kind={message.kind}>{message.text}</Alert>}
      {integrations && !integrations.podcastHost && (
        <Alert kind="warning">
          {tr('Es ist noch kein Podcast-Hosting (FTP) eingerichtet.')}{' '}<Link to="/settings/podcast">{tr('Einstellungen öffnen')}</Link>
        </Alert>
      )}
      <Workspace>
        <Card>
          {error ? (
            <Alert>{error.message}</Alert>
          ) : loading && !data ? (
            <Spinner />
          ) : !data?.length ? (
            <Empty icon={Mic} title={tr('Noch keine Podcasts')}>{tr('Erstelle den ersten Podcast aus einem vergangenen Livestream oder importiere einen bestehenden Feed.')}</Empty>
          ) : (
            <>
              <div className="list-toolbar">
                <div className="search-field">
                  <Search size={16} />
                  <input type="search" placeholder={tr('Suchen (Titel, Sprecher, Bibelstelle)')} aria-label={tr('Podcasts suchen')} value={query} onChange={(e) => setQuery(e.target.value)} />
                </div>
                <div className="chips" style={{ margin: 0 }}>
                  {FILTERS.map((f) => {
                    const count = data.filter(f.test).length;
                    if (!count && f.key !== 'all' && f.key !== filter) return null;
                    return (
                      <button key={f.key} type="button" className={`chip ${filter === f.key ? 'active' : ''}`} aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}>
                        {f.label} <span>{count}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="table-wrap" style={{ marginTop: 10 }}>
                <table>
                  <thead>
                    <tr>
                      <th></th>
                      <th>{tr('Titel')}</th>
                      {!compact && <th>{tr('Sprecher')}</th>}
                      {!compact && <th>{tr('Bibelstelle')}</th>}
                      <th>{tr('Veröffentlicht')}</th>
                      {!compact && <th>{tr('Plan')}</th>}
                      <th className="num">{tr('Dauer')}</th>
                      {!compact && <th className="num">{tr('Grösse')}</th>}
                      <th>{tr('Status')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((p) => (
                      <tr key={p.id} className={`clickable ${p.id === openId ? 'selected' : ''}`} onClick={() => p.id !== openId && confirmLeave() && setOpenId(p.id)}>
                        <td style={{ width: 56 }}>
                          {p.imageUrl ? <img src={p.imageUrl} alt="" loading="lazy" decoding="async" width={44} height={44} className="episode-image" /> : <span className="episode-image placeholder"><Mic size={16} /></span>}
                        </td>
                        <td>
                          <button type="button" className="link-button cell-title">
                            {p.title}
                          </button>
                          {compact && <div className="cell-sub">{[p.speaker, p.scripture].filter(Boolean).join(' · ')}</div>}
                          {p.error && <div className="cell-sub danger-text">{p.error.split('\n')[0]}</div>}
                        </td>
                        {!compact && <td>{p.speaker}</td>}
                        {!compact && <td>{p.scripture}</td>}
                        <td className="nowrap">{fmtDate(p.publishedAt ?? p.createdAt, false)}</td>
                        {!compact && <td>{p.planTitle ?? <span className="muted">{p.imported ? tr('Importiert') : '–'}</span>}</td>}
                        <td className="num">{fmtDuration(durationOf(p))}</td>
                        {!compact && <td className="num nowrap">{fmtBytes(p.fileSize)}</td>}
                        <td>
                          <Badge color={STATUS[p.status].color}>{STATUS[p.status].label}</Badge>
                          {p.status === 'processing' && <Progress value={p.progress} />}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!list.length && <p className="muted">{tr('Nichts gefunden.')}</p>}
              </div>
            </>
          )}
        </Card>
        {opened && (
          <PodcastPanel
            key={opened.id}
            podcast={opened}
            onRetry={() => void retry(opened)}
            onDelete={() => remove(opened)}
            onClose={() => setOpenId(null)}
            onSaved={() => {
              setOpenId(null);
              setMessage({ kind: 'success', text: tr('Podcast wurde gespeichert.') });
              void reload();
            }}
          />
        )}
      </Workspace>
      {embedding && <EmbedModal onClose={() => setEmbedding(false)} />}
    </>
  );
}

function CopyButton({ text, label = tr('Kopieren'), size = 'small', title }: { text: string; label?: string; size?: 'small' | undefined; title?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      size={size}
      title={title}
      icon={copied ? Check : Copy}
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }}
    >
      {copied ? tr('Kopiert') : label}
    </Button>
  );
}

/** Episode anhören und bearbeiten */
function PodcastPanel({ podcast, onRetry, onDelete, onClose, onSaved }: { podcast: Podcast; onRetry: () => void; onDelete: () => Promise<void>; onClose: () => void; onSaved: () => void }) {
  const can = useCan();
  const editable = can('podcast', 'edit');
  const [initial] = useState({
    title: podcast.title,
    speaker: podcast.speaker ?? '',
    scripture: podcast.scripture ?? '',
    description: podcast.description ?? '',
    imageUrl: podcast.imageUrl ?? '',
    publishedAt: toLocalInput(podcast.publishedAt),
  });
  const [form, setForm] = useState(initial);
  const [plan, setPlan] = useState<PlanRef | null>(podcast.planId ? { id: podcast.planId, title: podcast.planTitle } : null);
  const save = useAction();
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });
  const dirty = editable && ((plan?.id ?? null) !== podcast.planId || JSON.stringify(form) !== JSON.stringify(initial));

  const submit = async () => {
    const ok = await save.run(() =>
      api.patch(`/api/podcasts/${podcast.id}`, {
        ...form,
        publishedAt: form.publishedAt ? fromLocalInput(form.publishedAt) : undefined,
        ...((plan?.id ?? null) !== podcast.planId ? { eventId: plan?.id ?? null, eventTitle: plan?.title ?? null } : {}),
      }),
    );
    if (ok) onSaved();
  };

  return (
    <Panel
      title={podcast.title}
      dirty={dirty && !save.busy}
      onClose={onClose}
      footer={
        <>
          {can('podcast', 'delete') && podcast.status !== 'processing' && (
            <ConfirmButton
              icon={Trash2}
              style={{ marginRight: 'auto' }}
              question={podcast.imported ? tr('Importierte Episode „{title}“ entfernen? Die Audiodatei beim bisherigen Anbieter bleibt bestehen.', { title: podcast.title }) : tr('Podcast „{title}“ inkl. Audiodatei löschen?', { title: podcast.title })}
              onConfirm={onDelete}
            />
          )}
          {podcast.status === 'failed' && can('podcast', 'create') && (
            <Button icon={RotateCcw} onClick={onRetry}>
              {tr('Neu versuchen')}
            </Button>
          )}
          {editable && (
            <Button variant="primary" busy={save.busy} disabled={save.busy || !dirty} onClick={submit}>
              {tr('Speichern')}
            </Button>
          )}
        </>
      }
    >
      {podcast.status === 'published' && podcast.audioUrl && <audio controls preload="none" src={podcast.audioUrl} style={{ width: '100%' }} />}
      {podcast.error && (
        <Alert>
          <span style={{ whiteSpace: 'pre-wrap' }}>{podcast.error}</span>
        </Alert>
      )}
      <Alert>{save.error}</Alert>
      <Field label={tr('Plan')}>
        <PlanLink tool="podcast" ownId={podcast.id} value={plan} onChange={setPlan} locked={podcast.planLocked ? tr('vom Livestream') : editable ? undefined : tr('nur ansehen')} />
      </Field>
      <Field label={tr('Titel')}>
        <input type="text" value={form.title} readOnly={!editable} onChange={set('title')} />
      </Field>
      <div className="grid grid-2">
        <Field label={tr('Sprecher')}>
          <input type="text" value={form.speaker} readOnly={!editable} onChange={set('speaker')} />
        </Field>
        <Field label={tr('Bibelstelle')}>
          <input type="text" value={form.scripture} readOnly={!editable} onChange={set('scripture')} />
        </Field>
      </div>
      <Field label={tr('Beschreibung')}>
        <textarea className="prose" rows={6} value={form.description} readOnly={!editable} onChange={set('description')} />
      </Field>
      <Field label={tr('Bild-URL')}>
        <input type="text" value={form.imageUrl} readOnly={!editable} onChange={set('imageUrl')} />
      </Field>
      {podcast.status === 'published' && (
        <Field label={tr('Veröffentlicht am')} hint={tr('Bestimmt die Reihenfolge im Feed')}>
          <input type="datetime-local" value={form.publishedAt} readOnly={!editable} onChange={set('publishedAt')} />
        </Field>
      )}
      <small>{tr('Hinweis: Änderungen wirken sich auf den Feed aus. Die ID3-Tags in der bereits hochgeladenen MP3-Datei bleiben unverändert.')}</small>
    </Panel>
  );
}

const DEFAULT_ACCENT = '#1f6f5c';

function EmbedModal({ onClose }: { onClose: () => void }) {
  const { me } = useMe();
  const [theme, setTheme] = useState<'auto' | 'light' | 'dark'>('auto');
  const [accent, setAccent] = useState<string | null>(null);
  const [hexInput, setHexInput] = useState('');
  // Vorschau erst nach kurzer Pause neu laden, damit das Ziehen im Farbwähler flüssig bleibt
  const [previewAccent, setPreviewAccent] = useState<string | null>(null);
  useEffect(() => {
    const t = setTimeout(() => setPreviewAccent(accent), 300);
    return () => clearTimeout(t);
  }, [accent]);

  const base = `${window.location.origin}/embed/${me.tenant.slug}/podcast`;
  const url = (color: string | null) => {
    const q = new URLSearchParams({ ...(theme !== 'auto' ? { theme } : {}), ...(color ? { accent: color.slice(1) } : {}) }).toString();
    return q ? `${base}?${q}` : base;
  };
  const src = url(accent);
  const code = `<iframe src="${src}" title="${tr('Predigten')}" width="100%" height="200" style="max-width:560px;border:0" loading="lazy"></iframe>`;

  const pick = (color: string | null) => {
    setAccent(color);
    setHexInput(color ?? '');
  };

  return (
    <Modal title={tr('Podcast einbetten')} wide onClose={onClose}>
      <p className="muted">
        {tr('Zeigt die neueste Predigt mit Player und Video-Link auf eurer Webseite. Mit den Pfeilen lässt sich durch ältere Predigten blättern. Den Code einfach in die Webseite einfügen.')}
      </p>
      <div className="grid grid-2">
        <Field label={tr('Darstellung')}>
          <Tabs
            tabs={[
              { key: 'auto', label: tr('Automatisch') },
              { key: 'light', label: tr('Hell') },
              { key: 'dark', label: tr('Dunkel') },
            ]}
            value={theme}
            onChange={setTheme}
          />
        </Field>
        <Field label={tr('Akzentfarbe')} hint={tr('Für Play-Knopf, Fortschritt, Monat und Symbole')}>
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <input
              type="color"
              value={accent ?? DEFAULT_ACCENT}
              onChange={(e) => pick(e.target.value)}
              aria-label={tr('Akzentfarbe wählen')}
              style={{ width: 44, height: 36, padding: 2, flex: 'none', cursor: 'pointer' }}
            />
            <input
              type="text"
              value={hexInput}
              placeholder={DEFAULT_ACCENT}
              maxLength={7}
              style={{ maxWidth: 110, fontFamily: 'monospace' }}
              onChange={(e) => {
                const v = e.target.value.trim();
                setHexInput(v);
                const hex = v.startsWith('#') ? v : `#${v}`;
                if (/^#[0-9a-f]{6}$/i.test(hex)) setAccent(hex.toLowerCase());
              }}
            />
            {accent && (
              <Button size="small" variant="ghost" onClick={() => pick(null)}>
                {tr('Standard')}
              </Button>
            )}
          </div>
        </Field>
      </div>
      <div className="row" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
        <code style={{ flex: 1, minWidth: 0, wordBreak: 'break-all', fontSize: '0.8rem', padding: 10, background: 'var(--surface-2)', borderRadius: 8 }}>{code}</code>
        <CopyButton text={code} />
      </div>
      <div className="label" style={{ marginTop: 8 }}>
        {tr('Vorschau')}
      </div>
      <iframe key={url(previewAccent)} src={url(previewAccent)} title={tr('Vorschau')} width="100%" height="200" style={{ maxWidth: 560, border: 0 }} />
    </Modal>
  );
}

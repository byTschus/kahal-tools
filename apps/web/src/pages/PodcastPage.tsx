import { Check, Code, Copy, Mic, Pencil, Play, Plus, RotateCcw, Rss, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { PlanLink, type PlanRef } from '../components/PlanLink';
import { Alert, Badge, Button, Card, ConfirmButton, Empty, Field, Modal, PageHeader, Progress, Spinner, Tabs } from '../components/ui';
import { api, useAction, useApi } from '../lib/api';
import { useCan, useMe } from '../lib/auth';
import { fmtBytes, fmtDate, fmtDuration, fromLocalInput, toLocalInput } from '../lib/format';
import type { Integrations, Podcast } from '../lib/types';

const STATUS: Record<Podcast['status'], { label: string; color?: 'green' | 'red' | 'blue' | 'yellow' }> = {
  queued: { label: 'In Warteschlange', color: 'yellow' },
  processing: { label: 'Wird verarbeitet', color: 'blue' },
  published: { label: 'Veröffentlicht', color: 'green' },
  failed: { label: 'Fehlgeschlagen', color: 'red' },
};

const durationOf = (p: Podcast) => p.durationSec ?? (p.endSec != null && p.startSec != null ? p.endSec - p.startSec : null);

export function PodcastPage() {
  const can = useCan();
  const { data, loading, error, reload } = useApi<Podcast[]>('/api/podcasts');
  const { data: integrations } = useApi<Integrations>('/api/integrations');
  const [editing, setEditing] = useState<Podcast | null>(null);
  const [embedding, setEmbedding] = useState(false);
  // Nur die gewählte Episode bekommt einen Player: Hunderte <audio>-Elemente machen Safari sehr langsam
  const [playing, setPlaying] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: 'success' | 'warning'; text: string } | null>(null);

  // Solange Podcasts verarbeitet werden, regelmässig aktualisieren
  const pending = data?.some((p) => p.status === 'queued' || p.status === 'processing');
  useEffect(() => {
    if (!pending) return;
    const t = setInterval(() => void reload(), 5000);
    return () => clearInterval(t);
  }, [pending, reload]);

  const remove = async (p: Podcast) => {
    const res = await api.del<{ warning?: string }>(`/api/podcasts/${p.id}`);
    setMessage(res.warning ? { kind: 'warning', text: res.warning } : { kind: 'success', text: `„${p.title}“ wurde gelöscht.` });
    void reload();
  };

  const retry = async (p: Podcast) => {
    await api.post(`/api/podcasts/${p.id}/retry`);
    void reload();
  };

  return (
    <>
      <PageHeader title="Podcast" description="Predigten aus vergangenen Streams schneiden und veröffentlichen.">
        <Button icon={Code} onClick={() => setEmbedding(true)}>
          Einbetten
        </Button>
        {can('podcast', 'create') && (
          <Link to="/podcast/new" className="btn primary">
            <Plus size={16} /> Neuer Podcast
          </Link>
        )}
      </PageHeader>
      {message && <Alert kind={message.kind}>{message.text}</Alert>}
      {integrations && !integrations.podcastHost && (
        <Alert kind="warning">
          Es ist noch kein Podcast-Hosting (FTP) eingerichtet. <Link to="/settings/podcast">Einstellungen öffnen</Link>
        </Alert>
      )}
      {integrations && (
        <Card>
          <div className="row between" style={{ flexWrap: 'nowrap' }}>
            <div className="row" style={{ flexWrap: 'nowrap', minWidth: 0 }}>
              <span className="icon-tile">
                <Rss size={18} />
              </span>
              <div style={{ minWidth: 0 }}>
                <div className="label">RSS-Feed für Apple Podcasts, Spotify & Co.</div>
                <div className="cell-sub" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{integrations.feedUrl}</div>
              </div>
            </div>
            <CopyButton text={integrations.feedUrl} />
          </div>
        </Card>
      )}
      <Card>
        {error ? (
          <Alert>{error.message}</Alert>
        ) : loading && !data ? (
          <Spinner />
        ) : !data?.length ? (
          <Empty icon={Mic} title="Noch keine Podcasts">Erstelle den ersten Podcast aus einem vergangenen Livestream oder importiere einen bestehenden Feed.</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th></th>
                  <th>Titel</th>
                  <th>Status</th>
                  <th className="num">Dauer</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {data.map((p) => (
                  <tr key={p.id}>
                    <td style={{ width: 64 }}>{p.imageUrl && <img src={p.imageUrl} alt="" loading="lazy" decoding="async" width={52} height={52} style={{ objectFit: 'cover', borderRadius: 6 }} />}</td>
                    <td>
                      <div className="cell-title">{p.title}</div>
                      <div className="cell-sub">
                        {[p.speaker, p.scripture, fmtDate(p.publishedAt ?? p.createdAt), p.fileSize ? fmtBytes(p.fileSize) : null].filter(Boolean).join(' · ')}
                      </div>
                      <div className="cell-sub">{p.planTitle ? `Plan: ${p.planTitle}` : p.imported ? 'Importiert, kein Plan verknüpft' : 'Kein Plan verknüpft'}</div>
                      {p.status === 'published' &&
                        p.audioUrl &&
                        (playing === p.id ? (
                          <audio controls autoPlay src={p.audioUrl} style={{ display: 'block', marginTop: 6, height: 32, maxWidth: 320 }} />
                        ) : (
                          <Button size="small" variant="ghost" icon={Play} onClick={() => setPlaying(p.id)} style={{ marginTop: 4 }}>
                            Anhören
                          </Button>
                        ))}
                      {p.error && <div style={{ color: 'var(--danger)', fontSize: '0.82rem', whiteSpace: 'pre-wrap' }}>{p.error}</div>}
                    </td>
                    <td>
                      <div className="stack" style={{ gap: 4, alignItems: 'flex-start' }}>
                        <Badge color={STATUS[p.status].color}>{STATUS[p.status].label}</Badge>
                        {p.status === 'processing' && <Progress value={p.progress} />}
                        {p.imported && <Badge plain>Importiert</Badge>}
                      </div>
                    </td>
                    <td className="num">{fmtDuration(durationOf(p))}</td>
                    <td>
                      <div className="actions">
                        {p.status === 'failed' && can('podcast', 'create') && (
                          <Button size="small" icon={RotateCcw} onClick={() => retry(p)}>
                            Neu versuchen
                          </Button>
                        )}
                        {can('podcast', 'edit') && (
                          <Button size="small" icon={Pencil} onClick={() => setEditing(p)}>
                            Bearbeiten
                          </Button>
                        )}
                        {can('podcast', 'delete') && p.status !== 'processing' && (
                          <ConfirmButton
                            icon={Trash2}
                            title="Löschen"
                            aria-label="Löschen"
                            question={p.imported ? `Importierte Episode „${p.title}“ entfernen? Die Audiodatei beim bisherigen Anbieter bleibt bestehen.` : `Podcast „${p.title}“ inkl. Audiodatei löschen?`}
                            onConfirm={() => remove(p)}
                          >
                            {null}
                          </ConfirmButton>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {editing && (
        <PodcastEditModal
          podcast={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            setMessage({ kind: 'success', text: 'Podcast wurde gespeichert.' });
            void reload();
          }}
        />
      )}
      {embedding && <EmbedModal onClose={() => setEmbedding(false)} />}
    </>
  );
}

function CopyButton({ text, label = 'Kopieren' }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      size="small"
      icon={copied ? Check : Copy}
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }}
    >
      {copied ? 'Kopiert' : label}
    </Button>
  );
}

function PodcastEditModal({ podcast, onClose, onSaved }: { podcast: Podcast; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState({
    title: podcast.title,
    speaker: podcast.speaker ?? '',
    scripture: podcast.scripture ?? '',
    description: podcast.description ?? '',
    imageUrl: podcast.imageUrl ?? '',
    publishedAt: toLocalInput(podcast.publishedAt),
  });
  const [plan, setPlan] = useState<PlanRef | null>(podcast.planId ? { id: podcast.planId, title: podcast.planTitle } : null);
  const save = useAction();
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });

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
    <Modal
      title="Podcast bearbeiten"
      onClose={onClose}
      footer={
        <Button variant="primary" busy={save.busy} onClick={submit}>
          Speichern
        </Button>
      }
    >
      <Alert>{save.error}</Alert>
      <Field label="Plan">
        <PlanLink tool="podcast" ownId={podcast.id} value={plan} onChange={setPlan} locked={podcast.planLocked ? 'vom Livestream' : undefined} />
      </Field>
      <Field label="Titel">
        <input type="text" value={form.title} onChange={set('title')} />
      </Field>
      <div className="grid grid-2">
        <Field label="Sprecher">
          <input type="text" value={form.speaker} onChange={set('speaker')} />
        </Field>
        <Field label="Bibelstelle">
          <input type="text" value={form.scripture} onChange={set('scripture')} />
        </Field>
      </div>
      <Field label="Beschreibung">
        <textarea className="prose" rows={6} value={form.description} onChange={set('description')} />
      </Field>
      <Field label="Bild-URL">
        <input type="text" value={form.imageUrl} onChange={set('imageUrl')} />
      </Field>
      {podcast.status === 'published' && (
        <Field label="Veröffentlicht am" hint="Bestimmt die Reihenfolge im Feed">
          <input type="datetime-local" value={form.publishedAt} onChange={set('publishedAt')} />
        </Field>
      )}
      <small>Hinweis: Änderungen wirken sich auf den Feed aus. Die ID3-Tags in der bereits hochgeladenen MP3-Datei bleiben unverändert.</small>
    </Modal>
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
  const code = `<iframe src="${src}" title="Predigten" width="100%" height="200" style="max-width:560px;border:0" loading="lazy"></iframe>`;

  const pick = (color: string | null) => {
    setAccent(color);
    setHexInput(color ?? '');
  };

  return (
    <Modal title="Podcast einbetten" wide onClose={onClose}>
      <p className="muted">
        Zeigt die neueste Predigt mit Player und Video-Link auf eurer Webseite. Mit den Pfeilen lässt sich durch ältere Predigten blättern. Den Code einfach in
        die Webseite einfügen.
      </p>
      <div className="grid grid-2">
        <Field label="Darstellung">
          <Tabs
            tabs={[
              { key: 'auto', label: 'Automatisch' },
              { key: 'light', label: 'Hell' },
              { key: 'dark', label: 'Dunkel' },
            ]}
            value={theme}
            onChange={setTheme}
          />
        </Field>
        <Field label="Akzentfarbe" hint="Für Play-Knopf, Fortschritt, Monat und Symbole">
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <input
              type="color"
              value={accent ?? DEFAULT_ACCENT}
              onChange={(e) => pick(e.target.value)}
              aria-label="Akzentfarbe wählen"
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
                Standard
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
        Vorschau
      </div>
      <iframe key={url(previewAccent)} src={url(previewAccent)} title="Vorschau" width="100%" height="200" style={{ maxWidth: 560, border: 0 }} />
    </Modal>
  );
}

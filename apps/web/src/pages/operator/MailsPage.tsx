import { Send } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Alert, Button, Card, ConfirmButton, Field, PageHeader, Saved, Spinner } from '../../components/ui';
import { api, useAction, useApi } from '../../lib/api';

interface Template {
  subject: string;
  heading: string;
  body: string;
  button: string;
}

interface MailDef {
  key: string;
  label: string;
  description: string;
  required: string[];
  variables: { name: string; label: string; sample: string }[];
  template: Template;
  defaults: Template;
  customized: boolean;
}

export function MailsPage({ email }: { email: string }) {
  const { key } = useParams();
  const navigate = useNavigate();
  const { data: mails, error, reload } = useApi<MailDef[]>('/api/operator/mails');
  if (error) return <Alert>{error.message}</Alert>;
  if (!mails) return <Spinner />;
  const current = mails.find((m) => m.key === key) ?? mails[0];
  return (
    <>
      <PageHeader title="E-Mail-Vorlagen" description="Texte der E-Mails, die kahal.tools verschickt. Gelten für alle Gemeinden." />
      <Field label="Vorlage" hint={current.description}>
        <select value={current.key} aria-label="Vorlage" onChange={(e) => navigate(`/operator/mails/${e.target.value}`)} style={{ maxWidth: 420 }}>
          {mails.map((m) => (
            <option key={m.key} value={m.key}>
              {m.label}
              {m.customized ? ' (angepasst)' : ''}
            </option>
          ))}
        </select>
      </Field>
      <MailEditor key={current.key} def={current} email={email} reload={reload} />
    </>
  );
}

function MailEditor({ def, email, reload }: { def: MailDef; email: string; reload: () => Promise<void> }) {
  const [form, setForm] = useState(def.template);
  const [preview, setPreview] = useState<{ subject: string; html: string } | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [done, setDone] = useState<'saved' | 'sent' | null>(null);
  const save = useAction();
  const test = useAction();
  const url = `/api/operator/mails/${def.key}`;
  const body = useRef<HTMLTextAreaElement>(null);

  // Vorschau kurz nach der letzten Eingabe; nur die Antwort auf den neusten Stand zählt
  useEffect(() => {
    let stale = false;
    const timer = setTimeout(async () => {
      try {
        const result = await api.post<{ subject: string; html: string }>(`${url}/preview`, form);
        if (!stale) {
          setPreview(result);
          setPreviewError(null);
        }
      } catch (err) {
        if (!stale) setPreviewError((err as Error).message);
      }
    }, 300);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [url, form]);

  const set = (field: keyof Template, value: string) => {
    setDone(null);
    setForm((f) => ({ ...f, [field]: value }));
  };

  const insert = (name: string) => {
    const el = body.current;
    const at = el?.selectionStart ?? form.body.length;
    const end = el?.selectionEnd ?? at;
    const tag = `{{${name}}}`;
    set('body', form.body.slice(0, at) + tag + form.body.slice(end));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(at + tag.length, at + tag.length);
    });
  };

  return (
    <div className="operator-mail">
      <Card title="Text">
        <div className="stack">
          <Field label="Betreff">
            <input type="text" maxLength={200} value={form.subject} aria-label="Betreff" onChange={(e) => set('subject', e.target.value)} />
          </Field>
          <Field label="Überschrift">
            <input type="text" maxLength={200} value={form.heading} aria-label="Überschrift" onChange={(e) => set('heading', e.target.value)} />
          </Field>
          <Field label="Text" hint="Eine leere Zeile beginnt einen neuen Absatz.">
            <textarea ref={body} rows={14} maxLength={5000} value={form.body} aria-label="Text" onChange={(e) => set('body', e.target.value)} />
          </Field>
          <Field label="Platzhalter" hint={`Klick fügt den Platzhalter in den Text ein.${def.required.length ? ` Im Text nötig: ${def.required.map((r) => `{{${r}}}`).join(', ')}.` : ''}`}>
            <div className="row" style={{ gap: 6 }}>
              {def.variables.map((v) => (
                <Button key={v.name} size="small" title={`${v.label}, z.B. ${v.sample}`} onClick={() => insert(v.name)}>
                  {`{{${v.name}}}`}
                </Button>
              ))}
            </div>
          </Field>
          <Field label="Beschriftung des Knopfs" hint="Der Link dazu wird automatisch eingefügt.">
            <input type="text" maxLength={60} value={form.button} aria-label="Beschriftung des Knopfs" onChange={(e) => set('button', e.target.value)} />
          </Field>
          <Alert>{save.error}</Alert>
          <div className="row">
            <Button
              variant="primary"
              busy={save.busy}
              onClick={() =>
                void save.run(async () => {
                  await api.put(url, form);
                  setDone('saved');
                  await reload();
                })
              }
            >
              Speichern
            </Button>
            {def.customized && (
              <ConfirmButton
                question="Eigenen Text verwerfen und den Standardtext wiederherstellen?"
                onConfirm={async () => {
                  await save.run(async () => {
                    await api.del(url);
                    setForm(def.defaults);
                    setDone(null);
                    await reload();
                  });
                }}
              >
                Standardtext wiederherstellen
              </ConfirmButton>
            )}
            <Saved show={done === 'saved'} />
          </div>
        </div>
      </Card>
      <Card
        title="Vorschau"
        actions={
          <Button
            size="small"
            icon={Send}
            busy={test.busy}
            disabled={Boolean(previewError)}
            onClick={() =>
              void test.run(async () => {
                await api.post(`${url}/test`, form);
                setDone('sent');
              })
            }
          >
            Test an mich senden
          </Button>
        }
      >
        <Alert>{previewError ?? test.error}</Alert>
        {done === 'sent' && <Alert kind="success">Test-E-Mail an {email} verschickt.</Alert>}
        {preview && (
          <>
            <p style={{ marginTop: 0 }}>
              <span className="muted">Betreff:</span> <b>{preview.subject}</b>
            </p>
            <iframe title="Vorschau der E-Mail" sandbox="" srcDoc={preview.html} />
            <p className="muted">Mit Beispielangaben ausgefüllt.</p>
          </>
        )}
      </Card>
    </div>
  );
}

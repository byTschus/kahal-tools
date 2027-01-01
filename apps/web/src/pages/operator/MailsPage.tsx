import { tr, type Language } from '../../lib/i18n';
import { Send } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { LANGUAGE_NAMES } from '../../components/LanguageSwitch';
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
  /** Sprache dieser Vorlage */
  language: Language;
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
  const [language, setLanguage] = useState<Language>('de');
  const { data: mails, error, reload } = useApi<MailDef[]>(`/api/operator/mails?language=${language}`);
  if (error) return <Alert>{error.message}</Alert>;
  if (!mails) return <Spinner />;
  const current = mails.find((m) => m.key === key) ?? mails[0];
  return (
    <>
      <PageHeader title="E-Mail-Vorlagen" description={tr('Texte der E-Mails, die kahal.tools verschickt. Gelten für alle Gemeinden.')} />
      <Field label={tr('Vorlage')} hint={current.description}>
        <select value={current.key} aria-label={tr('Vorlage')} onChange={(e) => navigate(`/operator/mails/${e.target.value}`)} style={{ maxWidth: 420 }}>
          {mails.map((m) => (
            <option key={m.key} value={m.key}>
              {m.label}
              {m.customized ? ' (angepasst)' : ''}
            </option>
          ))}
        </select>
      </Field>
      <Field label={tr('Sprache')} hint={tr('Jede Person erhält E-Mails in ihrer Sprache, sonst in der Sprache der Gemeinde.')}>
        <select value={language} aria-label={tr('Sprache')} onChange={(e) => setLanguage(e.target.value as Language)} style={{ maxWidth: 420 }}>
          {Object.entries(LANGUAGE_NAMES).map(([value, name]) => (
            <option key={value} value={value}>
              {name}
            </option>
          ))}
        </select>
      </Field>
      <MailEditor key={`${current.key}.${current.language}`} def={current} email={email} reload={reload} />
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
  const query = `?language=${def.language}`;
  const body = useRef<HTMLTextAreaElement>(null);

  // Vorschau kurz nach der letzten Eingabe; nur die Antwort auf den neusten Stand zählt
  useEffect(() => {
    let stale = false;
    const timer = setTimeout(async () => {
      try {
        const result = await api.post<{ subject: string; html: string }>(`${url}/preview${query}`, form);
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
  }, [url, query, form]);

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
      <Card title={tr('Text')}>
        <div className="stack">
          <Field label={tr('Betreff')}>
            <input type="text" maxLength={200} value={form.subject} aria-label={tr('Betreff')} onChange={(e) => set('subject', e.target.value)} />
          </Field>
          <Field label={tr('Überschrift')}>
            <input type="text" maxLength={200} value={form.heading} aria-label={tr('Überschrift')} onChange={(e) => set('heading', e.target.value)} />
          </Field>
          <Field label={tr('Text')} hint={tr('Eine leere Zeile beginnt einen neuen Absatz.')}>
            <textarea ref={body} rows={14} maxLength={5000} value={form.body} aria-label={tr('Text')} onChange={(e) => set('body', e.target.value)} />
          </Field>
          <Field label={tr('Platzhalter')} hint={tr('Klick fügt den Platzhalter in den Text ein.{text}', { text: def.required.length ? ` ${tr('Im Text nötig: {value}.', { value: def.required.map((r) => `{{${r}}}`).join(', ') })}` : '' })}>
            <div className="row" style={{ gap: 6 }}>
              {def.variables.map((v) => (
                <Button key={v.name} size="small" title={`${v.label}, z.B. ${v.sample}`} onClick={() => insert(v.name)}>
                  {`{{${v.name}}}`}
                </Button>
              ))}
            </div>
          </Field>
          <Field label={tr('Beschriftung des Knopfs')} hint={tr('Der Link dazu wird automatisch eingefügt.')}>
            <input type="text" maxLength={60} value={form.button} aria-label={tr('Beschriftung des Knopfs')} onChange={(e) => set('button', e.target.value)} />
          </Field>
          <Alert>{save.error}</Alert>
          <div className="row">
            <Button
              variant="primary"
              busy={save.busy}
              onClick={() =>
                void save.run(async () => {
                  await api.put(`${url}${query}`, form);
                  setDone('saved');
                  await reload();
                })
              }
            >
              {tr('Speichern')}
            </Button>
            {def.customized && (
              <ConfirmButton
                question={tr('Eigenen Text verwerfen und den Standardtext wiederherstellen?')}
                onConfirm={async () => {
                  await save.run(async () => {
                    await api.del(`${url}${query}`);
                    setForm(def.defaults);
                    setDone(null);
                    await reload();
                  });
                }}
              >
                {tr('Standardtext wiederherstellen')}
              </ConfirmButton>
            )}
            <Saved show={done === 'saved'} />
          </div>
        </div>
      </Card>
      <Card
        title={tr('Vorschau')}
        actions={
          <Button
            size="small"
            icon={Send}
            busy={test.busy}
            disabled={Boolean(previewError)}
            onClick={() =>
              void test.run(async () => {
                await api.post(`${url}/test${query}`, form);
                setDone('sent');
              })
            }
          >
            {tr('Test an mich senden')}
          </Button>
        }
      >
        <Alert>{previewError ?? test.error}</Alert>
        {done === 'sent' && <Alert kind="success">{tr('Test-E-Mail an {email} verschickt.', { email })}</Alert>}
        {preview && (
          <>
            <p style={{ marginTop: 0 }}>
              <span className="muted">{tr('Betreff:')}</span> <b>{preview.subject}</b>
            </p>
            <iframe title={tr('Vorschau der E-Mail')} sandbox="" srcDoc={preview.html} />
            <p className="muted">{tr('Mit Beispielangaben ausgefüllt.')}</p>
          </>
        )}
      </Card>
    </div>
  );
}

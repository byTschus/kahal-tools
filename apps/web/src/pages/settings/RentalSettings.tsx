import { rich, tr } from '../../lib/i18n';
import { Download, Image as ImageIcon, Trash2, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Button, Card, ConfirmButton, Field, Saved, Spinner } from '../../components/ui';
import { api, useAction, useApi } from '../../lib/api';
import { useMe } from '../../lib/auth';
import { shrinkImage } from '../../lib/image';
import { isQrIban } from '../../lib/rental';
import type { PlanningContact, RentalSettingsData } from '../rental/shared';
import { useSettings } from './useSettings';

interface Recipients {
  fallbackToAdmins: boolean;
  mailEnabled: boolean;
  users: { id: string; name: string; email: string | null }[];
}

const PLACEHOLDERS = ['kunde', 'gemeinde', 'titel', 'von', 'bis', 'tage', 'nummer', 'gueltigBis', 'zahlbarBis'];

export function RentalSettings() {
  const { me } = useMe();
  const s = useSettings<RentalSettingsData>('rental');
  const { data: recipients } = useApi<Recipients>('/api/rental/recipients');
  const planning = useAction();
  const [found, setFound] = useState<string | null>(null);

  if (!s.form) return s.error ? <Alert>{s.error}</Alert> : <Spinner />;
  const form = s.form;
  const setSender = (patch: Partial<RentalSettingsData['sender']>) => s.set('sender', { ...form.sender, ...patch });
  const sender = (key: keyof RentalSettingsData['sender'], label: string, maxLength = 190) => (
    <Field label={label}>
      <input type="text" value={form.sender[key]} maxLength={maxLength} onChange={(e) => setSender({ [key]: e.target.value })} />
    </Field>
  );
  const number = (key: 'percent' | 'vatRate' | 'offerValidDays' | 'paymentDays', label: string, hint?: string, step = '1') => (
    <Field label={label} hint={hint}>
      <input type="number" min={0} step={step} value={form[key]} onChange={(e) => s.set(key, e.target.value as unknown as number)} />
    </Field>
  );
  const text = (key: 'offerIntro' | 'offerTerms' | 'invoiceIntro' | 'invoiceTerms', label: string, rows: number) => (
    <Field label={label}>
      <textarea rows={rows} value={form[key]} onChange={(e) => s.set(key, e.target.value)} />
    </Field>
  );

  const fromPlanning = () =>
    planning.run(async () => {
      const c = await api.get<PlanningContact>('/api/rental/org-contact');
      const limits = { name: 70, address: 70, zip: 16, city: 35, country: 2, email: 190, phone: 60, website: 190 };
      // Was das Planungstool nicht kennt, bleibt stehen
      const known = Object.entries(limits).flatMap(([k, max]) => (c[k as keyof typeof limits] ? [[k, c[k as keyof typeof limits]!.slice(0, max)]] : []));
      setSender(Object.fromEntries(known));
      setFound(c.address ? tr('Übernommen. Bitte prüfen und speichern.') : tr('Name übernommen. Eine Adresse liefert das Planungstool nicht; bitte von Hand ergänzen und speichern.'));
    });

  const saveRow = (
    <div className="row">
      <Button variant="primary" busy={s.busy} onClick={s.save}>
        {tr('Speichern')}
      </Button>
      <Saved show={s.saved} />
    </div>
  );

  return (
    <div className="split halves">
      <div className="split-col">
        <Card
          title={tr('Absender')}
          actions={
            <Button size="small" icon={Download} busy={planning.busy} onClick={fromPlanning}>
              {tr('Aus Planungstool')}
            </Button>
          }
        >
          <div className="stack">
            <p className="muted">{tr('Steht auf jeder Offerte und Rechnung. Name und Adresse müssen zum Konto passen, auf das einbezahlt wird.')}</p>
            <Alert kind="warning">{planning.error}</Alert>
            <Alert kind="info">{found}</Alert>
            <LogoField />
            {sender('name', tr('Name'), 70)}
            {sender('address', tr('Strasse und Nummer'), 70)}
            <div className="customer-place">
              {sender('zip', 'PLZ', 16)}
              {sender('city', tr('Ortschaft'), 35)}
              {sender('country', tr('Land'), 2)}
            </div>
            <div className="grid grid-2">
              {sender('email', 'E-Mail')}
              {sender('phone', tr('Telefon'), 60)}
            </div>
            {sender('website', tr('Website'))}
            <Alert>{s.error}</Alert>
            {saveRow}
          </div>
        </Card>
        <Card title={tr('Wer wird benachrichtigt?')}>
          {!recipients ? (
            <Spinner />
          ) : (
            <div className="stack">
              <p className="muted">
                {rich('Sobald eine Vermietung definitiv ist, geht eine E-Mail mit Zeitraum und Material an alle Personen mit dem Recht {b}. Ebenso, wenn sich bei einer definitiven Vermietung Zeitraum oder Material ändern und wenn sie abgesagt wird.', { b: <b>{tr('Vermietung → Meldungen erhalten')}</b> })}
              </p>
              {!recipients.mailEnabled && <Alert kind="warning">{tr('Der Mailversand ist auf diesem Server nicht eingerichtet. Zurzeit wird niemand benachrichtigt.')}</Alert>}
              {recipients.fallbackToAdmins && <Alert kind="warning">{tr('Noch niemand hat das Recht „Meldungen erhalten“. Zurzeit werden die Administratoren benachrichtigt.')}</Alert>}
              <ul style={{ margin: 0, paddingLeft: 20 }}>
                {recipients.users.map((u) => (
                  <li key={u.id}>
                    {u.name} {u.email ? <span className="muted">({u.email})</span> : <span className="danger-text">{tr('– keine E-Mail-Adresse')}</span>}
                  </li>
                ))}
              </ul>
              {me.user.isAdmin && (
                <div>
                  {rich('Rechte vergeben unter {link} oder {link2}.', { link: <Link to="/settings/users">{tr('Benutzer')}</Link>, link2: <Link to="/settings/groups">{tr('Gruppen')}</Link> })}
                </div>
              )}
            </div>
          )}
        </Card>
      </div>
      <div className="split-col">
        <Card title={tr('Preise')}>
          <div className="stack">
            <div className="grid grid-2">
              {number('percent', tr('Mietpreis in % des Neupreises'), tr('Gilt für alles Material. Als Neupreis zählt der Stückpreis des neusten Kaufs in CHF.'), '0.1')}
              <Field label={tr('Preise gelten')} hint={tr('Lässt sich in jeder Vermietung pro Position ändern.')}>
                <select value={form.priceMode} onChange={(e) => s.set('priceMode', e.target.value as RentalSettingsData['priceMode'])}>
                  <option value="day">{tr('pro Tag')}</option>
                  <option value="rental">{tr('einmal pro Vermietung')}</option>
                </select>
              </Field>
            </div>
            <p className="muted">
              {tr('Einen eigenen Mietpreis setzt du direkt beim Artikel. Er geht dem Prozentsatz vor. Beispiel: Ein Gerät für CHF 1’000 kostet so {value} {text}.', { value: ((1000 * (Number(form.percent) || 0)) / 100).toFixed(2), text: form.priceMode === 'day' ? tr('pro Tag') : tr('pro Vermietung') })}
            </p>
            <div className="grid grid-2">
              {number('vatRate', tr('MWST in %'), tr('0, wenn die Gemeinde nicht mehrwertsteuerpflichtig ist'), '0.1')}
              <Field label="MWST-Nummer">
                <input type="text" value={form.vatNumber} maxLength={40} placeholder="CHE-123.456.789 MWST" onChange={(e) => s.set('vatNumber', e.target.value)} />
              </Field>
            </div>
            {saveRow}
          </div>
        </Card>
        <Card title={tr('Rechnung')}>
          <div className="stack">
            <Field label="IBAN" hint={tr('Schweizer oder Liechtensteiner Konto für den QR-Zahlteil')}>
              <input type="text" value={form.iban} placeholder="CH00 0000 0000 0000 0000 0" onChange={(e) => s.set('iban', e.target.value)} />
            </Field>
            {isQrIban(form.iban) && (
              <Field label={tr('Anfang der Referenznummer')} hint={tr('Nur ausfüllen, wenn die Bank eine Kunden- bzw. Teilnehmernummer vorgibt')}>
                <input type="text" inputMode="numeric" value={form.referencePrefix} maxLength={12} onChange={(e) => s.set('referencePrefix', e.target.value)} />
              </Field>
            )}
            <div className="grid grid-2">
              {number('offerValidDays', tr('Offerte gültig (Tage)'))}
              {number('paymentDays', tr('Zahlungsfrist (Tage)'))}
            </div>
            {saveRow}
          </div>
        </Card>
        <Card title={tr('Texte')}>
          <div className="stack">
            <p className="muted">{tr('Vorlagen für alle Vermietungen; beim Erstellen lassen sie sich anpassen. Platzhalter: {value}.', { value: PLACEHOLDERS.map((p) => `{{${p}}}`).join(', ') })}</p>
            {text('offerIntro', tr('Offerte: Einleitung'), 4)}
            {text('offerTerms', tr('Offerte: Bedingungen und Schluss'), 8)}
            {text('invoiceIntro', tr('Rechnung: Einleitung'), 4)}
            {text('invoiceTerms', tr('Rechnung: Zahlungsbedingungen und Schluss'), 5)}
            {saveRow}
          </div>
        </Card>
      </div>
    </div>
  );
}

/** Das Logo wird sofort gespeichert, unabhängig vom Formular */
function LogoField() {
  const file = useRef<HTMLInputElement>(null);
  const [version, setVersion] = useState(1);
  const [exists, setExists] = useState(true);
  const action = useAction();
  const change = (fn: () => Promise<unknown>) =>
    action.run(async () => {
      await fn();
      setExists(true);
      setVersion((v) => v + 1);
    });
  return (
    <div className="stack" style={{ gap: 8 }}>
      <span className="label">{tr('Logo')}</span>
      <div className="row">
        {exists ? <img className="rental-logo" src={`/api/rental/logo?v=${version}`} alt={tr('Logo')} onError={() => setExists(false)} /> : <span className="rental-logo empty"><ImageIcon size={20} /></span>}
        <input
          ref={file}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const chosen = e.target.files?.[0];
            e.target.value = '';
            if (chosen) void change(async () => api.upload('/api/rental/logo', await shrinkImage(chosen)));
          }}
        />
        <Button size="small" icon={Upload} busy={action.busy} onClick={() => file.current?.click()}>
          {tr('Hochladen')}
        </Button>
        <Button size="small" icon={Download} disabled={action.busy} onClick={() => change(() => api.post('/api/rental/logo/from-planning'))}>
          {tr('Aus Planungstool')}
        </Button>
        {exists && <ConfirmButton icon={Trash2} question={tr('Logo entfernen?')} aria-label={tr('Logo entfernen')} onConfirm={async () => (await change(() => api.del('/api/rental/logo')), setExists(false))}>{tr('Entfernen')}</ConfirmButton>}
      </div>
      <Alert>{action.error}</Alert>
    </div>
  );
}

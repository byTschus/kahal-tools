import { currentLanguage, msg, tr, withLanguage, type Language } from '../lib/i18n.js';
import { z } from 'zod';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { HttpError } from '../lib/http.js';
import { parsePath, render } from '../lib/template.js';
import { readOperatorSetting, writeOperatorSetting } from './operatorSettings.js';

/**
 * E-Mail-Vorlagen: Standardtexte hier im Code, vom Betreiber überschreibbar (OperatorSetting "mail.<key>").
 * Eine Vorlage ist reiner Text mit Platzhaltern wie {{gemeinde}}; Gestaltung und Knopf kommen immer vom gemeinsamen
 * Rahmen, damit Eingaben nie als HTML in der E-Mail landen. Der Link wird immer angehängt und kann nicht vergessen gehen.
 */

const fields = { subject: 200, heading: 200, body: 5000, button: 60 } as const;

export const mailTemplateSchema = z.object({
  subject: z.string().trim().min(1).max(fields.subject),
  heading: z.string().trim().min(1).max(fields.heading),
  body: z.string().trim().min(1).max(fields.body),
  button: z.string().trim().min(1).max(fields.button),
});
export type MailTemplate = z.infer<typeof mailTemplateSchema>;

interface MailDefinition {
  label: string;
  /** Wann und an wen sie geht */
  description: string;
  variables: Record<string, { label: string; sample: string }>;
  /** Platzhalter, ohne die die E-Mail ihren Zweck nicht erfüllt */
  required?: string[];
  sampleLink: string;
  defaults: MailTemplate;
}

const gemeinde = { label: msg('Name der Gemeinde'), sample: msg('Beispielgemeinde') };
const vorname = { label: msg('Vorname der Empfängerin oder des Empfängers'), sample: msg('Anna') };

const DEFINITIONS = {
  inactivityWarning: {
    label: msg('Warnung bei Inaktivität'),
    description: msg('An alle Administratoren, wenn eine Gemeinde lange nicht benutzt wurde. Erst nach dieser E-Mail beginnt die Frist bis zur Löschung.'),
    variables: {
      vorname,
      gemeinde,
      inaktivSeit: { label: msg('Datum der letzten Benutzung'), sample: msg('12. September 2026') },
      loeschdatum: { label: msg('Datum der Löschung'), sample: msg('12. Januar 2027') },
      tage: { label: msg('Tage bis zur Löschung'), sample: '30' },
    },
    required: ['loeschdatum'],
    sampleLink: '/login/beispielgemeinde',
    defaults: {
      subject: msg('{{gemeinde}}: Konto bei kahal.tools wird am {{loeschdatum}} gelöscht'),
      heading: msg('Benutzt ihr kahal.tools noch?'),
      body: msg(`Hallo {{vorname}}

Bei kahal.tools hat sich für {{gemeinde}} seit dem {{inaktivSeit}} niemand mehr angemeldet. Das Konto wird deshalb in {{tage}} Tagen, am {{loeschdatum}}, gelöscht. Danach sind alle Daten der Gemeinde auf kahal.tools endgültig weg.

Wollt ihr das Konto behalten? Dann genügt es, wenn sich vorher jemand aus der Gemeinde anmeldet.

Podcast-Dateien auf eurem eigenen Speicherplatz und Videos auf YouTube bleiben bestehen.`),
      button: msg('Anmelden und Konto behalten'),
    },
  },
  tenantDeleted: {
    label: msg('Gemeinde gelöscht'),
    description: msg('An alle Administratoren, sobald eine Gemeinde gelöscht wurde. Sie lässt sich bis zum genannten Datum wiederherstellen.'),
    variables: {
      vorname,
      gemeinde,
      person: { label: msg('Wer gelöscht hat'), sample: msg('Max Muster') },
      loeschdatum: { label: msg('Datum der endgültigen Löschung'), sample: msg('15. Januar 2027') },
      tage: { label: msg('Tage bis zur endgültigen Löschung'), sample: '30' },
    },
    required: ['loeschdatum'],
    sampleLink: '/login/beispielgemeinde',
    defaults: {
      subject: msg('{{gemeinde}} wurde bei kahal.tools gelöscht'),
      heading: msg('{{gemeinde}} wurde gelöscht'),
      body: msg(`Hallo {{vorname}}

{{person}} hat {{gemeinde}} bei kahal.tools gelöscht. Ab sofort ist das Konto gesperrt, und es läuft nichts mehr automatisch.

Bis zum {{loeschdatum}} kann ein Administrator die Gemeinde wiederherstellen: anmelden und „Wiederherstellen“ wählen. Danach werden alle Daten endgültig gelöscht.

Podcast-Dateien auf eurem eigenen Speicherplatz und Videos auf YouTube bleiben bestehen.`),
      button: msg('Anmelden und wiederherstellen'),
    },
  },
  invite: {
    label: msg('Einladung'),
    description: msg('An Personen, die ein Administrator in seine Gemeinde einlädt.'),
    variables: {
      vorname,
      gemeinde,
      person: { label: msg('Wer einlädt'), sample: msg('Max Muster') },
      planungstool: { label: msg('Planungstool der Gemeinde'), sample: 'Planning Center' },
    },
    sampleLink: '/login/beispielgemeinde',
    defaults: {
      subject: msg('Einladung zu kahal.tools – {{gemeinde}}'),
      heading: msg('Du wurdest eingeladen'),
      body: msg(`Hallo {{vorname}}

{{person}} hat dich zu kahal.tools für {{gemeinde}} eingeladen.

Du meldest dich mit deinem Konto bei {{planungstool}} an, ein eigenes Passwort brauchst du nicht.`),
      button: msg('Jetzt anmelden'),
    },
  },
  defect: {
    label: msg('Defektmeldung'),
    description: msg('An die Verantwortlichen für Material, wenn ein Defekt gemeldet wird. Fotos hängen an der E-Mail.'),
    variables: {
      gemeinde,
      artikel: { label: msg('Artikel oder beschriebenes Gerät'), sample: msg('Funkmikrofon') },
      artikelinfo: { label: msg('Angaben zum Artikel'), sample: msg('Shure · SLXD2\nInventar-Nr. 42') },
      kontakt: { label: msg('Name und Kontakt der meldenden Person'), sample: msg('Lea Beispiel · lea@example.org') },
      beschreibung: { label: msg('Beschreibung des Defekts'), sample: msg('Schaltet nach ein paar Minuten aus.') },
      fotos: { label: msg('Hinweis auf Fotos (leer, wenn keine)'), sample: msg('2 Fotos im Anhang') },
    },
    required: ['beschreibung'],
    sampleLink: '/material?tab=reports',
    defaults: {
      subject: msg('Defekt gemeldet: {{artikel}}'),
      heading: msg('Defekt gemeldet: {{artikel}}'),
      body: msg(`{{artikelinfo}}

Gemeldet von: {{kontakt}}

{{beschreibung}}

{{fotos}}`),
      button: msg('Meldung öffnen'),
    },
  },
  rental: {
    label: msg('Vermietung von Material'),
    description: msg('An die Verantwortlichen, wenn eine Vermietung definitiv wird und wenn eine definitive geändert oder abgesagt wird.'),
    variables: {
      vorname,
      gemeinde,
      was: { label: msg('Was passiert ist'), sample: msg('Material ist vermietet') },
      titel: { label: msg('Titel der Vermietung'), sample: msg('Sommerfest') },
      kunde: { label: msg('Kundin oder Kunde'), sample: msg('Verein Beispiel') },
      zeitraum: { label: msg('Zeitraum, in dem das Material fehlt'), sample: msg('12.03.2027 bis 14.03.2027') },
      material: { label: msg('Liste des Materials'), sample: msg('- 2 × Funkmikrofon\n- 1 × Mischpult') },
    },
    required: ['zeitraum', 'material'],
    sampleLink: '/material?tab=rentals',
    defaults: {
      subject: '{{was}}: {{titel}} ({{zeitraum}})',
      heading: '{{was}}: {{titel}}',
      body: msg(`Hallo {{vorname}}

Zeitraum: {{zeitraum}}
Kunde: {{kunde}}

{{material}}`),
      button: msg('Vermietung ansehen'),
    },
  },
  automationError: {
    label: msg('Fehler einer Automatik'),
    description: msg('An die Person, die die Automatik für Livestreams oder Podcasts eingeschaltet hat.'),
    variables: {
      vorname,
      gemeinde,
      was: { label: msg('Livestreams oder Podcasts'), sample: msg('Livestreams') },
      fehler: { label: msg('Fehlermeldung'), sample: msg('1 Livestream(s) konnten nicht erstellt werden') },
      details: { label: msg('Betroffene Einträge'), sample: msg('- Gottesdienst: Keine Verbindung zu YouTube') },
    },
    required: ['fehler'],
    sampleLink: '/settings/livestream',
    defaults: {
      subject: msg('kahal.tools: Fehler beim automatischen Erstellen der {{was}}'),
      heading: msg('Fehler beim automatischen Erstellen der {{was}}'),
      body: msg(`Hallo {{vorname}}

Beim automatischen Erstellen der {{was}} ist ein Fehler aufgetreten:

{{fehler}}
{{details}}`),
      button: msg('Details ansehen'),
    },
  },
  libraryAlert: {
    label: msg('Sicherheitslücke in einer Library'),
    description: msg('An den Betreiber, wenn in einer installierten Library oder in Node.js eine neue Sicherheitslücke bekannt wird. Jede Lücke wird einmal gemeldet.'),
    variables: {
      anzahl: { label: msg('Anzahl neuer Meldungen'), sample: '2' },
      details: { label: msg('Liste der Meldungen'), sample: msg(`- beispiel 1.2.3 (hoch): Beschreibung der Lücke
- paket 4.5.6 (mittel, über beispiel): Beschreibung der Lücke`) },
    },
    required: ['details'],
    sampleLink: '/operator/libraries',
    defaults: {
      subject: msg('kahal.tools: neue Sicherheitslücken in Libraries ({{anzahl}})'),
      heading: msg('Neue Sicherheitslücken in Libraries'),
      body: msg(`In Libraries, die auf deinem kahal.tools-Server installiert sind, wurden Sicherheitslücken bekannt:

{{details}}

Nicht jede Lücke betrifft kahal.tools. Die verlinkten Meldungen auf der Seite „Libraries“ zeigen, worum es geht.`),
      button: msg('Libraries ansehen'),
    },
  },
} satisfies Record<string, MailDefinition>;

export type MailKey = keyof typeof DEFINITIONS;
const MAILS: Record<MailKey, MailDefinition> = DEFINITIONS;

export const isMailKey = (key: string): key is MailKey => Object.hasOwn(MAILS, key);

export interface Mail {
  subject: string;
  text: string;
  html: string;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Gemeinsamer Rahmen aller E-Mails. Alle Angaben sind reiner Text. */
export function layoutMail(m: { subject: string; heading: string; body: string; button: string; link: string }): Mail {
  const tidy = (s: string) => s.replace(/\r\n/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  // Betreff ohne Zeilenumbrüche (kann Text aus öffentlichen Formularen enthalten)
  const subject = m.subject.replace(/[\r\n]+/g, ' ').trim().slice(0, 200);
  const body = tidy(m.body);
  const p = body
    .split('\n\n')
    .map((part) => `<p style="margin:0 0 16px;font-size:15px;line-height:1.5">${esc(part).replace(/\n/g, '<br>')}</p>`)
    .join('\n      ');
  const html = `<!doctype html>
<html lang="${currentLanguage()}"><body style="margin:0;padding:24px;background:#f6f6f3;font-family:system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;color:#1c1f1e">
  <table role="presentation" width="100%" style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #e4e6e3;border-radius:14px">
    <tr><td style="padding:28px">
      <p style="margin:0 0 20px;font-weight:700;font-size:15px">kahal.tools</p>
      <h1 style="margin:0 0 12px;font-size:20px;line-height:1.3">${esc(m.heading)}</h1>
      ${p}
      <p style="margin:24px 0"><a href="${esc(m.link)}" style="display:inline-block;background:#1f6f5c;color:#fff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:9px">${esc(m.button)}</a></p>
      <p style="margin:0;font-size:13px;line-height:1.5;color:#69706d">${esc(tr('Falls der Knopf nicht funktioniert:'))}<br><a href="${esc(m.link)}" style="color:#1f6f5c;word-break:break-all">${esc(m.link)}</a></p>
    </td></tr>
  </table>
</body></html>`;
  return { subject, text: `${body}\n\n${m.button}:\n${m.link}\n\nkahal.tools`, html };
}

const TAG = /\{\{\s*([\s\S]*?)\s*\}\}/g;
const placeholders = (text: string) => [...text.matchAll(TAG)].map((m) => parsePath(m[1].split('|')[0].trim())[0] ?? '');

/** Prüft eine geänderte Vorlage: nur bekannte Platzhalter, Pflichtangaben vorhanden */
export function checkTemplate(key: MailKey, input: unknown): MailTemplate {
  const tpl = mailTemplateSchema.parse(input);
  const def = MAILS[key];
  for (const text of Object.values(tpl)) {
    if ((text.match(/\{\{/g)?.length ?? 0) !== (text.match(/\}\}/g)?.length ?? 0)) throw new HttpError(400, tr('Ein Platzhalter ist nicht richtig geschlossen. Richtig ist z.B. {{gemeinde}}.'));
    const unknown = placeholders(text).find((name) => !Object.hasOwn(def.variables, name));
    if (unknown !== undefined) throw new HttpError(400, tr('Den Platzhalter {tag} gibt es bei dieser E-Mail nicht', { tag: `{{${unknown}}}` }));
  }
  const used = new Set(placeholders(tpl.body));
  const missing = def.required?.find((name) => !used.has(name));
  if (missing) throw new HttpError(400, tr('Der Platzhalter {tag} muss im Text vorkommen', { tag: `{{${missing}}}` }));
  return tpl;
}

/** Jede Sprache hat ihre eigene Vorlage; Deutsch ohne Zusatz, wie schon immer */
const settingKey = (key: MailKey, language: Language) => `mail.${key}${language === 'de' ? '' : `.${language}`}`;

const defaultsOf = (key: MailKey, language: Language) => Object.fromEntries(Object.entries(MAILS[key].defaults).map(([k, v]) => [k, tr(v, undefined, language)])) as MailTemplate;

async function storedTemplate(key: MailKey, language: Language): Promise<MailTemplate | null> {
  const parsed = mailTemplateSchema.safeParse(await readOperatorSetting(settingKey(key, language)));
  return parsed.success ? parsed.data : null;
}

function fill(tpl: MailTemplate, vars: Record<string, string>, link: string) {
  const r = (s: string) => render(s, vars);
  return layoutMail({ subject: r(tpl.subject), heading: r(tpl.heading), body: r(tpl.body), button: r(tpl.button), link });
}

/** E-Mail nach der (evtl. angepassten) Vorlage erstellen, in der laufenden Sprache (siehe withLanguage) */
export async function composeMail(key: MailKey, vars: Record<string, string>, link: string): Promise<Mail> {
  const language = currentLanguage();
  return fill((await storedTemplate(key, language)) ?? defaultsOf(key, language), vars, link);
}

/** Vorschau mit Beispielangaben */
export function previewMail(key: MailKey, input: unknown, language: Language): Mail {
  const def = MAILS[key];
  const sample = Object.fromEntries(Object.entries(def.variables).map(([k, v]) => [k, tr(v.sample, undefined, language)]));
  const tpl = checkTemplate(key, input);
  return withLanguage(language, () => fill(tpl, sample, `${config.appUrl}${def.sampleLink}`));
}

/** language: Sprache der Vorlagen; die Beschreibungen erscheinen in der Sprache der Oberfläche */
export async function listMailTemplates(language: Language) {
  return Promise.all(
    (Object.keys(MAILS) as MailKey[]).map(async (key) => {
      const { label, description, variables, required } = MAILS[key];
      const defaults = defaultsOf(key, language);
      const stored = await storedTemplate(key, language);
      return { key, language, label: tr(label), description: tr(description), required: required ?? [], variables: Object.entries(variables).map(([name, v]) => ({ name, label: tr(v.label), sample: tr(v.sample, undefined, language) })), template: stored ?? defaults, defaults, customized: Boolean(stored) };
    }),
  );
}

export async function saveMailTemplate(key: MailKey, input: unknown, language: Language) {
  await writeOperatorSetting(settingKey(key, language), checkTemplate(key, input));
}

export async function resetMailTemplate(key: MailKey, language: Language) {
  await prisma.operatorSetting.deleteMany({ where: { key: settingKey(key, language) } });
}

export const firstNameOf = (name: string) => name.trim().split(/\s+/)[0] ?? '';

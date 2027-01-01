import { Router } from 'express';
import { config } from '../config.js';
import { currentLanguage, tr } from '../lib/i18n.js';
import { PUBLIC_STYLE, publicFooter } from '../lib/publicPage.js';
import { impressumEn, privacyEn, privacyNavEn } from './legalEn.js';
import { getLifecycleSettings, type LifecycleSettings } from '../services/operatorSettings.js';

/**
 * Öffentliche rechtliche Seiten für die ganze Anwendung: /datenschutz (Alias /privacy) und /impressum (Alias /imprint).
 * Serverseitig gerendert, damit sie ohne Anmeldung und ohne JavaScript erreichbar sind
 * (wird u.a. bei der Google-Prüfung und in der Planning-Center-App verlinkt).
 * Angaben zum Betreiber kommen aus der .env (LEGAL_NAME, LEGAL_ADDRESS, LEGAL_EMAIL).
 */
export const legalRouter = Router();

/** Statische Seiten: kein JavaScript, nicht einbettbar */
legalRouter.use(['/datenschutz', '/privacy', '/impressum', '/imprint'], (_req, res, next) => {
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; font-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
  next();
});

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Stand der Erklärung – bei inhaltlichen Änderungen anpassen (auch die englische Fassung in legalEn.ts) */
const UPDATED = '1. Januar 2027';
const UPDATED_EN = '1 January 2027';

/** Kreisbögen wie in der Web-App (components/Brand.tsx) */
const ARCS = `<svg class="arcs" viewBox="0 0 200 200" fill="none" stroke="#8fd3bd" stroke-width="1.2" aria-hidden="true">${Array.from({ length: 9 }, (_, i) => `<circle cx="200" cy="200" r="${30 + i * 20}"/>`).join('')}</svg>`;

/** Gemeinsame Hülle der rechtlichen Seiten; aside steht unter dem Titel auf der grünen Fläche */
function shell(title: string, description: string, content: string, aside = '') {
  return `<!doctype html>
<html lang="${currentLanguage()}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} – kahal.tools</title>
<meta name="description" content="${description}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<style>${PUBLIC_STYLE}
  /* Aufteilung wie Startseite und Anmeldung: links grün und fest, rechts der Text */
  .page { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); min-height: 100vh; }
  .side { position: sticky; top: 0; height: 100vh; overflow: hidden; display: flex; flex-direction: column; padding: 32px var(--pad) 40px; background: #16302a; color: rgba(232, 239, 233, 0.82); }
  .side > div { position: relative; z-index: 1; margin: auto 0; padding: 24px 0; }
  .brand { display: flex; align-items: center; gap: 10px; color: #fff; font-weight: 680; font-size: 1.02rem; letter-spacing: -0.02em; line-height: 1.55; }
  .brand:hover { text-decoration: none; }
  .brand img { width: 28px; height: 28px; flex: none; }
  .brand small { display: block; margin-top: -1px; font-weight: 500; font-size: 0.78rem; letter-spacing: 0; color: rgba(232, 239, 233, 0.6); }
  .side h1 { color: #fff; font-size: clamp(1.85rem, 3.1vw, 3.1rem); font-weight: 650; letter-spacing: -0.03em; line-height: 1.14; margin: 0; overflow-wrap: break-word; hyphens: auto; }
  .side p { margin: 14px 0 0; }
  .side nav ol { margin: 24px 0 0; padding-left: 24px; }
  .side nav li { margin: 3px 0; line-height: 1.55; }
  .side nav a { color: rgba(232, 239, 233, 0.82); }
  .side nav a:hover { color: #fff; }
  .arcs { position: absolute; right: -80px; bottom: -80px; width: clamp(320px, 34vw, 620px); opacity: 0.12; pointer-events: none; }
  .text { display: flex; flex-direction: column; min-width: 0; padding: 112px var(--pad) 26px; }
  main { flex: 1; max-width: 42rem; color: var(--text-2); overflow-wrap: break-word; }
  main > :first-child { margin-top: 0; padding-top: 0; border-top: 0; }
  h2 { color: var(--text); font-size: 1.45rem; font-weight: 650; letter-spacing: -0.02em; line-height: 1.3; margin: 40px 0 10px; padding-top: 28px; border-top: 1px solid var(--line); }
  h3 { color: var(--text); font-size: 1.14rem; font-weight: 640; letter-spacing: -0.012em; line-height: 1.35; margin: 24px 0 4px; }
  p, ul { margin: 8px 0; }
  ul { padding-left: 20px; }
  li { margin: 4px 0; }
  main b { color: var(--text); }
  .todo { padding: 10px 14px; border-radius: 8px; background: #faf0dd; color: #664d03; }
  code { font-size: 0.9em; }
  .public-foot { margin-top: 64px; }
  @media (max-height: 620px) { .side nav li { margin: 0; line-height: 1.4; } .side nav ol { margin-top: 14px; } }
  @media (max-width: 900px) {
    .page { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto 1fr; }
    .side { position: relative; height: auto; padding: 22px var(--pad) 32px; }
    .side > div { margin: 32px 0 0; padding: 0; }
    .text { padding-top: 48px; }
  }
</style>
</head>
<body>
<div class="page">
<header class="side">
  <a class="brand" href="/"><img src="/favicon.svg" alt=""><span>kahal.tools<small>${tr('für Gemeinden')}</small></span></a>
  <div>
    <h1>${title}</h1>
    ${aside}
  </div>
  ${ARCS}
</header>
<div class="text">
<main>
${content}
</main>
${publicFooter()}
</div>
</div>
</body>
</html>`;
}

const days = (n: number) => tr('{n} {n|Tag|Tage}', { n });

/** Name, Adresse und E-Mail des Betreibers als HTML (oder Hinweis, dass die Angaben fehlen) */
function operatorBlock() {
  const { name, address, email } = config.legal;
  return name
    ? `<p><b>${esc(name)}</b>${address ? `<br>${esc(address).replace(/\n/g, '<br>')}` : ''}${email ? `<br>${tr('E-Mail')}: <a href="mailto:${esc(email)}">${esc(email)}</a>` : ''}</p>`
    : `<p class="todo">${tr('Angaben zum Betreiber fehlen: bitte LEGAL_NAME, LEGAL_ADDRESS und LEGAL_EMAIL in der Server-.env setzen.')}</p>`;
}

function impressum() {
  if (currentLanguage() === 'en') return shell('Legal notice', 'Legal notice of kahal.tools', impressumEn({ operator: operatorBlock() }));
  return shell(
    'Impressum',
    'Impressum von kahal.tools',
    `<h2>Betreiber und verantwortlich für den Inhalt</h2>
${operatorBlock()}

<h2>Angebot</h2>
<p>kahal.tools ist eine kostenlose Webanwendung für Kirchgemeinden zur Planung von Livestreams, zur Veröffentlichung von Podcasts und zur Erfassung von Besucherzahlen. Für die Inhalte, die eine Gemeinde damit erstellt und veröffentlicht (z.B. Livestreams, Podcast-Episoden), ist die jeweilige Gemeinde verantwortlich.</p>

<h2>Quellcode</h2>
<p>Der Quellcode von kahal.tools ist Open Source und steht unter der Lizenz AGPL-3.0 auf <a href="https://github.com/byTschus/kahal-tools">GitHub</a>.</p>

<h2>Haftung für Links</h2>
<p>Diese Website enthält Links zu Websites Dritter (z.B. Planning Center, ChurchTools, YouTube). Für deren Inhalte sind ausschliesslich die jeweiligen Anbieter verantwortlich.</p>

<h2>Marken</h2>
<p>Planning Center ist eine Marke von Planning Center Online, Inc. ChurchTools ist ein Angebot der ChurchTools Innovations GmbH. YouTube und Google sind Marken der Google LLC. kahal.tools steht in keiner Verbindung zu diesen Unternehmen und wird von ihnen weder unterstützt noch geprüft.</p>

<h2>Datenschutz</h2>
<p>Wie Personendaten bearbeitet werden, steht in der <a href="/datenschutz">Datenschutzerklärung</a>.</p>`,
  );
}

const PRIVACY_NAV = `<nav>
<ol>
  <li><a href="#verantwortlich">Verantwortlich</a></li>
  <li><a href="#daten">Welche Daten wir bearbeiten</a></li>
  <li><a href="#google">YouTube und Google-Daten</a></li>
  <li><a href="#pco">Planning Center und ChurchTools</a></li>
  <li><a href="#oeffentlich">Öffentliche Inhalte</a></li>
  <li><a href="#cookies">Cookies und lokale Speicherung</a></li>
  <li><a href="#empfaenger">Dienstleister und Speicherort</a></li>
  <li><a href="#dauer">Aufbewahrung und Löschung</a></li>
  <li><a href="#sicherheit">Sicherheit</a></li>
  <li><a href="#rechte">Deine Rechte</a></li>
</ol>
</nav>`;

/** Fristen kommen aus den Einstellungen des Betreibers, damit die Erklärung immer stimmt */
function page({ restoreDays, inactiveMonths, warnDays }: LifecycleSettings) {
  const { email } = config.legal;
  const operator = operatorBlock();
  const contact = email ? `<a href="mailto:${esc(email)}">${esc(email)}</a>` : tr('den oben genannten Betreiber');
  const host = esc(new URL(config.appUrl).host);

  if (currentLanguage() === 'en')
    return shell(
      'Privacy policy',
      'Privacy policy of kahal.tools: which data is processed, for what purpose and where.',
      privacyEn({ operator, contact, host, restoreDays: days(restoreDays), inactiveMonths, warnDays: days(warnDays) }),
      `<p>Last updated: ${UPDATED_EN}</p>${privacyNavEn}`,
    );

  return shell('Datenschutzerklärung', 'Datenschutzerklärung von kahal.tools: welche Daten verarbeitet werden, wozu und wo.', `<p>kahal.tools (${host}) ist eine Webanwendung für Kirchgemeinden. Sie verbindet das Planungstool der Gemeinde (Planning Center oder ChurchTools) mit YouTube-Livestreams, Podcasts und einem Besucherzähler. Diese Erklärung beschreibt, welche Personendaten dabei bearbeitet werden, wozu, wo und wie lange. Sie richtet sich nach dem Schweizer Datenschutzgesetz (DSG) und, soweit anwendbar, nach der EU-Datenschutz-Grundverordnung (DSGVO).</p>

<h2 id="verantwortlich">1. Verantwortlich</h2>
${operator}
<p>Für die Inhalte, die eine Gemeinde in kahal.tools erfasst (z.B. Livestream-Titel, Podcast-Episoden, Besucherzahlen), ist die jeweilige Gemeinde verantwortlich. Der Betreiber bearbeitet diese Daten in ihrem Auftrag, um die Anwendung bereitzustellen.</p>

<h2 id="daten">2. Welche Daten wir bearbeiten</h2>
<h3>Benutzerkonto</h3>
<ul>
  <li>Name, E-Mail-Adresse, Profilbild und die Personen-ID aus dem Planungstool (Planning Center oder ChurchTools)</li>
  <li>Name, ID bzw. ChurchTools-Adresse, Land, Zeitzone und Logo der Organisation (Gemeinde) aus dem Planungstool</li>
  <li>Rolle, Rechte und Gruppen in kahal.tools, gewählte Sprache, Zeitpunkt der letzten Anmeldung</li>
  <li>Zeitpunkt, zu dem die Gemeinde kahal.tools zuletzt benutzt hat</li>
  <li>Zugangs-Tokens für das Planungstool (verschlüsselt gespeichert)</li>
  <li>Bei ChurchTools zusätzlich die Zugangsdaten des OAuth-Clients der Gemeinde (verschlüsselt gespeichert)</li>
</ul>
<p><b>Zweck:</b> Anmeldung, Zuordnung zur richtigen Gemeinde und Rechteverwaltung.</p>

<h3>Einladungen</h3>
<p>Lädt ein Administrator eine Person ein, werden deren Name und E-Mail-Adresse gespeichert und ihr eine E-Mail mit dem Login-Link geschickt.</p>

<h3>E-Mails zum Konto der Gemeinde</h3>
<p>Wird eine Gemeinde gelöscht oder lange nicht benutzt, erhalten ihre Administratoren eine E-Mail dazu (siehe <a href="#dauer">Abschnitt 8</a>).</p>

<h3>Planungsdaten</h3>
<p>Pläne bzw. Events, Ablauf-Elemente, Notizen und Einteilungen (Namen und Positionen bzw. Dienste) werden bei Bedarf direkt aus dem Planungstool abgerufen, um Vorschläge für Livestreams und Podcasts zu erstellen. Gespeichert werden davon nur die ID und der Titel des verknüpften Plans sowie die Texte, die du daraus übernimmst (z.B. Titel, Beschreibung, Name des Predigers).</p>

<h3>Livestreams</h3>
<p>Titel, Beschreibung, Startzeit, Playlist, Vorschaubild und die YouTube-Video-ID der Livestreams sowie Zuschauerzahlen (Spitzenwert und Aufrufe) des YouTube-Kanals der Gemeinde.</p>

<h3>Podcasts</h3>
<p>Titel, Sprecher, Bibelstelle, Beschreibung, Bild, Veröffentlichungsdatum und die Audiodatei der Episoden. Die Audiodatei wird aus dem öffentlichen YouTube-Video der Gemeinde geschnitten und auf den Speicherplatz (FTP-Server) der Gemeinde hochgeladen. Die Zugangsdaten zu diesem Speicherplatz werden verschlüsselt gespeichert.</p>

<h3>Besucherzähler</h3>
<p>Anzahl Besucher pro Ort und Gottesdienst sowie Bemerkungen. Es werden keine Daten über einzelne Besucher erfasst.</p>

<h3>Material</h3>
<p>Angaben zum Material der Gemeinde (Name, Marke, Modell, Bild, Preise, Inventarnummer, Baugruppen usw.) und hochgeladene Quittungen. Wird ein Link zu einem Produkt eingegeben, ruft der Server diese Seite und das Produktbild ab, um die Angaben zu übernehmen; dabei werden keine Daten über dich übermittelt.</p>

<h3>Vermietung</h3>
<p>Vermietet eine Gemeinde Material, speichert sie dazu Angaben zu ihren Kundinnen und Kunden (Name, Kontaktperson, Adresse, E-Mail-Adresse, Telefonnummer, Notizen), die Materialliste mit Zeitraum und Preisen sowie die erstellten Offerten und Rechnungen als PDF. Name, Adresse, E-Mail-Adresse und Telefonnummer einer Person können auf Wunsch aus dem Planungstool der Gemeinde übernommen werden. Ist eine Vermietung definitiv, geht eine E-Mail mit Zeitraum, Material und Name des Kunden an die von der Gemeinde bestimmten Verantwortlichen. Die Gemeinde ist für diese Daten verantwortlich, auch für die Aufbewahrung von Rechnungen.</p>

<h3>Defektmeldungen</h3>
<p>Über die nicht öffentlich verlinkte Meldeseite einer Gemeinde kann jede Person einen Defekt melden. Gespeichert werden die Angaben zum Gerät, die Beschreibung, der angegebene Name und – freiwillig – E-Mail-Adresse und Telefonnummer für Rückfragen sowie bis zu drei Fotos. Die Meldung geht samt Fotos per E-Mail an die von der Gemeinde bestimmten Verantwortlichen. Zum Schutz vor Missbrauch wird die IP-Adresse kurzzeitig im Arbeitsspeicher gezählt (höchstens 10 Meldungen pro Stunde), aber nicht gespeichert.</p>

<h3>Wiki</h3>
<p>Seiten, die eine Gemeinde im Wiki schreibt, mit Bildern und Anhängen. Gespeichert werden auch frühere Fassungen und der Name der Person, die sie geschrieben hat. Teilt die Gemeinde eine Seite öffentlich, kann jede Person mit dem Link die aktuelle Fassung samt Bildern und Anhängen lesen, bis die Gemeinde den Link sperrt; dabei werden keine Daten der lesenden Person gespeichert.</p>
<h3>Passwörter</h3>
<p>Zugangsdaten, die eine Gemeinde im Passwortmanager ablegt (Titel, Benutzername, Adresse, Passwort, Notizen). Passwort und Notizen werden verschlüsselt gespeichert. Protokolliert wird, wer wann ein Passwort angezeigt, erstellt, geändert, gelöscht oder exportiert hat.</p>

<h3>Technische Daten</h3>
<p>Beim Aufruf der Anwendung verarbeitet der Webserver technisch notwendige Angaben wie IP-Adresse, Zeitpunkt, aufgerufene Adresse und Browser-Kennung. Sie dienen dem Betrieb und der Sicherheit und werden vom Hosting-Anbieter nach kurzer Zeit gelöscht. Es gibt keine Werbung, kein Tracking und keine Analyse-Tools.</p>
<p>Damit die Website in der passenden Sprache erscheint, bestimmt der Server aus der IP-Adresse das Land. Dazu dient eine Liste auf dem Server selbst; die IP-Adresse wird nicht weitergegeben, und weder sie noch das Land werden gespeichert.</p>

<h2 id="google">3. YouTube und Google-Daten</h2>
<p>Verbindet eine Gemeinde ihren YouTube-Kanal, erhält kahal.tools über die YouTube Data API Zugriff auf diesen Kanal (Berechtigung <code>https://www.googleapis.com/auth/youtube</code>). kahal.tools verwendet diesen Zugriff ausschliesslich, um:</p>
<ul>
  <li>Livestreams anzulegen, zu bearbeiten, zu löschen und Playlists zuzuordnen,</li>
  <li>Vorschaubilder hochzuladen und Playlists anzulegen,</li>
  <li>vergangene Livestreams aufzulisten und deren Zuschauerzahlen abzurufen,</li>
  <li>Name und Bild des Kanals anzuzeigen.</li>
</ul>
<p>Gespeichert werden Kanal-ID, Kanalname, Kanalbild, die Zugangs-Tokens (verschlüsselt) sowie die oben genannten Angaben zu den Livestreams. Daten aus Google-APIs werden nicht verkauft, nicht für Werbung verwendet, nicht an Dritte weitergegeben (ausser soweit für den Betrieb nötig, siehe <a href="#empfaenger">Dienstleister</a>) und nicht zum Trainieren von KI-Modellen genutzt. Menschen lesen diese Daten nur, wenn die Gemeinde es ausdrücklich wünscht (z.B. bei Support), wenn es aus Sicherheitsgründen oder gesetzlich nötig ist.</p>
<p>Die Nutzung und Weitergabe von Informationen, die kahal.tools von Google-APIs erhält, hält sich an die <a href="https://developers.google.com/terms/api-services-user-data-policy" rel="noopener">Google API Services User Data Policy</a>, einschliesslich der Anforderungen zur eingeschränkten Nutzung (Limited Use requirements).</p>
<p>Es gelten zusätzlich die <a href="https://www.youtube.com/t/terms" rel="noopener">Nutzungsbedingungen von YouTube</a> und die <a href="https://policies.google.com/privacy" rel="noopener">Datenschutzerklärung von Google</a>. Den Zugriff kannst du jederzeit in kahal.tools unter Einstellungen → Livestream → „Trennen“ oder in deinem Google-Konto unter <a href="https://myaccount.google.com/permissions" rel="noopener">myaccount.google.com/permissions</a> widerrufen. Beim Trennen löscht kahal.tools die gespeicherten Zugangs-Tokens.</p>

<h2 id="pco">4. Planning Center und ChurchTools</h2>
<p>Die Anmeldung erfolgt über das Planungstool, das die Gemeinde verwendet.</p>
<h3>Planning Center</h3>
<p>Bei Planning Center (Planning Center Online, Inc., USA) erhält kahal.tools Zugriff auf die Bereiche „People“ (eigene Person und Organisation mit Logo und Adresse, Personensuche beim Einladen, bei der Vermietung auch Adresse und Telefonnummer der gewählten Person) und „Services“ (Pläne, Teams, Ablauf). Es werden nur Daten abgerufen, auf die die angemeldete Person in Planning Center selbst Zugriff hat. Es gilt zusätzlich die <a href="https://www.planningcenter.com/privacy" rel="noopener">Datenschutzerklärung von Planning Center</a>. Den Zugriff kannst du in Planning Center unter den autorisierten Apps deines Kontos widerrufen.</p>
<h3>ChurchTools</h3>
<p>ChurchTools betreibt jede Gemeinde unter ihrer eigenen Adresse, in der Regel bei der ChurchTools Innovations GmbH, Deutschland. kahal.tools erhält bei der Anmeldung Zugriff auf die Schnittstelle (API) dieses ChurchTools mit den Rechten der angemeldeten Person. ChurchTools lässt diesen Zugriff nicht auf einzelne Bereiche einschränken; kahal.tools liest damit ausschliesslich die eigene Person, Name, Zeitzone und Logo der Gemeinde, Kalender, Events mit Ablauf und Diensten sowie Personen bei der Suche für eine Einladung oder eine Vermietung (dort auch Adresse und Telefonnummer der gewählten Person) und ändert in ChurchTools nichts. Für die Daten in ChurchTools ist die Gemeinde verantwortlich, es gilt ihre Datenschutzerklärung. Beenden kann den Zugriff ein Administrator der Gemeinde, indem er den OAuth-Client in den Systemeinstellungen von ChurchTools löscht.</p>

<h2 id="oeffentlich">5. Öffentliche Inhalte</h2>
<p>Bewusst öffentlich sind der Podcast-Feed (<code>/feeds/…</code>), das Podcast-Widget zum Einbetten (<code>/embed/…</code>) und die Livestreams auf YouTube. Sie enthalten die Angaben, die die Gemeinde zur Veröffentlichung bestimmt hat (z.B. Titel, Sprecher, Beschreibung, Bild). Das Widget setzt keine Cookies. Die Audiodatei wird vom Speicherplatz der Gemeinde geladen; YouTube wird erst aufgerufen, wenn jemand auf den Video-Link klickt.</p>

<h2 id="cookies">6. Cookies und lokale Speicherung</h2>
<ul>
  <li><code>kt_session</code>: hält dich angemeldet (30 Tage, in der Demo 1 Tag, technisch notwendig).</li>
  <li><code>kt_operator</code>: hält den Betreiber in seiner Verwaltung angemeldet (12 Stunden, nur beim Betreiber).</li>
  <li><code>kt_oauth</code>: schützt die Anmeldung beim Planungstool bzw. die Verbindung mit YouTube (15 Minuten, technisch notwendig).</li>
  <li><code>kt_lang</code>: merkt sich die Sprache, wenn du ohne Anmeldung eine wählst (1 Jahr).</li>
</ul>
<p>Die öffentliche Demo enthält nur erfundene Daten. Du brauchst dafür kein Konto, und was du dort eingibst, wird nicht gespeichert.</p>
<p>Weitere Daten werden nicht im Browser gespeichert, und es werden keine Cookies von Drittanbietern gesetzt.</p>

<h2 id="empfaenger">7. Dienstleister und Speicherort</h2>
<ul>
  <li><b>Infomaniak Network SA</b>, Genf, Schweiz: Hosting der Anwendung und der Datenbank, Rechenserver für die Podcast-Verarbeitung, Versand der E-Mails. Die Daten liegen in Rechenzentren in der Schweiz.</li>
  <li><b>Planning Center Online, Inc.</b>, USA (Gemeinden mit Planning Center): Anmeldung und Planungsdaten (siehe <a href="#pco">Abschnitt 4</a>).</li>
  <li><b>ChurchTools der Gemeinde</b> (Gemeinden mit ChurchTools): Anmeldung und Planungsdaten (siehe <a href="#pco">Abschnitt 4</a>).</li>
  <li><b>Google LLC / Google Ireland Ltd.</b>: YouTube-Livestreams und -Statistiken (siehe <a href="#google">Abschnitt 3</a>).</li>
  <li><b>Speicherplatz der Gemeinde</b> (FTP-Server, von der Gemeinde gewählt): Ablage der Podcast-Audiodateien und des Feeds.</li>
</ul>
<p>Bei Planning Center und Google können Daten in die USA übermittelt werden. Diese Anbieter stützen sich dafür auf anerkannte Garantien (z.B. das Swiss-U.S. bzw. EU-U.S. Data Privacy Framework oder Standardvertragsklauseln).</p>

<h2 id="dauer">8. Aufbewahrung und Löschung</h2>
<ul>
  <li>Konto- und Gemeindedaten bleiben gespeichert, solange die Gemeinde kahal.tools nutzt. Entfernt ein Administrator eine Person, wird ihr Konto gelöscht.</li>
  <li>Livestream-, Podcast-, Besucher-, Material-, Vermietungs-, Wiki- und Passwortdaten (inkl. Quittungen, Defektmeldungen, früheren Fassungen und Protokoll) bleiben, bis die Gemeinde sie löscht. Löscht eine Gemeinde einen Livestream, wird er auch auf YouTube gelöscht.</li>
  <li>Zugangs-Tokens werden beim Trennen der Verbindung bzw. beim Widerruf gelöscht oder ungültig.</li>
  <li><b>Gemeinde löschen:</b> Ein Administrator kann die Gemeinde jederzeit unter Einstellungen → Gemeinde löschen. Sie ist sofort gesperrt und kann noch ${days(restoreDays)} wiederhergestellt werden. Danach werden alle ihre Daten endgültig vom Server gelöscht.</li>
  <li><b>Inaktive Gemeinden:</b> Benutzt ${inactiveMonths === 1 ? 'einen Monat' : `${inactiveMonths} Monate`} lang niemand aus der Gemeinde kahal.tools, erhalten ihre Administratoren eine Warnung per E-Mail. Meldet sich danach ${days(warnDays)} lang niemand an, werden alle Daten der Gemeinde endgültig vom Server gelöscht.</li>
  <li>In Sicherungskopien des Hosting-Anbieters können gelöschte Daten noch enthalten sein, bis diese Kopien überschrieben werden.</li>
  <li>Inhalte auf YouTube und auf dem Speicherplatz der Gemeinde bleiben dort, bis die Gemeinde sie selbst entfernt.</li>
</ul>

<h2 id="sicherheit">9. Sicherheit</h2>
<p>Die Verbindung ist durchgehend per HTTPS verschlüsselt. Zugangs-Tokens und Passwörter für Drittdienste werden verschlüsselt in der Datenbank abgelegt. Der Zugriff innerhalb einer Gemeinde ist über Rollen und Rechte geregelt; Gemeinden sehen nur ihre eigenen Daten. Der Betreiber sieht in seiner Verwaltung Name, Status und letzte Benutzung der Gemeinden, ihre Benutzer (Name, E-Mail-Adresse, Rolle, letzte Anmeldung) und die Anzahl der Einträge, aber nicht deren Inhalte.</p>

<h2 id="rechte">10. Deine Rechte</h2>
<p>Du kannst Auskunft über deine Daten verlangen sowie deren Berichtigung, Löschung, Herausgabe oder die Einschränkung der Bearbeitung. Wende dich dafür an ${contact} oder an einen Administrator deiner Gemeinde. Du hast zudem das Recht, dich beim Eidgenössischen Datenschutz- und Öffentlichkeitsbeauftragten (<a href="https://www.edoeb.admin.ch" rel="noopener">EDÖB</a>) oder, im EU-Raum, bei der zuständigen Aufsichtsbehörde zu beschweren.</p>
<p>Wird diese Erklärung geändert, gilt die hier veröffentlichte Fassung.</p>`, `<p>Stand: ${UPDATED}</p>${PRIVACY_NAV}`);
}

legalRouter.get(['/datenschutz', '/privacy'], async (_req, res) => {
  res.type('html').send(page(await getLifecycleSettings()));
});

legalRouter.get(['/impressum', '/imprint'], (_req, res) => {
  res.type('html').send(impressum());
});

import { ArrowRight, BookOpen, CalendarDays, Check, EyeOff, Gift, KeyRound, Mic, Package, QrCode, Radio, Server, Users, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Arcs, Brand } from '../components/Brand';
import { LanguageSwitch } from '../components/LanguageSwitch';
import { NameAndLogo } from '../components/NameAndLogo';
import { getLanguage, rich, tr } from '../lib/i18n';

const FACTS: { icon: LucideIcon; title: string }[] = [
  { icon: Gift, title: tr('Gratis, für immer') },
  { icon: Server, title: tr('Server in der Schweiz') },
  { icon: EyeOff, title: tr('Kein Tracking') },
];

const MORE: { icon: LucideIcon; name: string; text: string }[] = [
  { icon: Users, name: tr('Besucherzähler'), text: tr('Besucher vor Ort und im Livestream erfassen und auswerten.') },
  { icon: Package, name: tr('Material'), text: tr('Geräte, Käufe und Quittungen verwalten und Material vermieten.') },
  { icon: BookOpen, name: tr('Wiki'), text: tr('Anleitungen und Schemas für das ganze Team.') },
  { icon: KeyRound, name: tr('Passwörter'), text: tr('Zugangsdaten verschlüsselt ablegen und gezielt teilen.') },
];

function Step({ icon: Icon, label, title, children }: { icon: LucideIcon; label: string; title: string; children: ReactNode }) {
  return (
    <li className="landing-step">
      <span className="icon-tile">
        <Icon size={20} strokeWidth={1.8} />
      </span>
      <div>
        <span className="landing-step-label">{label}</span>
        <b>{title}</b>
        {children}
      </div>
    </li>
  );
}

/** Startseite für alle, die nicht angemeldet sind: zuerst der Nutzen, dann Kosten und Vertrauen */
export function LandingPage() {
  const en = getLanguage() === 'en';
  return (
    <div className="landing">
      <header className="landing-top">
        <Brand subtitle={tr('für Gemeinden')} />
        <Link to="/login" className="btn">
          {tr('Anmelden')}
        </Link>
      </header>

      <main>
        <section className="landing-split landing-hero">
          <div className="landing-pane landing-pane-green">
            <div className="landing-claim">
              <h1>{tr('Dein Livestream entsteht aus dem Gottesdienstplan, und die Predigt wird danach automatisch zum Podcast.')}</h1>
              <p>{tr('kahal.tools verbindet Planning Center oder ChurchTools mit YouTube und eurem Podcast. Titel, Startzeit, Bild und Bibelstelle stehen schon im Plan, also tippt sie niemand nochmals ab.')}</p>
              <div className="landing-actions">
                <Link to="/demo" className="btn primary large">
                  {tr('Demo ansehen')}{' '}<ArrowRight size={16} />
                </Link>
                <Link to="/login" className="btn large">
                  {tr('Eigene Gemeinde einrichten')}
                </Link>
              </div>
              <small>{tr('Die Demo braucht kein Konto.')}</small>
            </div>
            <ul className="landing-facts" aria-label={tr('Kosten und Datenschutz')}>
              {FACTS.map(({ icon: Icon, title }) => (
                <li key={title}>
                  <Icon size={18} strokeWidth={1.8} /> {title}
                </li>
              ))}
            </ul>
            <Arcs />
          </div>
          <div className="landing-pane landing-pane-center">
          <ol className="landing-flow" aria-label={tr('Vom Plan zum Podcast')}>
            <Step icon={CalendarDays} label={tr('Plan')} title={en ? 'When the storm comes' : 'Wenn der Sturm kommt'}>
              <span>{en ? 'Sunday, 10:00' : 'Sonntag, 10:00 Uhr'}</span>
              <span>{en ? 'Sermon: Mark 4:35–41' : 'Predigt: Markus 4,35–41'}</span>
            </Step>
            <Step icon={Radio} label={tr('Livestream')} title={en ? 'When the storm comes | Anchored' : 'Wenn der Sturm kommt | Fest verankert'}>
              <span>{tr('Angelegt auf YouTube, mit Bild und Beschreibung')}</span>
              <span className="landing-ok">
                <Check size={14} />
                {tr('Startet um 9:55 Uhr')}
              </span>
            </Step>
            <Step icon={Mic} label={tr('Podcast')} title={en ? 'When the storm comes' : 'Wenn der Sturm kommt'}>
              <span>{tr('Predigt ausgeschnitten, Ton angeglichen')}</span>
              <span className="landing-ok">
                <Check size={14} />
                {tr('Im Feed für Apple Podcasts und Spotify')}
              </span>
            </Step>
          </ol>
          </div>
        </section>

        <section className="landing-split landing-split-swap">
          <div className="landing-pane landing-pane-soft landing-pane-center">
            <div className="landing-sticker" aria-hidden="true">
              <QrCode size={150} strokeWidth={1.2} />
              <b>{tr('Defekt? Hier melden.')}</b>
              <span>{tr('Funkmikrofon 2')}</span>
            </div>
          </div>
          <div className="landing-pane">
            <h2>{tr('Das Mikrofon knackt? QR‑Code scannen, melden, fertig.')}</h2>
            <p>{tr('Klebe einen QR-Code auf jedes Gerät. Wer einen Defekt bemerkt, scannt ihn mit dem Handy und beschreibt das Problem, auf Wunsch mit Foto und ohne Anmeldung. Die Verantwortlichen bekommen eine E-Mail, und das Gerät ist als defekt markiert.')}</p>
          </div>
        </section>

        <section className="landing-pane landing-more">
          <h2>{tr('Auch dabei, wenn ihr es braucht')}</h2>
          <div>
            {MORE.map(({ icon: Icon, name, text }) => (
              <div key={name}>
                <span className="icon-tile">
                  <Icon size={20} strokeWidth={1.8} />
                </span>
                <h3>{name}</h3>
                <p>{text}</p>
              </div>
            ))}
          </div>
          <p>{tr('Für jede Person legst du fest, welche Tools sie sieht.')}</p>
        </section>

        <NameAndLogo />

        <section className="landing-split landing-trust">
          <div className="landing-pane">
            <h2>{tr('Wer dahinter steht')}</h2>
            <p>
              {tr('Ich bin Josia Langhart und arbeite in meiner Gemeinde ehrenamtlich in der Technik mit. kahal.tools ist entstanden, weil ich die technischen Aufgaben rund um den Gottesdienst vereinfachen wollte. Ich betreibe es in meiner Freizeit.')}
            </p>
            <p>{rich('Kontakt und Adresse stehen im {link}.', { link: <a href="/impressum">{tr('Impressum')}</a> })}</p>
          </div>
          <div className="landing-pane landing-faq">
            <h2>{tr('Häufige Fragen')}</h2>
            <details>
              <summary>{tr('Was kostet kahal.tools?')}</summary>
              <p>{tr('Nichts, und das soll immer so bleiben. Es gibt keine bezahlte Version und keine Grenze, ab der du zahlen müsstest. Planning Center, ChurchTools und der Speicherplatz für den Podcast sind eigene Angebote mit eigenen Preisen.')}</p>
            </details>
            <details>
              <summary>{tr('Was brauchen wir dafür?')}</summary>
              <p>{tr('Planning Center oder ChurchTools für die Anmeldung und die Pläne. Für Livestreams einen YouTube-Kanal, für den Podcast einen Speicherplatz mit FTP-Zugang, zum Beispiel beim Webhosting eurer Website.')}</p>
            </details>
            <details>
              <summary>{tr('Wo liegen unsere Daten?')}</summary>
              <p>
                {rich('Bei Infomaniak in der Schweiz. Jede Gemeinde sieht nur ihre eigenen Daten, Passwörter und Zugangsdaten sind verschlüsselt gespeichert. Livestreams liegen bei YouTube. Alles Weitere steht in der {link}.', { link: <a href="/datenschutz">{tr('Datenschutzerklärung')}</a> })}
              </p>
              <p>{tr('Keine Analysedienste, nur die Cookies, die es für Anmeldung und Sprache braucht.')}</p>
            </details>
            <details>
              <summary>{tr('Was passiert, wenn Josia aufhört?')}</summary>
              <p>{tr('kahal.tools hängt an einer Person, und ich kann nicht garantieren, dass es immer weiterläuft. So ist es heute:')}</p>
              <ul>
                <li>{tr('Livestreams liegen auf eurem YouTube-Kanal, Podcast-Dateien auf eurem eigenen Speicherplatz. Auch der Feed lässt sich dort ablegen.')}</li>
                <li>{tr('Materialliste und Besucherzahlen kannst du jederzeit als Excel-Datei herunterladen, das ganze Wiki als Markdown mit Bildern und Anhängen.')}</li>
                <li>{tr('Administratoren können alle Passwörter als Datei für einen anderen Passwortmanager herunterladen. Bewahre wichtige Zugangsdaten zusätzlich an einem zweiten Ort auf.')}</li>
              </ul>
            </details>
          </div>
        </section>

        <section className="landing-pane landing-pane-green landing-end">
          <div>
            <h2>{tr('Schau dich in der Demo-Gemeinde um')}</h2>
            <p>{tr('Mit erfundenen Gottesdiensten, Podcasts und Geräten. Du kannst überall hineinklicken, gespeichert wird nichts.')}</p>
          </div>
          <Link to="/demo" className="btn primary large">
            {tr('Demo ansehen')}{' '}<ArrowRight size={16} />
          </Link>
          <Arcs />
        </section>
      </main>

      <footer className="landing-foot">
        <a href="#name">{tr('Name und Logo')}</a>
        <Link to="/login">{tr('Anmelden')}</Link>
        <a href="/datenschutz">{tr('Datenschutz')}</a>
        <a href="/impressum">{tr('Impressum')}</a>
        <LanguageSwitch />
      </footer>
    </div>
  );
}

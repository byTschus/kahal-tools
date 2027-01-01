import { getLanguage, rich, tr } from '../lib/i18n';
import { ArrowRight, BookOpen, KeyRound, Mic, Package, Radio, Users, type LucideIcon } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Brand, BrandMark } from '../components/Brand';
import { LanguageSwitch } from '../components/LanguageSwitch';

const TOOLS: { icon: LucideIcon; name: string; text: string }[] = [
  { icon: Radio, name: tr('Livestream'), text: tr('Streams direkt aus dem Gottesdienstplan anlegen: Titel, Beschreibung, Startzeit und Vorschaubild kommen aus dem Plan.') },
  { icon: Mic, name: tr('Podcast'), text: tr('Die Predigt aus dem Livestream herausschneiden und als Podcast veröffentlichen, auf Wunsch automatisch.') },
  { icon: Users, name: tr('Besucherzähler'), text: tr('Besucher vor Ort und im Livestream erfassen und über die Zeit auswerten.') },
  { icon: Package, name: tr('Material'), text: tr('Geräte, Käufe und Quittungen verwalten. Defekte lassen sich ohne Anmeldung melden, etwa per QR-Code am Gerät. Material vermieten, mit Kalender, Offerte und QR-Rechnung.') },
  { icon: BookOpen, name: tr('Wiki'), text: tr('Anleitungen, Kanallisten und Netzwerkschemas an einem Ort, mit Diagrammen und Zeichnungen.') },
  { icon: KeyRound, name: tr('Passwörter'), text: tr('Zugangsdaten der Gemeinde verschlüsselt ablegen und gezielt mit dem Team teilen.') },
];

/** Ein Teil des Logos allein (gleiche Masse wie BrandMark) */
function LogoPart({ part }: { part: 'tool' | 'people' }) {
  return (
    <svg className="brand-mark" width={96} height={96} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="#1f6f5c" />
      {part === 'tool' ? (
        <>
          <path d="M10.8 8.6v16.6" stroke="#fff" strokeWidth="4.3" strokeLinecap="round" />
          <circle cx="10.8" cy="8.6" r="2.9" fill="#fff" />
          <path d="M9.85 4.7v2.95a.95.95 0 0 0 1.9 0V4.7z" fill="#1f6f5c" />
        </>
      ) : (
        <>
          <path d="M14.15 17.6 18.75 13.74M14.15 17.6 18.75 21.46" stroke="#fff" strokeWidth="4.3" strokeLinecap="round" fill="none" />
          <circle cx="23.23" cy="9.98" r="2.6" fill="#8fd3bd" />
          <circle cx="23.23" cy="25.22" r="2.6" fill="#8fd3bd" />
        </>
      )}
    </svg>
  );
}

/** Öffentliche Seite: was kahal.tools ist, was „Kahal“ bedeutet und was das Logo zeigt */
export function AboutPage() {
  return (
    <div className="about">
      <header className="about-top">
        <Brand href="/ueber" />
        <Link to="/login" className="btn primary">
          {tr('Anmelden')}{' '}<ArrowRight size={16} />
        </Link>
      </header>

      <main className="about-main">
        <section className="about-hero">
          <h1>{tr('Werkzeuge für die Gemeinde')}</h1>
          <p className="about-lead">
            {tr('kahal.tools fasst die Technik rund um den Gottesdienst an einem Ort zusammen: vom Livestream über den Podcast bis zum Material im Technikraum. Es ist für die Menschen gedacht, die in Kirchgemeinden Woche für Woche Ton, Bild und Stream möglich machen, meist ehrenamtlich.')}
          </p>
        </section>

        <section>
          <h2>{tr('Was kahal.tools kann')}</h2>
          <div className="about-tools">
            {TOOLS.map(({ icon: Icon, name, text }) => (
              <div key={name} className="about-tool">
                <span className="icon-tile">
                  <Icon size={20} strokeWidth={1.8} />
                </span>
                <div>
                  <h3>{name}</h3>
                  <p>{text}</p>
                </div>
              </div>
            ))}
          </div>
          <p>
            {rich('kahal.tools ist mit dem Planungstool der Gemeinde verbunden, mit {b} oder {b2}. Angemeldet wird mit dem Konto, das man dort schon hat, und die Gottesdienstpläne stehen in allen Tools zur Verfügung. Jede Gemeinde sieht nur ihre eigenen Daten, und für jede Person lässt sich festlegen, welche Tools sie nutzen darf.', { b: <b>Planning Center</b>, b2: <b>ChurchTools</b> })}
          </p>
        </section>

        <section className="about-word">
          <h2>{tr('Was bedeutet „Kahal“?')}</h2>
          <p className="about-hebrew" lang="he" dir="rtl">
            קָהָל
          </p>
          <p>
            <b>Kahal</b>{' '}{rich('(hebräisch {em}, gesprochen «ka-hal») bedeutet {b} oder {b2}. Im Alten Testament steht das Wort für das Volk Gottes, das zusammenkommt, etwa am Sinai, als Gott zu den Versammelten spricht. Die griechische Übersetzung des Alten Testaments gibt es oft mit {em2} wieder, dem Wort, das im Neuen Testament für die Gemeinde steht.', { em: <i>qahal</i>, b: <b>{tr('Versammlung')}</b>, b2: <b>{tr('versammelte Gemeinde')}</b>, em2: <i>ekklesia</i> })}
          </p>
          <p>
            {tr('Gemeint ist also kein Gebäude, sondern die Menschen, die sich versammeln. Genau ihnen dient die Technik: Sie hilft, dass alle den Gottesdienst gut hören und sehen, im Saal und zu Hause am Livestream.')}
          </p>
        </section>

        <section className="about-logo">
          <div className="about-equation" aria-label={tr('Werkzeug und Menschen ergeben das Logo')}>
            <figure>
              <LogoPart part="tool" />
              <figcaption>{tr('Werkzeug')}</figcaption>
            </figure>
            <span aria-hidden="true">+</span>
            <figure>
              <LogoPart part="people" />
              <figcaption>{tr('Menschen')}</figcaption>
            </figure>
            <span aria-hidden="true">=</span>
            <figure>
              <BrandMark size={96} />
              <figcaption>kahal.tools</figcaption>
            </figure>
          </div>
          <div>
            <h2>{tr('Das Logo')}</h2>
            <p>{tr('Das Logo ist ein K für kahal.tools und verbindet beide Teile des Namens:')}</p>
            <ul>
              <li>
                <b>{tr('Tools:')}</b>{' '}{tr('Der Stamm des K ist ein Schraubenschlüssel, das Werkzeug.')}
              </li>
              <li>
                <b>Kahal:</b>{' '}{tr('Die beiden Arme mit den runden Köpfen sind Menschen, die aufeinander zugehen und zusammenkommen, die Gemeinde.')}
              </li>
            </ul>
            <p>{tr('Das Werkzeug trägt die Menschen: Die Technik steht nicht im Mittelpunkt, sondern im Dienst der Gemeinde.')}</p>
          </div>
        </section>
      </main>

      <footer className="about-foot">
        <Link to="/login">{tr('Anmelden')}</Link>
        <a href={`/datenschutz?lang=${getLanguage()}`}>{tr('Datenschutz')}</a>
        <a href={`/impressum?lang=${getLanguage()}`}>{tr('Impressum')}</a>
        <LanguageSwitch />
      </footer>
    </div>
  );
}

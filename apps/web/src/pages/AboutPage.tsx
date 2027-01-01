import { ArrowRight, BookOpen, KeyRound, Mic, Package, Radio, Users, type LucideIcon } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Brand, BrandMark } from '../components/Brand';

const TOOLS: { icon: LucideIcon; name: string; text: string }[] = [
  { icon: Radio, name: 'Livestream', text: 'Streams direkt aus dem Gottesdienstplan anlegen: Titel, Beschreibung, Startzeit und Vorschaubild kommen aus dem Plan.' },
  { icon: Mic, name: 'Podcast', text: 'Die Predigt aus dem Livestream herausschneiden und als Podcast veröffentlichen, auf Wunsch automatisch.' },
  { icon: Users, name: 'Besucherzähler', text: 'Besucher vor Ort und im Livestream erfassen und über die Zeit auswerten.' },
  { icon: Package, name: 'Material', text: 'Geräte, Käufe und Quittungen verwalten. Defekte lassen sich ohne Anmeldung melden, etwa per QR-Code am Gerät. Material vermieten, mit Kalender, Offerte und QR-Rechnung.' },
  { icon: BookOpen, name: 'Wiki', text: 'Anleitungen, Kanallisten und Netzwerkschemas an einem Ort, mit Diagrammen und Zeichnungen.' },
  { icon: KeyRound, name: 'Passwörter', text: 'Zugangsdaten der Gemeinde verschlüsselt ablegen und gezielt mit dem Team teilen.' },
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
          Anmelden <ArrowRight size={16} />
        </Link>
      </header>

      <main className="about-main">
        <section className="about-hero">
          <h1>Werkzeuge für die Gemeinde</h1>
          <p className="about-lead">
            kahal.tools fasst die Technik rund um den Gottesdienst an einem Ort zusammen: vom Livestream über den Podcast bis zum Material im Technikraum. Es ist für die
            Menschen gedacht, die in Kirchgemeinden Woche für Woche Ton, Bild und Stream möglich machen, meist ehrenamtlich.
          </p>
        </section>

        <section>
          <h2>Was kahal.tools kann</h2>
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
            kahal.tools ist mit dem Planungstool der Gemeinde verbunden, mit <b>Planning Center</b> oder <b>ChurchTools</b>. Angemeldet wird mit dem Konto, das man dort
            schon hat, und die Gottesdienstpläne stehen in allen Tools zur Verfügung. Jede Gemeinde sieht nur ihre eigenen Daten, und für jede Person lässt sich
            festlegen, welche Tools sie nutzen darf.
          </p>
        </section>

        <section className="about-word">
          <h2>Was bedeutet „Kahal“?</h2>
          <p className="about-hebrew" lang="he" dir="rtl">
            קָהָל
          </p>
          <p>
            <b>Kahal</b> (hebräisch <i>qahal</i>, gesprochen «ka-hal») bedeutet <b>Versammlung</b> oder <b>Gemeinde</b>. Im Alten Testament steht das Wort für das Volk
            Gottes, das zusammenkommt, etwa am Sinai, als Gott zu den Versammelten spricht. Die griechische Übersetzung des Alten Testaments gibt es oft mit{' '}
            <i>ekklesia</i> wieder, dem Wort, das im Neuen Testament für die Gemeinde steht.
          </p>
          <p>
            Gemeint ist also kein Gebäude, sondern die Menschen, die sich versammeln. Genau ihnen dient die Technik: Sie hilft, dass alle den Gottesdienst gut
            hören und sehen, im Saal und zu Hause am Livestream.
          </p>
        </section>

        <section className="about-logo">
          <div className="about-equation" aria-label="Werkzeug und Menschen ergeben das Logo">
            <figure>
              <LogoPart part="tool" />
              <figcaption>Werkzeug</figcaption>
            </figure>
            <span aria-hidden="true">+</span>
            <figure>
              <LogoPart part="people" />
              <figcaption>Menschen</figcaption>
            </figure>
            <span aria-hidden="true">=</span>
            <figure>
              <BrandMark size={96} />
              <figcaption>kahal.tools</figcaption>
            </figure>
          </div>
          <div>
            <h2>Das Logo</h2>
            <p>Das Logo ist ein K für kahal.tools und verbindet beide Teile des Namens:</p>
            <ul>
              <li>
                <b>Tools:</b> Der Stamm des K ist ein Schraubenschlüssel, das Werkzeug.
              </li>
              <li>
                <b>Kahal:</b> Die beiden Arme mit den runden Köpfen sind Menschen, die aufeinander zugehen und zusammenkommen, die Gemeinde.
              </li>
            </ul>
            <p>Das Werkzeug trägt die Menschen: Die Technik steht nicht im Mittelpunkt, sondern im Dienst der Gemeinde.</p>
          </div>
        </section>
      </main>

      <footer className="about-foot">
        <Link to="/login">Anmelden</Link>
        <a href="/datenschutz">Datenschutz</a>
        <a href="/impressum">Impressum</a>
      </footer>
    </div>
  );
}

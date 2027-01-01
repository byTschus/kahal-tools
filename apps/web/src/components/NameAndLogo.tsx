import { rich, tr } from '../lib/i18n';
import { Arcs, BrandMark } from './Brand';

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

/** Für die Startseite: was „Kahal“ bedeutet und was das Logo zeigt */
export function NameAndLogo() {
  return (
    <>
      <section id="name" className="landing-split">
        <div className="landing-pane landing-pane-green landing-pane-center">
          <p className="landing-hebrew" lang="he" dir="rtl">
            קָהָל
          </p>
          <Arcs />
        </div>
        <div className="landing-pane">
          <h2>{tr('Was bedeutet „Kahal“?')}</h2>
          <p>
            <b>Kahal</b>{' '}{rich('(hebräisch {em}, gesprochen «ka-hal») bedeutet {b} oder {b2}. Im Alten Testament steht das Wort für das Volk Gottes, das zusammenkommt, etwa am Sinai, als Gott zu den Versammelten spricht. Die griechische Übersetzung des Alten Testaments gibt es oft mit {em2} wieder, dem Wort, das im Neuen Testament für die Gemeinde steht.', { em: <i>qahal</i>, b: <b>{tr('Versammlung')}</b>, b2: <b>{tr('versammelte Gemeinde')}</b>, em2: <i>ekklesia</i> })}
          </p>
          <p>
            {tr('Gemeint ist also kein Gebäude, sondern die Menschen, die sich versammeln. Genau ihnen dient die Technik: Sie hilft, dass alle den Gottesdienst gut hören und sehen, im Saal und zu Hause am Livestream.')}
          </p>
        </div>
      </section>

      <section className="landing-split landing-split-swap">
        <div className="landing-pane landing-pane-soft landing-pane-center">
          <div className="landing-equation" role="img" aria-label={tr('Werkzeug und Menschen ergeben das Logo')}>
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
        </div>
        <div className="landing-pane">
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
    </>
  );
}

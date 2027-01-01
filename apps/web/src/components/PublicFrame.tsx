import { ArrowRight, Code, EyeOff, Gift, Server, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { getLanguage, tr } from '../lib/i18n';
import { Arcs, Brand } from './Brand';
import { LanguageSwitch } from './LanguageSwitch';

/** Quellcode von kahal.tools, auch in apps/server/src/lib/publicPage.ts */
export const REPO_URL = 'https://github.com/byTschus/kahal-tools';

/**
 * Gerüst der Seiten ohne Anmeldung: Logo, Fusszeile und grüne Fläche stehen überall gleich.
 * Datenschutz und Impressum kommen vom Server und bilden es in apps/server/src/lib/publicPage.ts nach.
 */
export function PublicHeader({ subtitle = tr('für Gemeinden'), href, children }: { subtitle?: string; href?: string; children?: ReactNode }) {
  return (
    <header className="public-top">
      <Brand subtitle={subtitle} href={href} />
      {children}
    </header>
  );
}

export function PublicFooter() {
  return (
    <footer className="public-foot">
      <Link to="/">{tr('Startseite')}</Link>
      <Link to="/login">{tr('Anmelden')}</Link>
      <a href={`/datenschutz?lang=${getLanguage()}`}>{tr('Datenschutz')}</a>
      <a href={`/impressum?lang=${getLanguage()}`}>{tr('Impressum')}</a>
      <a href={REPO_URL} target="_blank" rel="noopener noreferrer">
        GitHub
      </a>
      <LanguageSwitch />
    </footer>
  );
}

/** Helle Seite mit Kopf und Fusszeile, der Inhalt steht in der Mitte */
export function PublicPage({ subtitle, href, children }: { subtitle?: string; href?: string; children: ReactNode }) {
  return (
    <div className="public public-plain">
      <PublicHeader subtitle={subtitle} href={href} />
      {children}
      <PublicFooter />
    </div>
  );
}

const FACTS: { icon: LucideIcon; title: string; href?: string }[] = [
  { icon: Gift, title: tr('Gratis, für immer') },
  { icon: Server, title: tr('Server in der Schweiz') },
  { icon: EyeOff, title: tr('Kein Tracking') },
  { icon: Code, title: tr('Open Source'), href: REPO_URL },
];

/** Grüne Fläche mit der Aussage von kahal.tools (children: weitere Knöpfe), auf der Startseite und neben der Anmeldung */
export function ClaimPane({ heading: Heading, children }: { heading: 'h1' | 'h2'; children: ReactNode }) {
  return (
    <div className="landing-pane landing-pane-green">
      <div className="landing-claim">
        <Heading>{tr('Dein Livestream entsteht aus dem Gottesdienstplan, und die Predigt wird danach automatisch zum Podcast.')}</Heading>
        <p>{tr('kahal.tools verbindet Planning Center oder ChurchTools mit YouTube und eurem Podcast. Titel, Startzeit, Bild und Bibelstelle stehen schon im Plan, also tippt sie niemand nochmals ab.')}</p>
        <div className="landing-actions">
          <Link to="/demo" className="btn primary large">
            {tr('Demo ansehen')}{' '}<ArrowRight size={16} />
          </Link>
          {children}
        </div>
        <small>{tr('Die Demo braucht kein Konto.')}</small>
      </div>
      <ul className="landing-facts" aria-label={tr('Kosten und Datenschutz')}>
        {FACTS.map(({ icon: Icon, title, href }) => (
          <li key={title}>
            <Icon size={18} strokeWidth={1.8} />{' '}
            {href ? (
              <a href={href} target="_blank" rel="noopener noreferrer">
                {title}
              </a>
            ) : (
              title
            )}
          </li>
        ))}
      </ul>
      <Arcs />
    </div>
  );
}

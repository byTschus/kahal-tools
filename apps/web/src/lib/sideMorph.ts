import { useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useLocation, useNavigationType } from 'react-router-dom';

const isLogin = (path: string) => path === '/login' || path.startsWith('/login/');

/** Wartet, bis die neue Seite fertig geladen ist (höchstens 0,8 s), damit sie nicht mitten in der Animation springt */
async function pageReady() {
  const until = Date.now() + 800;
  while ((!document.querySelector('.landing-hero') || document.querySelector('.spinner')) && Date.now() < until) await new Promise((done) => setTimeout(done, 20));
}

/**
 * Zwischen Startseite und Anmeldung bleibt die grüne Fläche stehen, und der rechte Teil verwandelt sich
 * (Animation: view-transition-name in styles.css). Gibt die Adresse zurück, deren Seite gerade zu zeigen ist.
 * Kann der Browser das nicht oder sind Animationen abgestellt, wechselt die Seite sofort.
 */
export function useSideMorph(enabled: boolean) {
  const live = useLocation();
  const byHistory = useNavigationType() === 'POP';
  const latest = useRef(live);
  latest.current = live;
  const [shown, setShown] = useState(live);

  const between = (isLogin(live.pathname) && shown.pathname === '/') || (live.pathname === '/' && isLogin(shown.pathname));
  const morph = enabled && between && 'startViewTransition' in document && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  useLayoutEffect(() => {
    if (!morph) {
      setShown(live);
      return;
    }
    const root = document.documentElement;
    // Nur wenn der rechte Teil zu sehen ist; weiter unten auf der Startseite wird bloss überblendet
    root.classList.toggle('side-morph', window.scrollY < window.innerHeight / 3);
    const transition = document.startViewTransition(async () => {
      // Inzwischen kann schon wieder gewechselt worden sein
      flushSync(() => setShown(latest.current));
      if (!byHistory) window.scrollTo(0, 0);
      await pageReady();
    });
    // Bricht der Browser die Animation ab (z.B. Fenster im Hintergrund), ist die Seite trotzdem gewechselt
    transition.ready.catch(() => undefined);
    void transition.finished.catch(() => undefined).then(() => root.classList.remove('side-morph'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live]);

  return morph ? shown : live;
}

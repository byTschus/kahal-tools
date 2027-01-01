import { useEffect, useRef } from 'react';
import { PublicPage } from '../components/PublicFrame';
import { Alert, Spinner } from '../components/ui';
import { api, useAction } from '../lib/api';
import { tr } from '../lib/i18n';

/** /demo: öffnet die Demo-Gemeinde ohne Konto (auch als Link zum Weitergeben) */
export function DemoPage() {
  const { run, error } = useAction();
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void run(async () => {
      await api.post('/auth/demo');
      window.location.replace('/');
    });
  }, [run]);

  return (
    <PublicPage>
      <main className="demo-entry">
        {error ? (
          <>
            <Alert>{error}</Alert>
            <a className="btn" href="/">
              {tr('Zur Startseite')}
            </a>
          </>
        ) : (
          <Spinner label={tr('Demo wird vorbereitet …')} />
        )}
      </main>
    </PublicPage>
  );
}

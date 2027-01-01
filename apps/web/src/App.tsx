import { lazy, Suspense, useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Layout } from './components/Layout';
import { Spinner } from './components/ui';
import { useApi } from './lib/api';
import { MeProvider } from './lib/auth';
import { setTimeZone } from './lib/format';
import { useSideMorph } from './lib/sideMorph';
import type { Me } from './lib/types';

// Öffentlich geteilte Anleitung: braucht den Wiki-Editor zum Anzeigen
const SharedWikiPage = lazy(() => import('./pages/SharedWikiPage').then((m) => ({ default: m.SharedWikiPage })));
import { Dashboard } from './pages/Dashboard';
import { BlockedPage, LoginPage, PendingPage } from './pages/Login';

// Jede Seite wird erst geladen, wenn sie geöffnet wird: die App startet schneller
const LivestreamPage = lazy(() => import('./pages/LivestreamPage').then((m) => ({ default: m.LivestreamPage })));
const PodcastCreatePage = lazy(() => import('./pages/PodcastCreatePage').then((m) => ({ default: m.PodcastCreatePage })));
const PodcastPage = lazy(() => import('./pages/PodcastPage').then((m) => ({ default: m.PodcastPage })));
const SettingsPage = lazy(() => import('./pages/settings/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const VisitorsPage = lazy(() => import('./pages/VisitorsPage').then((m) => ({ default: m.VisitorsPage })));
const MaterialPage = lazy(() => import('./pages/MaterialPage').then((m) => ({ default: m.MaterialPage })));
const PasswordsPage = lazy(() => import('./pages/PasswordsPage').then((m) => ({ default: m.PasswordsPage })));
const LandingPage = lazy(() => import('./pages/LandingPage').then((m) => ({ default: m.LandingPage })));
const DemoPage = lazy(() => import('./pages/DemoPage').then((m) => ({ default: m.DemoPage })));
// Der Editor ist gross: erst laden, wenn das Wiki geöffnet wird
const WikiPage = lazy(() => import('./pages/WikiPage').then((m) => ({ default: m.WikiPage })));
// Nur für den Betreiber von kahal.tools
const OperatorApp = lazy(() => import('./pages/operator/OperatorApp').then((m) => ({ default: m.OperatorApp })));

export function App() {
  const { pathname } = useLocation();
  const withoutAccount = pathname === '/ueber' || pathname === '/demo' || pathname.startsWith('/anleitung/');
  const isOperator = /^\/operator(\/|$)/.test(pathname);
  // Auch auf der Anmeldeseite: dann steht beim Wechsel zur Startseite schon fest, was dort zu zeigen ist
  const { data: me, error, loading, reload } = useApi<Me>(withoutAccount || isOperator ? null : '/api/me');
  const location = useSideMorph(!me);
  const isPublic = withoutAccount || location.pathname === '/login' || location.pathname.startsWith('/login/');

  useEffect(() => {
    if (me) setTimeZone(me.tenant.timeZone);
  }, [me]);

  if (isOperator)
    return (
      <Suspense fallback={<Spinner />}>
        <OperatorApp />
      </Suspense>
    );
  if (isPublic)
    return (
      <Suspense fallback={<Spinner />}>
      <Routes location={location}>
        <Route path="/setup" element={<Navigate to="/login" replace />} />
        <Route path="/login/:slug?" element={<LoginPage />} />
        <Route path="/demo" element={<DemoPage />} />
        {/* Frühere Seite, ihr Inhalt steht jetzt auf der Startseite (der Server leitet auch weiter) */}
        <Route path="/ueber" element={<Navigate to="/" replace />} />
        <Route
          path="/anleitung/:token"
          element={
            <Suspense fallback={<Spinner />}>
              <SharedWikiPage />
            </Suspense>
          }
        />
      </Routes>
      </Suspense>
    );
  if (loading && !me) return <Spinner />;
  // Ohne Anmeldung: auf der Startseite zeigen, was das Tool bringt; Links in die App führen zum Login
  if ((error?.status === 401 || !me) && location.pathname === '/')
    return (
      <Suspense fallback={<Spinner />}>
        <LandingPage />
      </Suspense>
    );
  if (error?.status === 401 || !me) return <Navigate to="/login" replace />;
  if (me.tenant.blocked) return <BlockedPage me={me} blocked={me.tenant.blocked} reload={reload} />;
  if (me.user.status !== 'active') return <PendingPage me={me} />;

  return (
    <MeProvider me={me} reload={reload}>
      <Layout>
        <Suspense fallback={<Spinner />}>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/livestream" element={<LivestreamPage />} />
          <Route path="/podcast" element={<PodcastPage />} />
          <Route path="/podcast/new" element={<PodcastCreatePage />} />
          <Route path="/visitors" element={<VisitorsPage />} />
          <Route path="/material" element={<MaterialPage />} />
          <Route
            path="/wiki/:id?"
            element={
              <Suspense fallback={<Spinner />}>
                <WikiPage />
              </Suspense>
            }
          />
          <Route path="/passwords" element={<PasswordsPage />} />
          <Route path="/settings/:tab?" element={<SettingsPage />} />
          <Route path="/pending" element={<Navigate to="/" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </Suspense>
      </Layout>
    </MeProvider>
  );
}

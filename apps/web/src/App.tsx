import { lazy, Suspense, useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Layout } from './components/Layout';
import { Spinner } from './components/ui';
import { useApi } from './lib/api';
import { MeProvider } from './lib/auth';
import { setTimeZone } from './lib/format';
import type { Me } from './lib/types';
import { AboutPage } from './pages/AboutPage';

// Öffentlich geteilte Anleitung: braucht den Wiki-Editor zum Anzeigen
const SharedWikiPage = lazy(() => import('./pages/SharedWikiPage').then((m) => ({ default: m.SharedWikiPage })));
import { Dashboard } from './pages/Dashboard';
import { LivestreamPage } from './pages/LivestreamPage';
import { BlockedPage, LoginPage, PendingPage } from './pages/Login';
import { PodcastCreatePage } from './pages/PodcastCreatePage';
import { PodcastPage } from './pages/PodcastPage';
import { SettingsPage } from './pages/settings/SettingsPage';
import { VisitorsPage } from './pages/VisitorsPage';
import { MaterialPage } from './pages/MaterialPage';
import { PasswordsPage } from './pages/PasswordsPage';

// Der Editor ist gross: erst laden, wenn das Wiki geöffnet wird
const WikiPage = lazy(() => import('./pages/WikiPage').then((m) => ({ default: m.WikiPage })));
// Nur für den Betreiber von kahal.tools
const OperatorApp = lazy(() => import('./pages/operator/OperatorApp').then((m) => ({ default: m.OperatorApp })));

export function App() {
  const location = useLocation();
  const isPublic = location.pathname === '/login' || location.pathname.startsWith('/login/') || location.pathname === '/ueber' || location.pathname.startsWith('/anleitung/');
  const isOperator = /^\/operator(\/|$)/.test(location.pathname);
  const { data: me, error, loading, reload } = useApi<Me>(isPublic || isOperator ? null : '/api/me');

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
      <Routes>
        <Route path="/setup" element={<Navigate to="/login" replace />} />
        <Route path="/login/:slug?" element={<LoginPage />} />
        <Route path="/ueber" element={<AboutPage />} />
        <Route
          path="/anleitung/:token"
          element={
            <Suspense fallback={<Spinner />}>
              <SharedWikiPage />
            </Suspense>
          }
        />
      </Routes>
    );
  if (loading && !me) return <Spinner />;
  if (error?.status === 401 || !me) return <Navigate to="/login" replace />;
  if (me.tenant.blocked) return <BlockedPage me={me} blocked={me.tenant.blocked} reload={reload} />;
  if (me.user.status !== 'active') return <PendingPage me={me} />;

  return (
    <MeProvider me={me} reload={reload}>
      <Layout>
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
      </Layout>
    </MeProvider>
  );
}

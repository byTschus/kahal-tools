import { Building2, Clock, LogOut, Mail, Menu, Package, Server, Users, X } from 'lucide-react';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { Brand } from '../../components/Brand';
import { NavItem } from '../../components/Layout';
import { Alert, Button, Card, Field, Spinner } from '../../components/ui';
import { api, useAction, useApi } from '../../lib/api';
import { LibrariesPage } from './LibrariesPage';
import { WorkerPage } from './WorkerPage';
import { LifecyclePage } from './LifecyclePage';
import { MailsPage } from './MailsPage';
import { TenantPage } from './TenantPage';
import { TenantsPage } from './TenantsPage';
import { OperatorUsersPage } from './UsersPage';

interface Session {
  email: string | null;
  configured: boolean;
  mailEnabled: boolean;
}

/** Verwaltung für den Betreiber von kahal.tools. Eigene Anmeldung, unabhängig von der Sitzung einer Gemeinde. */
export function OperatorApp() {
  const { data: session, error, reload } = useApi<Session>('/api/operator/session');
  if (error) return <Alert>{error.message}</Alert>;
  if (!session) return <Spinner />;
  if (!session.email) return <OperatorLogin session={session} onLogin={reload} />;
  return (
    <OperatorLayout email={session.email} onLogout={reload}>
      <Routes>
        <Route path="/operator" element={<TenantsPage />} />
        <Route path="/operator/tenants/:id" element={<TenantPage />} />
        <Route path="/operator/users" element={<OperatorUsersPage />} />
        <Route path="/operator/libraries" element={<LibrariesPage />} />
        <Route path="/operator/worker" element={<WorkerPage />} />
        <Route path="/operator/lifecycle" element={<LifecyclePage />} />
        <Route path="/operator/mails/:key?" element={<MailsPage email={session.email} />} />
        <Route path="*" element={<Navigate to="/operator" replace />} />
      </Routes>
    </OperatorLayout>
  );
}

function OperatorLayout({ email, onLogout, children }: { email: string; onLogout: () => void; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const { pathname, hash } = useLocation();
  const navigate = useNavigate();
  // Anmelde-Link geöffnet, obwohl schon angemeldet: Schlüssel nicht in der Adresszeile stehen lassen
  useEffect(() => {
    if (hash) navigate(pathname, { replace: true });
  }, [hash, pathname, navigate]);
  const logout = async () => {
    await api.post('/api/operator/logout');
    onLogout();
  };
  return (
    <div className="app">
      <div className="mobile-bar">
        <Brand href="/operator" subtitle="Betreiber" />
        <Button variant="ghost" icon={Menu} onClick={() => setOpen(true)} aria-label="Menü öffnen" />
      </div>
      <aside className={`sidebar ${open ? 'open' : ''}`} onClick={() => setOpen(false)}>
        <div className="row between" style={{ flexWrap: 'nowrap' }}>
          <Brand href="/operator" subtitle="Betreiber" />
          <Button variant="ghost" icon={X} className="sidebar-close" aria-label="Menü schliessen" />
        </div>
        <NavItem to="/operator" end icon={Building2} active={pathname.startsWith('/operator/tenants')}>
          Gemeinden
        </NavItem>
        <NavItem to="/operator/users" icon={Users}>
          Benutzer
        </NavItem>
        <NavItem to="/operator/libraries" icon={Package}>
          Libraries
        </NavItem>
        <NavItem to="/operator/worker" icon={Server}>
          Worker-Server
        </NavItem>
        <div className="nav-section">Einstellungen</div>
        <NavItem to="/operator/lifecycle" icon={Clock}>
          Fristen
        </NavItem>
        <NavItem to="/operator/mails" icon={Mail}>
          E-Mail-Vorlagen
        </NavItem>
        <div className="nav-spacer" />
        <div className="user-box">
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="name">{email}</div>
            <small>Betreiber</small>
          </div>
          <Button variant="ghost" size="small" icon={LogOut} onClick={logout} title="Abmelden" aria-label="Abmelden" />
        </div>
      </aside>
      <main className="main narrow">{children}</main>
    </div>
  );
}

function OperatorLogin({ session, onLogin }: { session: Session; onLogin: () => void }) {
  const navigate = useNavigate();
  // Der Schlüssel steht hinter #. Eingelöst wird er erst per Klick, damit ihn kein Link-Prüfer eines Mailprogramms verbraucht.
  const { hash } = useLocation();
  const [token, setToken] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState<number | null>(null);
  const action = useAction();

  useEffect(() => {
    if (!hash) return;
    setToken(new URLSearchParams(hash.slice(1)).get('token'));
    navigate('/operator', { replace: true });
  }, [hash, navigate]);

  const request = (e: FormEvent) => {
    e.preventDefault();
    void action.run(async () => setSent((await api.post<{ minutes: number }>('/api/operator/login/request', { email })).minutes));
  };
  const login = () =>
    void action.run(async () => {
      try {
        await api.post('/api/operator/login', { token });
        onLogin();
      } catch (err) {
        setToken(null);
        throw err;
      }
    });

  return (
    <div className="operator-login">
      <Brand subtitle="Betreiber" href="/operator" />
      <Card title={<h1>Verwaltung</h1>}>
        <div className="stack">
          <Alert>{action.error}</Alert>
          {!session.configured ? (
            <Alert kind="info">
              Dieser Bereich ist ausgeschaltet. Zum Einschalten <code>OPERATOR_EMAIL</code> in der .env auf dem Server setzen und kahal.tools neu starten.
            </Alert>
          ) : token ? (
            <Button variant="primary" size="large" busy={action.busy} onClick={login}>
              Als Betreiber anmelden
            </Button>
          ) : sent ? (
            <>
              <p style={{ margin: 0 }}>
                Wenn <b>{email}</b> als Betreiber eingetragen ist, bekommst du gleich eine E-Mail mit einem Link. Er gilt {sent} Minuten.
              </p>
              <Button variant="ghost" onClick={() => setSent(null)}>
                Andere Adresse eingeben
              </Button>
            </>
          ) : (
            <form className="stack" onSubmit={request}>
              {!session.mailEnabled && (
                <Alert kind="warning">
                  Der E-Mail-Versand ist nicht eingerichtet. Den Link erzeugst du auf dem Server mit <code>npm run operator:link</code>.
                </Alert>
              )}
              <Field label="E-Mail-Adresse des Betreibers" hint="Du bekommst einen Link zum Anmelden.">
                <input type="email" required autoFocus autoComplete="email" value={email} aria-label="E-Mail-Adresse" onChange={(e) => setEmail(e.target.value)} />
              </Field>
              <Button variant="primary" type="submit" busy={action.busy}>
                Link anfordern
              </Button>
            </form>
          )}
        </div>
      </Card>
    </div>
  );
}

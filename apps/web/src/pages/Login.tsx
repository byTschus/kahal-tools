import { ArrowLeft, ArrowRight, BookOpen, Mic, Package, Radio, Users } from 'lucide-react';
import { type FormEvent, type ReactNode, useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Brand } from '../components/Brand';
import { CopyField } from '../components/CopyField';
import { Alert, Avatar, Button, Field, Spinner } from '../components/ui';
import { api, useAction, useApi } from '../lib/api';
import { logoutFrom } from '../lib/auth';
import { fmtDate } from '../lib/format';
import type { Me, TenantBlocked } from '../lib/types';

interface Provider {
  key: string;
  label: string;
  requiresApp: boolean;
  /** Jede Gemeinde hat eine eigene Adresse und eigene Zugangsdaten (ChurchTools) */
  appPerTenant: boolean;
  globalApp: boolean;
}

function AuthShell({ children, wide }: { children: ReactNode; wide?: boolean }) {
  return (
    <div className="auth-page">
      <aside className="auth-aside">
        <Brand subtitle="für Gemeinden" />
        <div>
          <h2>Die Technik rund um den Gottesdienst – an einem Ort.</h2>
          <ul>
            <li>
              <Radio size={18} />
              <span>
                <b>Livestream</b>Streams direkt aus dem Plan anlegen, mit Titel, Beschreibung und Startzeit.
              </span>
            </li>
            <li>
              <Mic size={18} />
              <span>
                <b>Podcast</b>Die Predigt aus dem Stream schneiden und automatisch veröffentlichen.
              </span>
            </li>
            <li>
              <Users size={18} />
              <span>
                <b>Besucherzähler</b>Besucher vor Ort und online erfassen und auswerten.
              </span>
            </li>
            <li>
              <Package size={18} />
              <span>
                <b>Material</b>Geräte und Quittungen verwalten, Defekte melden.
              </span>
            </li>
            <li>
              <BookOpen size={18} />
              <span>
                <b>Wiki</b>Anleitungen und Schemas für das ganze Team.
              </span>
            </li>
          </ul>
          <Link to="/ueber" className="auth-about">
            Mehr über kahal.tools <ArrowRight size={15} />
          </Link>
        </div>
        <small style={{ color: 'rgba(232,239,233,0.5)' }}>Verbunden mit Planning Center und ChurchTools</small>
        <svg className="lines" viewBox="0 0 200 200" fill="none" stroke="#8fd3bd" strokeWidth="1.2" aria-hidden="true">
          {Array.from({ length: 9 }, (_, i) => (
            <circle key={i} cx="200" cy="200" r={30 + i * 20} />
          ))}
        </svg>
      </aside>
      <main className="auth-main">
        <div className={`auth-card ${wide ? 'wide' : ''}`}>
          <div className="auth-mobile-brand">
            <Brand />
          </div>
          {children}
        </div>
        <nav className="auth-legal" aria-label="Rechtliches">
          <Link to="/ueber">Über kahal.tools</Link>
          <a href="/datenschutz">Datenschutz</a>
          <a href="/impressum">Impressum</a>
        </nav>
      </main>
    </div>
  );
}

/** /login und /login/:slug */
export function LoginPage() {
  const { slug } = useParams();
  const [params] = useSearchParams();
  if (slug) return <TenantLogin slug={slug} />;
  return params.has('churchtools') ? <ChurchToolsLogin /> : <GenericLogin />;
}

function TenantLogin({ slug }: { slug: string }) {
  const [params] = useSearchParams();
  const loggedOut = params.has('logout');
  const { data: tenant, loading, error } = useApi<{ name: string; slug: string; avatarUrl: string | null; provider: { key: string; label: string }; ready: boolean; address?: string }>(
    `/auth/tenant/${encodeURIComponent(slug)}`,
  );
  return (
    <AuthShell>
      {loading ? (
        <Spinner />
      ) : error || !tenant ? (
        <>
          <h1>Gemeinde nicht gefunden</h1>
          <p className="lead">Zum Kürzel „{slug}“ gibt es keine Gemeinde.</p>
          <Link to="/login" className="btn block">
            <ArrowLeft size={16} /> Zur Anmeldung
          </Link>
        </>
      ) : (
        <>
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <Avatar name={tenant.name} url={tenant.avatarUrl} size={44} />
            <div>
              <h1>{tenant.name}</h1>
              <small>Anmeldung bei kahal.tools</small>
            </div>
          </div>
          <Alert>{params.get('error')}</Alert>
          {loggedOut && <Alert kind="success">Du bist abgemeldet.</Alert>}
          {tenant.ready ? (
            <a
              className="btn primary large block"
              href={`/auth/${tenant.provider.key}/login?tenant=${encodeURIComponent(tenant.slug)}`}
            >
              Mit {tenant.provider.label} anmelden <ArrowRight size={16} />
            </a>
          ) : tenant.address ? (
            <>
              <Alert kind="warning">Für {tenant.name} sind keine {tenant.provider.label}-Zugangsdaten hinterlegt. Ein Administrator muss sie neu eintragen.</Alert>
              <Link to={setupLink(tenant.address)} className="btn primary large block">
                Zugangsdaten eintragen <ArrowRight size={16} />
              </Link>
            </>
          ) : (
            <Alert kind="warning">
              Auf dem Server sind noch keine {tenant.provider.label}-Zugangsdaten hinterlegt. Bitte den Betreiber von kahal.tools kontaktieren.
            </Alert>
          )}
          <Link to="/login" className="btn large block">
            Bei einer anderen Gemeinde anmelden
          </Link>
          {loggedOut && tenant.ready && tenant.address && (
            <small>
              In {tenant.provider.label} bist du im Browser weiterhin angemeldet. Für ein anderes Konto von {tenant.name} melde dich zuerst{' '}
              <a href={`https://${tenant.address}`} target="_blank" rel="noopener noreferrer">
                dort
              </a>{' '}
              ab.
            </small>
          )}
          {tenant.ready && tenant.address && params.get('error') && (
            <small>
              Wurde der OAuth-Client in {tenant.provider.label} geändert oder gelöscht?{' '}
              <Link to={setupLink(tenant.address)}>Zugangsdaten neu eintragen</Link> (nur für Administratoren)
            </small>
          )}
        </>
      )}
    </AuthShell>
  );
}

const setupLink = (address: string) => `/login?churchtools=${encodeURIComponent(address)}&setup=1`;

interface ChurchToolsLookup {
  address: string;
  name: string;
  /** Kürzel, falls die Gemeinde schon eingerichtet ist */
  slug: string | null;
  redirectUri: string;
}

/**
 * /login?churchtools=<Adresse>: zuerst die Adresse des eigenen ChurchTools, dann anmelden oder (beim ersten Mal)
 * den OAuth-Client der Gemeinde eintragen. Mit &setup=1 lassen sich die Zugangsdaten ersetzen.
 */
function ChurchToolsLogin() {
  const [params, setParams] = useSearchParams();
  const given = params.get('churchtools') ?? '';
  const setup = params.get('setup') === '1';
  const [address, setAddress] = useState(given);
  const [found, setFound] = useState<ChurchToolsLookup | null>(null);
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const { busy, error, run } = useAction();

  const lookup = async (value: string) => {
    const result = await run(() => api.post<ChurchToolsLookup>('/auth/churchtools/lookup', { address: value }));
    if (!result) return;
    if (result.slug && !setup) window.location.href = `/auth/churchtools/login?tenant=${encodeURIComponent(result.slug)}`;
    else setFound(result);
  };

  // Nach einem Fehler bei der Einrichtung oder über einen Link: direkt weiter zum Formular
  useEffect(() => {
    if (given && setup) void lookup(given);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submitAddress = (e: FormEvent) => {
    e.preventDefault();
    void lookup(address);
  };
  const submitSetup = async (e: FormEvent) => {
    e.preventDefault();
    const result = await run(() => api.post<{ url: string }>('/auth/churchtools/setup', { address: found!.address, clientId, clientSecret }));
    if (result) window.location.href = result.url;
  };
  const back = () => {
    setFound(null);
    setParams({ churchtools: '' }, { replace: true });
  };

  if (!found)
    return (
      <AuthShell>
        <h1>Mit ChurchTools anmelden</h1>
        <p className="lead">Gib die Adresse ein, unter der du euer ChurchTools im Browser öffnest.</p>
        <Alert>{error ?? params.get('error')}</Alert>
        <form className="stack" onSubmit={submitAddress}>
          <Field label="Adresse eures ChurchTools">
            <input
              type="text"
              inputMode="url"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              autoFocus
              placeholder="gemeinde.church.tools"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
            />
          </Field>
          <Button type="submit" variant="primary" busy={busy} disabled={!address.trim()}>
            Weiter
          </Button>
        </form>
        <small>
          <Link to="/login">Andere Anmeldung wählen</Link>
        </small>
      </AuthShell>
    );

  return (
    <AuthShell wide>
      <h1>{found.slug ? 'Zugangsdaten ersetzen' : 'ChurchTools verbinden'}</h1>
      <p className="lead">
        {found.slug ? (
          <>
            Trage den neuen OAuth-Client von <b>{found.name}</b> ein und melde dich danach als Administrator an. Alle anderen Personen müssen sich danach ebenfalls
            neu anmelden.
          </>
        ) : (
          <>
            <b>{found.name}</b> ({found.address}) ist noch nicht bei kahal.tools. Für die Einrichtung brauchst du in ChurchTools Zugriff auf die
            Systemeinstellungen.
          </>
        )}
      </p>
      <Alert>{error ?? params.get('error')}</Alert>
      <ol style={{ margin: 0, paddingLeft: 20, display: 'grid', gap: 6 }}>
        <li>
          In ChurchTools <b>Systemeinstellungen → Login</b> öffnen und einen <b>OAuth-Client</b> hinzufügen, z.B. mit dem Namen „kahal.tools“.
        </li>
        <li>Diese Redirect-URI eintragen:</li>
      </ol>
      <CopyField value={found.redirectUri} />
      <form className="stack" onSubmit={submitSetup}>
        <Field label="Client-Identifikator">
          <input type="text" autoComplete="off" spellCheck={false} value={clientId} onChange={(e) => setClientId(e.target.value)} />
        </Field>
        <Field label="Client-Secret" hint="ChurchTools zeigt das Secret nur einmal, direkt nach dem Anlegen. Es wird verschlüsselt gespeichert.">
          <input type="password" autoComplete="off" value={clientSecret} onChange={(e) => setClientSecret(e.target.value)} />
        </Field>
        <small>
          Alle Personen, die kahal.tools benutzen, brauchen in ChurchTools das Recht „Über ChurchTools-Konto in Drittsystem einloggen“.
          {!found.slug && ' Mit der ersten Anmeldung wirst du Administrator der Gemeinde in kahal.tools.'}
        </small>
        <div className="row">
          <Button type="submit" variant="primary" busy={busy} disabled={!clientId.trim() || !clientSecret.trim()}>
            Speichern und bei ChurchTools anmelden
          </Button>
          <Button type="button" variant="ghost" onClick={back}>
            Andere Adresse
          </Button>
        </div>
      </form>
    </AuthShell>
  );
}

function GenericLogin() {
  const [params] = useSearchParams();
  const { data: providers, loading } = useApi<Provider[]>('/auth/providers');
  const available = providers?.filter((p) => p.globalApp || p.appPerTenant) ?? [];

  return (
    <AuthShell>
      <h1>Anmelden</h1>
      <p className="lead">Melde dich mit dem Konto an, das du in eurem Planungstool benutzt. Deine Gemeinde wird dabei automatisch erkannt.</p>
      <Alert>{params.get('error')}</Alert>
      {loading ? (
        <Spinner />
      ) : available.length ? (
        <div className="stack">
          {available.map((p, i) => (
            <a key={p.key} className={`btn large block ${i === 0 ? 'primary' : ''}`} href={p.appPerTenant ? `/login?${p.key}=` : `/auth/${p.key}/login`}>
              Mit {p.label} anmelden <ArrowRight size={16} />
            </a>
          ))}
          <small>
            Ist deine Gemeinde noch nicht bei kahal.tools, wird sie bei der ersten Anmeldung eingerichtet und du wirst Administrator. Weitere Personen lädt ein
            Administrator ein oder schaltet sie nach der Anmeldung frei.
          </small>
        </div>
      ) : (
        <Alert kind="warning">Auf dem Server ist noch kein Planungstool eingerichtet. Bitte den Betreiber von kahal.tools kontaktieren.</Alert>
      )}
    </AuthShell>
  );
}

/** Gemeinde gelöscht (ein Administrator kann sie wiederherstellen) oder vom Betreiber gesperrt */
export function BlockedPage({ me, blocked, reload }: { me: Me; blocked: TenantBlocked; reload: () => Promise<void> }) {
  const action = useAction();
  const { name } = me.tenant;
  return (
    <AuthShell>
      {blocked.status === 'purging' ? (
        <>
          <h1>{name} wird gelöscht</h1>
          <p className="lead">Alle Daten werden gerade endgültig gelöscht.</p>
        </>
      ) : blocked.suspended ? (
        <>
          <h1>{name} ist gesperrt</h1>
          <p className="lead">
            Der Betreiber von kahal.tools hat die Gemeinde gesperrt. Bitte wende dich an ihn, die Kontaktangaben stehen im{' '}
            <a href="/impressum">Impressum</a>.
          </p>
          {blocked.reason && <p>Grund: {blocked.reason}</p>}
        </>
      ) : (
        <>
          <h1>{name} wurde gelöscht</h1>
          <p className="lead">
            {blocked.deletedBy} hat die Gemeinde am {fmtDate(blocked.deletedAt, false)} gelöscht. Bis am <b>{fmtDate(blocked.purgeAt)}</b> kann sie ein Administrator wiederherstellen. Danach werden
            alle Daten endgültig gelöscht.
          </p>
        </>
      )}
      <Alert>{action.error}</Alert>
      <div className="row">
        {blocked.canRestore && (
          <Button
            variant="primary"
            busy={action.busy}
            onClick={() =>
              void action.run(async () => {
                await api.post('/api/tenant/restore');
                await reload();
              })
            }
          >
            Gemeinde wiederherstellen
          </Button>
        )}
        <Button variant="ghost" onClick={() => logoutFrom(me.tenant.slug)}>
          Abmelden
        </Button>
      </div>
    </AuthShell>
  );
}

export function PendingPage({ me }: { me: Me }) {
  const logout = () => logoutFrom(me.tenant.slug);
  return (
    <AuthShell>
      <h1>Hallo {me.user.name.split(' ')[0]}</h1>
      {me.user.status === 'disabled' ? (
        <p className="lead">Dein Zugang zu {me.tenant.name} ist deaktiviert. Bitte wende dich an einen Administrator.</p>
      ) : (
        <p className="lead">
          Deine Anfrage für <b>{me.tenant.name}</b> ist eingegangen. Sobald ein Administrator dich freischaltet, kannst du loslegen.
        </p>
      )}
      <div className="row">
        <Button variant="primary" onClick={() => window.location.reload()}>
          Erneut prüfen
        </Button>
        <Button variant="ghost" onClick={logout}>
          Abmelden
        </Button>
      </div>
    </AuthShell>
  );
}

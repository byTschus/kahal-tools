import { getLanguage, rich, tr } from '../lib/i18n';
import { ArrowLeft, ArrowRight, BookOpen, Mic, Package, Radio, Users } from 'lucide-react';
import { type FormEvent, type ReactNode, useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Brand } from '../components/Brand';
import { LanguageSwitch } from '../components/LanguageSwitch';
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
        <Brand subtitle={tr('für Gemeinden')} />
        <div>
          <h2>{tr('Die Technik rund um den Gottesdienst – an einem Ort.')}</h2>
          <ul>
            <li>
              <Radio size={18} />
              <span>
                <b>{tr('Livestream')}</b>{tr('Streams direkt aus dem Plan anlegen, mit Titel, Beschreibung und Startzeit.')}
              </span>
            </li>
            <li>
              <Mic size={18} />
              <span>
                <b>{tr('Podcast')}</b>{tr('Die Predigt aus dem Stream schneiden und automatisch veröffentlichen.')}
              </span>
            </li>
            <li>
              <Users size={18} />
              <span>
                <b>{tr('Besucherzähler')}</b>{tr('Besucher vor Ort und online erfassen und auswerten.')}
              </span>
            </li>
            <li>
              <Package size={18} />
              <span>
                <b>{tr('Material')}</b>{tr('Geräte und Quittungen verwalten, Defekte melden.')}
              </span>
            </li>
            <li>
              <BookOpen size={18} />
              <span>
                <b>{tr('Wiki')}</b>{tr('Anleitungen und Schemas für das ganze Team.')}
              </span>
            </li>
          </ul>
          <Link to="/ueber" className="auth-about">
            {tr('Mehr über kahal.tools')}{' '}<ArrowRight size={15} />
          </Link>
        </div>
        <small style={{ color: 'rgba(232,239,233,0.5)' }}>{tr('Verbunden mit Planning Center und ChurchTools')}</small>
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
        <nav className="auth-legal" aria-label={tr('Rechtliches')}>
          <Link to="/ueber">{tr('Über kahal.tools')}</Link>
          <a href={`/datenschutz?lang=${getLanguage()}`}>{tr('Datenschutz')}</a>
          <a href={`/impressum?lang=${getLanguage()}`}>{tr('Impressum')}</a>
          <LanguageSwitch />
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
          <h1>{tr('Gemeinde nicht gefunden')}</h1>
          <p className="lead">{tr('Zum Kürzel „{slug}“ gibt es keine Gemeinde.', { slug })}</p>
          <Link to="/login" className="btn block">
            <ArrowLeft size={16} />{' '}{tr('Zur Anmeldung')}
          </Link>
        </>
      ) : (
        <>
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <Avatar name={tenant.name} url={tenant.avatarUrl} size={44} />
            <div>
              <h1>{tenant.name}</h1>
              <small>{tr('Anmeldung bei kahal.tools')}</small>
            </div>
          </div>
          <Alert>{params.get('error')}</Alert>
          {loggedOut && <Alert kind="success">{tr('Du bist abgemeldet.')}</Alert>}
          {tenant.ready ? (
            <a
              className="btn primary large block"
              href={`/auth/${tenant.provider.key}/login?tenant=${encodeURIComponent(tenant.slug)}`}
            >
              {tr('Mit {label} anmelden', { label: tenant.provider.label })}{' '}<ArrowRight size={16} />
            </a>
          ) : tenant.address ? (
            <>
              <Alert kind="warning">{tr('Für {name} sind keine {label}-Zugangsdaten hinterlegt. Ein Administrator muss sie neu eintragen.', { name: tenant.name, label: tenant.provider.label })}</Alert>
              <Link to={setupLink(tenant.address)} className="btn primary large block">
                {tr('Zugangsdaten eintragen')}{' '}<ArrowRight size={16} />
              </Link>
            </>
          ) : (
            <Alert kind="warning">
              {tr('Auf dem Server sind noch keine {label}-Zugangsdaten hinterlegt. Bitte den Betreiber von kahal.tools kontaktieren.', { label: tenant.provider.label })}
            </Alert>
          )}
          <Link to="/login" className="btn large block">
            {tr('Bei einer anderen Gemeinde anmelden')}
          </Link>
          {loggedOut && tenant.ready && tenant.address && (
            <small>
              {rich('In {label} bist du im Browser weiterhin angemeldet. Für ein anderes Konto von {name} melde dich zuerst {link} ab.', { label: tenant.provider.label, name: tenant.name, link: <a href={`https://${tenant.address}`} target="_blank" rel="noopener noreferrer">
                {tr('dort')}
              </a> })}
            </small>
          )}
          {tenant.ready && tenant.address && params.get('error') && (
            <small>
              {rich('Wurde der OAuth-Client in {label} geändert oder gelöscht? {link} (nur für Administratoren)', { label: tenant.provider.label, link: <Link to={setupLink(tenant.address)}>{tr('Zugangsdaten neu eintragen')}</Link> })}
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
        <h1>{tr('Mit ChurchTools anmelden')}</h1>
        <p className="lead">{tr('Gib die Adresse ein, unter der du euer ChurchTools im Browser öffnest.')}</p>
        <Alert>{error ?? params.get('error')}</Alert>
        <form className="stack" onSubmit={submitAddress}>
          <Field label={tr('Adresse eures ChurchTools')}>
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
            {tr('Weiter')}
          </Button>
        </form>
        <small>
          <Link to="/login">{tr('Andere Anmeldung wählen')}</Link>
        </small>
      </AuthShell>
    );

  return (
    <AuthShell wide>
      <h1>{found.slug ? tr('Zugangsdaten ersetzen') : tr('ChurchTools verbinden')}</h1>
      <p className="lead">
        {found.slug ? (
          <>
            {rich('Trage den neuen OAuth-Client von {b} ein und melde dich danach als Administrator an. Alle anderen Personen müssen sich danach ebenfalls neu anmelden.', { b: <b>{found.name}</b> })}
          </>
        ) : (
          <>
            <b>{found.name}</b>{' '}{tr('({address}) ist noch nicht bei kahal.tools. Für die Einrichtung brauchst du in ChurchTools Zugriff auf die Systemeinstellungen.', { address: found.address })}
          </>
        )}
      </p>
      <Alert>{error ?? params.get('error')}</Alert>
      <ol style={{ margin: 0, paddingLeft: 20, display: 'grid', gap: 6 }}>
        <li>
          {rich('In ChurchTools {b} öffnen und einen {b2} hinzufügen, z.B. mit dem Namen „kahal.tools“.', { b: <b>{tr('Systemeinstellungen → Login')}</b>, b2: <b>{tr('OAuth-Client')}</b> })}
        </li>
        <li>{tr('Diese Redirect-URI eintragen:')}</li>
      </ol>
      <CopyField value={found.redirectUri} />
      <form className="stack" onSubmit={submitSetup}>
        <Field label={tr('Client-Identifikator')}>
          <input type="text" autoComplete="off" spellCheck={false} value={clientId} onChange={(e) => setClientId(e.target.value)} />
        </Field>
        <Field label={tr('Client-Secret')} hint={tr('ChurchTools zeigt das Secret nur einmal, direkt nach dem Anlegen. Es wird verschlüsselt gespeichert.')}>
          <input type="password" autoComplete="off" value={clientSecret} onChange={(e) => setClientSecret(e.target.value)} />
        </Field>
        <small>
          {tr('Alle Personen, die kahal.tools benutzen, brauchen in ChurchTools das Recht „Über ChurchTools-Konto in Drittsystem einloggen“.{text}', { text: !found.slug && ` ${tr('Mit der ersten Anmeldung wirst du Administrator der Gemeinde in kahal.tools.')}` })}
        </small>
        <div className="row">
          <Button type="submit" variant="primary" busy={busy} disabled={!clientId.trim() || !clientSecret.trim()}>
            {tr('Speichern und bei ChurchTools anmelden')}
          </Button>
          <Button type="button" variant="ghost" onClick={back}>
            {tr('Andere Adresse')}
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
      <h1>{tr('Anmelden')}</h1>
      <p className="lead">{tr('Melde dich mit dem Konto an, das du in eurem Planungstool benutzt. Deine Gemeinde wird dabei automatisch erkannt.')}</p>
      <Alert>{params.get('error')}</Alert>
      {loading ? (
        <Spinner />
      ) : available.length ? (
        <div className="stack">
          {available.map((p, i) => (
            <a key={p.key} className={`btn large block ${i === 0 ? 'primary' : ''}`} href={p.appPerTenant ? `/login?${p.key}=` : `/auth/${p.key}/login`}>
              {tr('Mit {label} anmelden', { label: p.label })}{' '}<ArrowRight size={16} />
            </a>
          ))}
          <small>
            {tr('Ist deine Gemeinde noch nicht bei kahal.tools, wird sie bei der ersten Anmeldung eingerichtet und du wirst Administrator. Weitere Personen lädt ein Administrator ein oder schaltet sie nach der Anmeldung frei.')}
          </small>
        </div>
      ) : (
        <Alert kind="warning">{tr('Auf dem Server ist noch kein Planungstool eingerichtet. Bitte den Betreiber von kahal.tools kontaktieren.')}</Alert>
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
          <h1>{tr('{name} wird gelöscht', { name })}</h1>
          <p className="lead">{tr('Alle Daten werden gerade endgültig gelöscht.')}</p>
        </>
      ) : blocked.suspended ? (
        <>
          <h1>{tr('{name} ist gesperrt', { name })}</h1>
          <p className="lead">
            {rich('Der Betreiber von kahal.tools hat die Gemeinde gesperrt. Bitte wende dich an ihn, die Kontaktangaben stehen im {link}.', { link: <a href={`/impressum?lang=${getLanguage()}`}>{tr('Impressum')}</a> })}
          </p>
          {blocked.reason && <p>{tr('Grund: {reason}', { reason: blocked.reason })}</p>}
        </>
      ) : (
        <>
          <h1>{tr('{name} wurde gelöscht', { name })}</h1>
          <p className="lead">
            {rich('{deletedBy} hat die Gemeinde am {deletedAt} gelöscht. Bis am {b} kann sie ein Administrator wiederherstellen. Danach werden alle Daten endgültig gelöscht.', { deletedBy: blocked.deletedBy, deletedAt: fmtDate(blocked.deletedAt, false), b: <b>{fmtDate(blocked.purgeAt)}</b> })}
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
            {tr('Gemeinde wiederherstellen')}
          </Button>
        )}
        <Button variant="ghost" onClick={() => logoutFrom(me.tenant.slug)}>
          {tr('Abmelden')}
        </Button>
      </div>
    </AuthShell>
  );
}

export function PendingPage({ me }: { me: Me }) {
  const logout = () => logoutFrom(me.tenant.slug);
  return (
    <AuthShell>
      <h1>{tr('Hallo {text}', { text: me.user.name.split(' ')[0] })}</h1>
      {me.user.status === 'disabled' ? (
        <p className="lead">{tr('Dein Zugang zu {name} ist deaktiviert. Bitte wende dich an einen Administrator.', { name: me.tenant.name })}</p>
      ) : (
        <p className="lead">
          {rich('Deine Anfrage für {b} ist eingegangen. Sobald ein Administrator dich freischaltet, kannst du loslegen.', { b: <b>{me.tenant.name}</b> })}
        </p>
      )}
      <div className="row">
        <Button variant="primary" onClick={() => window.location.reload()}>
          {tr('Erneut prüfen')}
        </Button>
        <Button variant="ghost" onClick={logout}>
          {tr('Abmelden')}
        </Button>
      </div>
    </AuthShell>
  );
}

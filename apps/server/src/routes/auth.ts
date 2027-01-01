import { currentLanguage, msg, tr } from '../lib/i18n.js';
import { enterDemo } from '../services/demo.js';
import { chosenLanguage } from '../services/language.js';
import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { codeChallenge, decryptJson, encryptJson, randomToken } from '../lib/crypto.js';
import { HttpError, publicMessage } from '../lib/http.js';
import { rateLimit } from '../lib/rateLimit.js';
import { clearSession, consumeOAuthState, createOAuthState, setSession } from '../lib/session.js';
import { slugify } from '../lib/template.js';
import { getPlanningProvider, listPlanningProviders, type PlanningIdentity, type PlanningTokens } from '../providers/planning/index.js';
import { baseUrlOf, CHURCHTOOLS, probeChurchTools } from '../providers/planning/churchtools.js';
import { normalizeHost } from '../providers/planning/churchtoolsMap.js';
import { MOCK_PEOPLE } from '../providers/planning/mock.js';
import { planningAppFor, redirectUriFor, saveTenantApp, type OAuthAppCreds } from '../services/oauthApps.js';
import { isDemo, isLive } from '../services/tenantState.js';

export const authRouter = Router();

/**
 * Planning Center: Login mit der gemeinsamen OAuth-App aus der .env (PCO_CLIENT_ID / PCO_CLIENT_SECRET):
 * 1. /auth/pco/login                -> Gemeinde wird am Planning-Center-Konto erkannt; neue Gemeinden werden angelegt
 * 2. /auth/pco/login?tenant=<slug>  -> Login-Link einer Gemeinde (prüft zusätzlich, dass das Konto dazugehört)
 *
 * ChurchTools: Jede Gemeinde hat ihre eigene Adresse und ihren eigenen OAuth-Client:
 * 1. POST /auth/churchtools/lookup  -> Gibt es die Gemeinde zu dieser Adresse schon?
 * 2. ja:   /auth/churchtools/login?tenant=<slug>
 *    nein: POST /auth/churchtools/setup (Adresse, Client-ID, Secret) -> Anmeldung bei ChurchTools. Die Gemeinde
 *          entsteht und die Zugangsdaten werden erst gespeichert, wenn diese Anmeldung gelungen ist.
 */

authRouter.get('/auth/providers', (_req, res) => {
  res.json(listPlanningProviders());
});

/** Öffentliche Infos für die Login-Seite einer Gemeinde */
authRouter.get('/auth/tenant/:slug', async (req, res) => {
  const tenant = await prisma.tenant.findUnique({ where: { slug: String(req.params.slug) } });
  if (!tenant) throw new HttpError(404, tr('Gemeinde nicht gefunden'));
  const provider = getPlanningProvider(tenant.planningProvider);
  res.json({
    name: tenant.name,
    slug: tenant.slug,
    avatarUrl: tenant.avatarUrl,
    provider: { key: provider.key, label: provider.label },
    ready: !provider.requiresApp || Boolean(await planningAppFor(provider, tenant)),
    /** Adresse des Planungstools, falls jede Gemeinde ihre eigene hat */
    address: provider.appPerTenant ? tenant.externalOrgId : undefined,
  });
});

const loginPage = (slug?: string) => (slug ? `/login/${encodeURIComponent(slug)}` : '/login');

// Beide Aufrufe verbinden sich mit einer frei wählbaren Adresse: enger begrenzen als die übrige Anmeldung
const churchToolsLimit = rateLimit({ max: 20, windowMs: 5 * 60_000, message: msg('Zu viele Versuche. Bitte in ein paar Minuten erneut versuchen.') });

const findChurchToolsTenant = (host: string) =>
  prisma.tenant.findUnique({ where: { planningProvider_externalOrgId: { planningProvider: CHURCHTOOLS, externalOrgId: host } } });

/** Adresse eines ChurchTools nachschlagen: bestehende Gemeinde oder Angaben für die Einrichtung */
authRouter.post('/auth/churchtools/lookup', churchToolsLimit, async (req, res) => {
  const { address } = z.object({ address: z.string().max(500) }).parse(req.body);
  const provider = getPlanningProvider(CHURCHTOOLS);
  let host = normalizeHost(address);
  let name: string | undefined;
  let tenant = host ? await findChurchToolsTenant(host) : null;
  if (!tenant) {
    const instance = await probeChurchTools(address);
    host = instance.host;
    name = instance.name;
    tenant = await findChurchToolsTenant(host);
  }
  res.json({
    address: host,
    name: tenant?.name ?? name ?? host,
    /** Kürzel der Gemeinde, falls sie eingerichtet ist und Zugangsdaten hat */
    slug: tenant && (await planningAppFor(provider, tenant)) ? tenant.slug : null,
    redirectUri: redirectUriFor(CHURCHTOOLS),
  });
});

interface SetupState {
  host: string;
  clientId: string;
  clientSecret: string;
}

/** ChurchTools einer Gemeinde einrichten: prüft die Adresse und startet die Anmeldung mit den neuen Zugangsdaten */
authRouter.post('/auth/churchtools/setup', churchToolsLimit, async (req, res) => {
  const body = z
    .object({ address: z.string().max(500), clientId: z.string().trim().min(1).max(500), clientSecret: z.string().trim().min(1).max(500) })
    .parse(req.body);
  const provider = getPlanningProvider(CHURCHTOOLS);
  const { host } = await probeChurchTools(body.address);
  const setup: SetupState = { host, clientId: body.clientId, clientSecret: body.clientSecret };
  const verifier = randomToken(48);
  // Das Cookie ist nur signiert: Secret und PKCE-Schlüssel darin verschlüsseln
  const state = await createOAuthState(res, { purpose: 'login', provider: provider.key, pkce: encryptJson(verifier), setup: encryptJson(setup) });
  res.json({ url: provider.getAuthorizeUrl(state, redirectUriFor(provider.key), { ...setup, baseUrl: baseUrlOf(host) }, codeChallenge(verifier)) });
});

/** Zugangsdaten einer bestehenden Gemeinde darf nur ein Administrator ersetzen (oder jemand, wenn es keinen mehr gibt) */
async function assertMaySetUp(host: string, externalPersonId: string) {
  const tenant = await findChurchToolsTenant(host);
  if (!tenant) return;
  const users = await prisma.user.findMany({ where: { tenantId: tenant.id }, select: { externalPersonId: true, isAdmin: true, status: true } });
  const admins = users.filter((u) => u.isAdmin && u.status === 'active');
  const known = users.some((u) => u.externalPersonId === externalPersonId);
  if (admins.some((u) => u.externalPersonId === externalPersonId) || (!admins.length && !known)) return;
  throw new HttpError(403, tr('„{name}“ ist bereits eingerichtet. Die ChurchTools-Zugangsdaten kann nur ein Administrator der Gemeinde ersetzen.', { name: tenant.name }));
}

authRouter.get('/auth/:provider/login', async (req, res) => {
  const provider = getPlanningProvider(String(req.params.provider));
  const slug = req.query.tenant ? String(req.query.tenant) : undefined;
  const tenant = slug ? await prisma.tenant.findUnique({ where: { slug } }) : null;
  if (slug && !tenant) {
    res.redirect(`/login?error=${encodeURIComponent(tr('Gemeinde nicht gefunden'))}`);
    return;
  }
  if (tenant && tenant.planningProvider !== provider.key) {
    res.redirect(loginPage(slug));
    return;
  }
  // ChurchTools ohne Gemeinde: zuerst die Adresse angeben
  if (provider.appPerTenant && !tenant) {
    res.redirect(`/login?${provider.key}=`);
    return;
  }
  const app = await planningAppFor(provider, tenant);
  if (provider.appPerTenant && !app) {
    res.redirect(`/login?${provider.key}=${encodeURIComponent(tenant!.externalOrgId)}`);
    return;
  }
  if (provider.requiresApp && !app) {
    res.redirect(`${loginPage(slug)}?error=${encodeURIComponent(tr('Für {label} sind auf dem Server noch keine Zugangsdaten hinterlegt. Bitte den Betreiber von kahal.tools kontaktieren.', { label: provider.label }))}`);
    return;
  }
  const verifier = randomToken(48);
  const state = await createOAuthState(res, { purpose: 'login', provider: provider.key, pkce: encryptJson(verifier), ...(slug ? { tenant: slug } : {}) });
  res.redirect(provider.getAuthorizeUrl(state, redirectUriFor(provider.key), app, codeChallenge(verifier)));
});

// Auswahlseite für den Demo-Login (nur lokal)
authRouter.get('/auth/mock/choose', (req, res) => {
  if (!config.enableMockPlanning) {
    res.status(404).end();
    return;
  }
  const state = encodeURIComponent(String(req.query.state ?? ''));
  const links = MOCK_PEOPLE.map(
    (p) => `<li><a href="/auth/mock/callback?code=${p.externalId}&state=${state}">${p.name}</a> <small>${p.email}</small></li>`,
  ).join('');
  res.type('html').send(`<!doctype html><meta charset="utf-8"><title>${tr('Demo-Login')}</title>
<body style="font-family:system-ui;max-width:420px;margin:60px auto;line-height:1.6">
<h2>${tr('Demo-Login')}</h2><p>${tr('Als welche Person der Demo-Gemeinde möchtest du dich anmelden?')}</p><ul>${links}</ul>
<p><small>${tr('Die erste Person, die sich anmeldet, wird Administrator.')}</small></p></body>`);
});

authRouter.get('/auth/:provider/callback', async (req, res) => {
  let back = '/login';
  const fail = (msg: string) => res.redirect(`${back}${back.includes('?') ? '&' : '?'}error=${encodeURIComponent(msg)}`);
  try {
    const state = await consumeOAuthState(req, res, req.query.state);
    const setup = decryptJson<SetupState>(state.setup);
    if (state.tenant) back = loginPage(state.tenant);
    else if (setup) back = `/login?${CHURCHTOOLS}=${encodeURIComponent(setup.host)}&setup=1`;
    if (req.query.error) return fail(String(req.query.error_description ?? req.query.error));
    const provider = getPlanningProvider(String(req.params.provider));
    if (state.purpose !== 'login' || state.provider !== provider.key) return fail(tr('Ungültiger Login-Status'));

    const tenant = state.tenant ? await prisma.tenant.findUnique({ where: { slug: state.tenant } }) : null;
    const app: OAuthAppCreds | null = setup ? { clientId: setup.clientId, clientSecret: setup.clientSecret, baseUrl: baseUrlOf(setup.host) } : await planningAppFor(provider, tenant);
    if (provider.requiresApp && !app) return fail(tr('Zugangsdaten fehlen'));

    const tokens = await provider.exchangeCode(String(req.query.code ?? ''), redirectUriFor(provider.key), app, decryptJson<string>(state.pkce) ?? undefined);
    const identity = await provider.createClient(tokens).getIdentity();

    if (tenant && tenant.externalOrgId !== identity.org.externalId) {
      return fail(identity.org.name ? tr('Dieses {label}-Konto gehört zu „{name}“, nicht zu „{name2}“.', { label: provider.label, name: identity.org.name, name2: tenant.name }) : tr('Dieses {label}-Konto gehört nicht zu „{name}“.', { label: provider.label, name: tenant.name }));
    }
    if (setup) await assertMaySetUp(setup.host, identity.person.externalId);
    const user = await loginUser(provider.key, identity, tokens);
    if (setup && app) await saveTenantApp(user.tenantId, provider.key, app);
    // Wer vor dem Anmelden ausdrücklich eine Sprache gewählt hat, behält sie. Sonst gilt danach die Sprache der Gemeinde.
    const chosen = chosenLanguage(req);
    if (chosen && !user.language) await prisma.user.update({ where: { id: user.id }, data: { language: chosen } });
    await setSession(res, { uid: user.id, tid: user.tenantId });
    res.redirect(user.status === 'active' ? '/' : '/pending');
  } catch (err) {
    console.error('Login fehlgeschlagen', err);
    fail(err instanceof Error ? publicMessage(err) : tr('Login fehlgeschlagen'));
  }
});

/** Öffentliche Demo ansehen, ohne Konto. Eine bestehende Anmeldung wird nicht stillschweigend ersetzt. */
authRouter.post('/auth/demo', async (req, res) => {
  if (req.user && !isDemo(req.user.tenant)) throw new HttpError(409, tr('Du bist bei „{name}“ angemeldet. Melde dich zuerst ab, um die Demo anzusehen.', { name: req.user.tenant.name }), 'signed-in');
  await enterDemo(res, currentLanguage());
  res.json({ ok: true });
});

authRouter.post('/auth/logout', (_req, res) => {
  clearSession(res);
  res.json({ ok: true });
});

const countryCode = (v: string | undefined) => (/^[A-Za-z]{2}$/.test(v ?? '') ? v!.toUpperCase() : null);

async function uniqueSlug(name: string) {
  const base = slugify(name, 40) || 'gemeinde';
  for (let i = 0; ; i++) {
    const slug = i === 0 ? base : `${base}-${i + 1}`;
    if (!(await prisma.tenant.findUnique({ where: { slug } }))) return slug;
  }
}

/**
 * Ordnet den Benutzer anhand der Organisation im Planungstool einer Gemeinde zu.
 * - Gemeinde existiert noch nicht -> wird angelegt, Benutzer wird Admin
 * - Benutzer wurde eingeladen -> wird aktiviert
 * - Unbekannter Benutzer -> Zugangsanfrage (status "pending"), Admin muss freischalten
 */
export async function loginUser(providerKey: string, identity: PlanningIdentity, tokens: PlanningTokens) {
  const planningAuth = encryptJson(tokens);
  const profile = {
    name: identity.person.name,
    email: identity.person.email ?? null,
    avatarUrl: identity.person.avatarUrl ?? null,
    planningAuth,
    lastLoginAt: new Date(),
  };

  const tenant = await prisma.tenant.findUnique({
    where: { planningProvider_externalOrgId: { planningProvider: providerKey, externalOrgId: identity.org.externalId } },
  });

  if (!tenant) {
    const created = await prisma.tenant.create({
      data: {
        slug: await uniqueSlug(identity.org.name ?? 'gemeinde'),
        name: identity.org.name ?? tr('Gemeinde'),
        planningProvider: providerKey,
        externalOrgId: identity.org.externalId,
        timeZone: identity.org.timeZone ?? 'Europe/Zurich',
        country: countryCode(identity.org.country),
        avatarUrl: identity.org.avatarUrl ?? null,
        users: { create: { externalPersonId: identity.person.externalId, isAdmin: true, status: 'active', ...profile } },
      },
      include: { users: true },
    });
    return created.users[0];
  }

  // Gelöscht oder gesperrt: Bekannte Personen dürfen sich anmelden (ein Administrator kann wiederherstellen), neue nicht
  if (tenant.purgeStartedAt) throw new HttpError(403, tr('„{name}“ wird gerade endgültig gelöscht. Bitte in ein paar Minuten erneut versuchen.', { name: tenant.name }));
  const live = isLive(tenant);

  await prisma.tenant.update({
    where: { id: tenant.id },
    data: { name: identity.org.name ?? tenant.name, timeZone: identity.org.timeZone ?? tenant.timeZone, country: countryCode(identity.org.country) ?? tenant.country, avatarUrl: identity.org.avatarUrl ?? tenant.avatarUrl },
  });

  const existing = await prisma.user.findUnique({
    where: { tenantId_externalPersonId: { tenantId: tenant.id, externalPersonId: identity.person.externalId } },
  });
  if (existing) {
    return prisma.user.update({
      where: { id: existing.id },
      data: { ...profile, status: live && existing.status === 'invited' ? 'active' : existing.status },
    });
  }
  if (!live) throw new HttpError(403, tr('„{name}“ ist bei kahal.tools {text}.', { name: tenant.name, text: tenant.deletedAt ? tr('gelöscht. Ein Administrator kann die Gemeinde noch wiederherstellen') : tr('gesperrt') }));
  // Gemeinde ohne aktiven Admin (z.B. alle gelöscht) -> neuer Benutzer wird Admin
  const hasAdmin = await prisma.user.count({ where: { tenantId: tenant.id, isAdmin: true, status: 'active' } });
  return prisma.user.create({
    data: {
      tenantId: tenant.id,
      externalPersonId: identity.person.externalId,
      isAdmin: hasAdmin === 0,
      status: hasAdmin === 0 ? 'active' : 'pending',
      ...profile,
    },
  });
}

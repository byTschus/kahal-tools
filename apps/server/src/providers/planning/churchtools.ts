import { msg, tr } from '../../lib/i18n.js';
import { HttpError } from '../../lib/http.js';
import { safeRequest } from '../../lib/safeFetch.js';
import {
  isSupportedVersion,
  MIN_VERSION,
  normalizeHost,
  toContact,
  toDetail,
  toPerson,
  toSummary,
  type CtAgenda,
  type CtEvent,
  type CtPerson,
  type CtService,
  type CtServiceGroup,
} from './churchtoolsMap.js';
import type { OAuthAppCreds, PlanningClient, PlanningIdentity, PlanningProvider, PlanningTokens } from './types.js';

/**
 * ChurchTools (REST-API, Beschreibung unter https://<gemeinde>.church.tools/api).
 *
 * - Jede Gemeinde hat ihre eigene Adresse und ihren eigenen OAuth-Client (Systemeinstellungen -> Login).
 *   Der Rechnername ist zugleich die ID der Organisation (Tenant.externalOrgId).
 * - Die Adresse gibt ein Benutzer ein: Alle Aufrufe laufen über safeRequest (Schutz vor SSRF, keine Weiterleitungen).
 * - OAuth 2 mit Scope "api": Access-Token 1 h gültig; das Refresh-Token wechselt bei jeder Erneuerung,
 *   das alte Access-Token ist danach sofort ungültig (siehe services/planning.ts).
 */
export const CHURCHTOOLS = 'churchtools';

/** Austauschbar für Tests */
export const transport = { request: safeRequest };

const MAX_BYTES = 25 * 1024 * 1024;
const DAY = 86400_000;
/** Grössere Zeiträume werden aufgeteilt (die Event-Liste hat keine Seiten) */
const CHUNK_DAYS = 366;

export const baseUrlOf = (host: string) => `https://${host}`;

function parseJson(data: Buffer): any {
  try {
    return JSON.parse(data.toString('utf8'));
  } catch {
    return undefined;
  }
}

export interface ChurchToolsInstance {
  host: string;
  name?: string;
  timeZone?: string;
  avatarUrl?: string;
}

/** Öffentliche Angaben einer ChurchTools-Instanz (ohne Anmeldung). Prüft Adresse und Version. */
export async function probeChurchTools(input: string): Promise<ChurchToolsInstance> {
  const host = normalizeHost(input);
  if (!host) throw new HttpError(400, tr('Bitte die Adresse eures ChurchTools angeben, z.B. gemeinde.church.tools'));
  const instance = await readInstance(host);
  // Zweite Adresse derselben Instanz (z.B. eigene Domain): die Hauptadresse verwenden, sonst entstünden zwei Gemeinden.
  // Das ist keine Vertrauensfrage: Anmeldung und Abrufe laufen danach über die Hauptadresse selbst.
  const main = instance.siteUrl ? normalizeHost(instance.siteUrl) : null;
  if (main && main !== instance.host) {
    const other = await readInstance(main).catch(() => null);
    if (other) return other;
  }
  return instance;
}

async function readInstance(startHost: string): Promise<ChurchToolsInstance & { siteUrl?: string }> {
  let host = startHost;
  const load = (path: string) => transport.request(`${baseUrlOf(host)}${path}`, { what: 'ChurchTools', maxBytes: 1024 * 1024, headers: { Accept: 'application/json' } });
  for (let hop = 0; hop < 3; hop++) {
    const res = await load('/api/info');
    if (res.status >= 300 && res.status < 400 && res.headers.location) {
      const next = URL.canParse(res.headers.location, baseUrlOf(host)) ? normalizeHost(new URL(res.headers.location, baseUrlOf(host)).toString()) : null;
      if (!next || next === host) break;
      host = next;
      continue;
    }
    const info = res.status === 200 ? parseJson(res.data) : undefined;
    if (typeof info?.version !== 'string' || info.build === undefined) break;
    if (!isSupportedVersion(info.version)) {
      throw new HttpError(400, tr('Dieses ChurchTools hat Version {value}. Nötig ist mindestens Version {MIN_VERSION}.', { value: info.version.slice(0, 20), MIN_VERSION }));
    }
    const configRes = await load('/api/config');
    const cfg = (configRes.status === 200 && parseJson(configRes.data)) || {};
    const name = [info.siteName, cfg.site_name].find((v) => typeof v === 'string' && v.trim());
    return {
      host,
      name: name ? String(name).trim().slice(0, 190) : undefined,
      timeZone: validTimeZone(cfg.timezone),
      avatarUrl: typeof cfg.site_logo === 'string' && /^https:\/\//i.test(cfg.site_logo) ? cfg.site_logo : undefined,
      siteUrl: typeof cfg.site_url === 'string' ? cfg.site_url : undefined,
    };
  }
  throw new HttpError(400, tr('Unter {startHost} wurde kein ChurchTools gefunden. Bitte die Adresse prüfen.', { startHost }));
}

function validTimeZone(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value) return undefined;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return value;
  } catch {
    return undefined;
  }
}

function requireApp(app: OAuthAppCreds | null) {
  if (!app?.baseUrl) throw new HttpError(400, tr('Für ChurchTools sind keine Zugangsdaten hinterlegt'), 'no-app');
  return { ...app, baseUrl: app.baseUrl };
}

/** Code oder Refresh-Token gegen neue Tokens tauschen */
async function requestTokens(app: ReturnType<typeof requireApp>, params: Record<string, string>): Promise<PlanningTokens> {
  const res = await transport.request(`${app.baseUrl}/oauth/access_token`, {
    what: 'ChurchTools',
    method: 'POST',
    maxBytes: 1024 * 1024,
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({ ...params, client_id: app.clientId, client_secret: app.clientSecret }).toString(),
  });
  const body = parseJson(res.data);
  if (res.status !== 200 || typeof body?.access_token !== 'string') {
    if (body?.error === 'invalid_client' || res.status === 404) {
      throw new HttpError(401, tr('ChurchTools lehnt die hinterlegten Zugangsdaten ab. Bitte Client-Identifikator und Secret prüfen.'), 'reauth');
    }
    if (params.grant_type === 'refresh_token' && res.status >= 400 && res.status < 500 && res.status !== 429) {
      throw new HttpError(401, tr('ChurchTools: Sitzung abgelaufen, bitte neu anmelden'), 'reauth');
    }
    const detail = body?.error_description ?? body?.translatedMessage ?? body?.message ?? tr('Fehler {status}', { status: res.status });
    throw new HttpError(502, tr('ChurchTools: {value}', { value: String(detail).slice(0, 300) }), 'upstream');
  }
  return {
    accessToken: body.access_token,
    refreshToken: typeof body.refresh_token === 'string' ? body.refresh_token : undefined,
    expiresAt: Date.now() + ((Number(body.expires_in) || 3600) - 60) * 1000,
    clientId: app.clientId,
    baseUrl: app.baseUrl,
  };
}

export const churchtoolsProvider: PlanningProvider = {
  key: CHURCHTOOLS,
  label: 'ChurchTools',
  sourceLabel: msg('Kalender'),
  requiresApp: true,
  appPerTenant: true,

  getAuthorizeUrl(state, redirectUri, maybeApp, codeChallenge) {
    const app = requireApp(maybeApp);
    const params = new URLSearchParams({
      client_id: app.clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'api',
      state,
      ...(codeChallenge ? { code_challenge: codeChallenge, code_challenge_method: 'S256' } : {}),
    });
    return `${app.baseUrl}/oauth/authorize?${params}`;
  },

  async exchangeCode(code, redirectUri, maybeApp, codeVerifier) {
    return requestTokens(requireApp(maybeApp), {
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      ...(codeVerifier ? { code_verifier: codeVerifier } : {}),
    });
  },

  async refresh(tokens, app) {
    if (!app) throw new HttpError(401, tr('ChurchTools: Zugangsdaten wurden geändert, bitte neu anmelden'), 'reauth');
    if (!tokens.refreshToken) throw new HttpError(401, tr('ChurchTools: Sitzung abgelaufen, bitte neu anmelden'), 'reauth');
    return requestTokens(requireApp({ ...app, baseUrl: tokens.baseUrl ?? app.baseUrl }), { grant_type: 'refresh_token', refresh_token: tokens.refreshToken });
  },

  createClient(tokens, latestTokens) {
    return new ChurchToolsClient(tokens, latestTokens);
  },
};

class ChurchToolsClient implements PlanningClient {
  private baseUrl: string;
  private accessToken: string;
  private masterData?: Promise<{ services: CtService[]; groups: CtServiceGroup[] }>;

  constructor(
    tokens: PlanningTokens,
    private latestTokens?: () => Promise<PlanningTokens | null>,
  ) {
    if (!tokens.baseUrl) throw new HttpError(401, tr('ChurchTools: Bitte neu anmelden'), 'reauth');
    this.baseUrl = tokens.baseUrl;
    this.accessToken = tokens.accessToken;
  }

  private async get<T>(path: string, retries = 2): Promise<T> {
    const token = this.accessToken;
    const res = await transport.request(`${this.baseUrl}/api${path}`, {
      what: 'ChurchTools',
      maxBytes: MAX_BYTES,
      timeoutMs: 30_000,
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    });
    if (res.status === 429 && retries > 0) {
      const wait = Number(res.headers['retry-after']) || 5;
      await new Promise((r) => setTimeout(r, Math.min(wait, 20) * 1000));
      return this.get(path, retries - 1);
    }
    if (res.status === 401 && retries > 0) {
      // Hat ein anderer Aufruf das Token inzwischen erneuert, ist das bisherige ungültig: mit dem neuen wiederholen
      const latest = this.accessToken !== token ? this.accessToken : (await this.latestTokens?.())?.accessToken;
      if (latest && latest !== token) {
        this.accessToken = latest;
        return this.get(path, retries - 1);
      }
    }
    if (res.status === 401) throw new HttpError(401, tr('ChurchTools: Anmeldung abgelaufen, bitte neu anmelden'), 'reauth');
    const body = res.truncated ? undefined : parseJson(res.data);
    if (res.status !== 200 || body === undefined) {
      const detail = res.truncated ? tr('Die Antwort ist zu gross') : (body?.translatedMessage ?? body?.message ?? tr('Fehler {status}', { status: res.status }));
      const err = new HttpError(res.status === 404 ? 404 : 502, tr('ChurchTools: {value}', { value: String(detail).slice(0, 300) }), 'upstream');
      throw Object.assign(err, { upstreamStatus: res.status });
    }
    return body.data as T;
  }

  /** Wie get, aber null, wenn es den Eintrag nicht gibt oder die Person ihn nicht sehen darf */
  private async optional<T>(path: string): Promise<T | null> {
    try {
      return await this.get<T>(path);
    } catch (err) {
      const status = (err as { upstreamStatus?: number }).upstreamStatus;
      if (status === 403 || status === 404) return null;
      throw err;
    }
  }

  /** Dienste und Dienstgruppen (ändern selten, pro Client nur einmal laden) */
  private getMasterData() {
    this.masterData ??= Promise.all([this.optional<CtService[]>('/services'), this.optional<CtServiceGroup[]>('/servicegroups')]).then(([services, groups]) => ({
      services: services ?? [],
      groups: groups ?? [],
    }));
    // Nach einem Fehler beim nächsten Event erneut versuchen
    this.masterData.catch(() => (this.masterData = undefined));
    return this.masterData;
  }

  async getIdentity(): Promise<PlanningIdentity> {
    const host = new URL(this.baseUrl).hostname;
    const [me, instance] = await Promise.all([this.get<CtPerson>('/whoami?only_allow_authenticated=true'), readInstance(host)]);
    // Ohne gültige Anmeldung liefert whoami eine anonyme Person mit ID -1
    if (!Number.isInteger(me?.id) || me.id <= 0) throw new HttpError(401, tr('ChurchTools: Die Anmeldung wurde nicht bestätigt'), 'reauth');
    return {
      org: { externalId: host, name: instance.name ?? host, timeZone: instance.timeZone, avatarUrl: instance.avatarUrl },
      person: toPerson(me),
    };
  }

  async listEventSources() {
    const calendars = await this.get<{ id: number; name: string; nameTranslated?: string; type?: string }[]>('/calendars');
    // Persönliche Kalender enthalten keine Gottesdienste
    return calendars.filter((c) => c.type !== 'personal').map((c) => ({ id: String(c.id), name: c.nameTranslated || c.name }));
  }

  async listEvents({ from, to, sourceIds, order = 'asc', limit = 100 }: Parameters<PlanningClient['listEvents']>[0]) {
    const start = from?.getTime() ?? Date.now() - 180 * DAY;
    const end = Math.max(start, to?.getTime() ?? Date.now() + 365 * DAY);
    // Die API rechnet mit ganzen Tagen (Mitternacht): grosszügig laden, danach genau filtern
    const date = (ms: number) => new Date(ms).toISOString().slice(0, 10);
    const last = end + 2 * DAY;
    const byId = new Map<number, CtEvent>();
    for (let a = start - DAY; a < last; a += CHUNK_DAYS * DAY) {
      const list = await this.get<CtEvent[]>(`/events?from=${date(a)}&to=${date(Math.min(a + CHUNK_DAYS * DAY, last))}`);
      for (const ev of list) byId.set(ev.id, ev);
    }
    const time = (ev: CtEvent) => new Date(ev.startDate ?? '').getTime();
    return [...byId.values()]
      .filter((ev) => !ev.isCanceled && time(ev) >= start && time(ev) <= end)
      .filter((ev) => !sourceIds?.length || sourceIds.includes(String(ev.calendar?.domainIdentifier ?? '')))
      .sort((a, b) => (order === 'asc' ? time(a) - time(b) : time(b) - time(a)))
      .slice(0, limit)
      .map(toSummary);
  }

  async getEvent(id: string) {
    if (!/^\d+$/.test(id)) throw new HttpError(400, tr('Ungültige Event-ID'));
    // Ohne Ablaufplan antwortet ChurchTools mit 404
    const [event, agenda, master] = await Promise.all([this.get<CtEvent>(`/events/${id}`), this.optional<CtAgenda>(`/events/${id}/agenda`), this.getMasterData()]);
    return toDetail(event, agenda, master.services, master.groups);
  }

  async searchPeople(query: string) {
    const params = new URLSearchParams({ [query.includes('@') ? 'email' : 'query']: query, is_archived: 'false', page: '1', limit: '25' });
    return (await this.get<CtPerson[]>(`/persons?${params}`)).filter((p) => p.id > 0).map(toPerson);
  }

  async getPersonContact(id: string) {
    if (!/^\d+$/.test(id)) throw new HttpError(400, tr('Ungültige Person'));
    return toContact(await this.get<CtPerson>(`/persons/${id}`));
  }

  /** Die API von ChurchTools liefert keine Adresse der Gemeinde, nur Name, Website und Logo */
  async getOrgContact() {
    const host = new URL(this.baseUrl).hostname;
    const instance = await readInstance(host);
    return { name: instance.name ?? host, website: instance.siteUrl, logoUrl: instance.avatarUrl };
  }
}

import { HttpError } from '../../lib/http.js';

/**
 * Minimaler OpenStack-Client (Keystone v3 + Nova, lesend Neutron) zum Starten und Stoppen des Worker-Servers
 * und zum Prüfen seiner Firewall-Regeln.
 * Authentifizierung per Application Credential, damit kein Passwort gespeichert werden muss.
 * Getestet mit der Infomaniak Public Cloud, funktioniert mit jeder OpenStack-Cloud.
 */

export const DEFAULT_AUTH_URL = 'https://api.pub1.infomaniak.cloud/identity/v3';

export interface OpenStackCreds {
  authUrl: string;
  region?: string | null;
  appCredId: string;
  appCredSecret: string;
}

export interface ServerInfo {
  id: string;
  name: string;
  /** ACTIVE | SHUTOFF | BUILD | REBOOT | SHELVED | SHELVED_OFFLOADED | ERROR | ... */
  status: string;
  /** z.B. powering-on, powering-off – null, wenn nichts läuft */
  taskState: string | null;
}

interface Session {
  token: string;
  computeUrl: string;
  /** Netzwerk-Dienst (Neutron), für die Firewall-Regeln */
  networkUrl: string | null;
  expiresAt: number;
}

const sessions = new Map<string, Session>();

async function request(url: string, init: RequestInit & { token?: string } = {}) {
  const res = await fetch(url, {
    ...init,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(init.token ? { 'X-Auth-Token': init.token } : {}) },
    signal: AbortSignal.timeout(20_000),
  });
  const text = await res.text();
  let body: any;
  try {
    body = text ? JSON.parse(text) : undefined;
  } catch {
    body = text;
  }
  if (!res.ok) {
    // Keystone: {error: {message}}, Nova: {itemNotFound: {message}}, {conflictingRequest: {message}}, ...
    const inner = body && typeof body === 'object' ? (body.error ?? Object.values(body)[0]) : undefined;
    const detail = (inner as any)?.message ?? res.statusText;
    const err = new HttpError(res.status === 401 || res.status === 404 ? 400 : 502, `OpenStack: ${detail}`, 'upstream');
    (err as any).upstreamStatus = res.status;
    throw err;
  }
  return { res, body };
}

function normalizeAuthUrl(url: string) {
  const u = (url || DEFAULT_AUTH_URL).trim().replace(/\/+$/, '');
  return /\/v3$/.test(u) ? u : `${u}/v3`;
}

async function session(creds: OpenStackCreds, fresh = false): Promise<Session> {
  const key = `${creds.authUrl}|${creds.appCredId}|${creds.region ?? ''}`;
  const cached = sessions.get(key);
  if (!fresh && cached && cached.expiresAt > Date.now() + 5 * 60_000) return cached;

  const { res, body } = await request(`${normalizeAuthUrl(creds.authUrl)}/auth/tokens`, {
    method: 'POST',
    body: JSON.stringify({
      auth: { identity: { methods: ['application_credential'], application_credential: { id: creds.appCredId, secret: creds.appCredSecret } } },
    }),
  });
  const token = res.headers.get('x-subject-token');
  if (!token) throw new HttpError(502, 'OpenStack: Kein Token erhalten');

  const publicEndpoints = (type: string): any[] =>
    ((body?.token?.catalog ?? []).find((s: any) => s.type === type)?.endpoints ?? []).filter((e: any) => e.interface === 'public');
  const pick = (list: any[]) => (creds.region ? list.find((e) => e.region_id === creds.region || e.region === creds.region) : list[0]);
  const endpoints = publicEndpoints('compute');
  const endpoint = pick(endpoints);
  if (!endpoint) {
    const regions = [...new Set(endpoints.map((e) => e.region_id ?? e.region))].join(', ');
    throw new HttpError(400, creds.region ? `OpenStack: Region „${creds.region}“ nicht gefunden (verfügbar: ${regions || 'keine'})` : 'OpenStack: Kein Compute-Dienst gefunden');
  }

  const network = pick(publicEndpoints('network'));
  const s: Session = {
    token,
    computeUrl: String(endpoint.url).replace(/\/+$/, ''),
    networkUrl: network ? String(network.url).replace(/\/+$/, '') : null,
    expiresAt: Date.parse(body?.token?.expires_at) || Date.now() + 3600_000 };
  sessions.set(key, s);
  return s;
}

/** Aufruf einer OpenStack-API; bei abgelaufenem Token einmal neu anmelden. */
async function call(creds: OpenStackCreds, base: (s: Session) => string | null, path: string, init: RequestInit = {}) {
  const once = async (s: Session) => {
    const url = base(s);
    if (!url) throw new HttpError(502, 'OpenStack: Kein Netzwerk-Dienst gefunden');
    return (await request(`${url}${path}`, { ...init, token: s.token })).body;
  };
  try {
    return await once(await session(creds));
  } catch (err) {
    if ((err as any)?.upstreamStatus !== 401) throw err;
    return once(await session(creds, true));
  }
}

const compute = (creds: OpenStackCreds, path: string, init: RequestInit = {}) => call(creds, (s) => s.computeUrl, path, init);
const network = (creds: OpenStackCreds, path: string) => call(creds, (s) => s.networkUrl, path);

export interface IngressRule {
  group: string;
  protocol: string | null;
  /** z.B. "22" oder "80-443"; null = alle Ports */
  ports: string | null;
  /** Von wo: Adressbereich, andere Gruppe oder überall */
  source: string;
  /** Von überall im Internet erreichbar */
  open: boolean;
}

/** Eingehende Firewall-Regeln (Security Groups) aller Netzwerkanschlüsse eines Servers. Ausgehende interessieren hier nicht. */
export async function ingressRules(creds: OpenStackCreds, serverId: string): Promise<IngressRule[]> {
  const { ports } = await network(creds, `/v2.0/ports?device_id=${encodeURIComponent(serverId)}`);
  const ids = [...new Set<string>((ports ?? []).flatMap((p: any) => p.security_groups ?? []))];
  if (!ids.length) return [];
  const { security_groups: groups } = await network(creds, `/v2.0/security-groups?${ids.map((id) => `id=${encodeURIComponent(id)}`).join('&')}`);
  return (groups ?? []).flatMap((g: any) =>
    (g.security_group_rules ?? [])
      .filter((r: any) => r.direction === 'ingress')
      .map((r: any): IngressRule => {
        const range = r.remote_ip_prefix as string | null;
        const anywhere = !r.remote_group_id && (!range || range === '0.0.0.0/0' || range === '::/0');
        return {
          group: g.name,
          protocol: r.protocol ?? null,
          ports: r.port_range_min == null ? null : r.port_range_min === r.port_range_max ? String(r.port_range_min) : `${r.port_range_min}-${r.port_range_max}`,
          source: r.remote_group_id ? `Gruppe ${groups.find((x: any) => x.id === r.remote_group_id)?.name ?? r.remote_group_id}` : anywhere ? 'überall' : range!,
          open: anywhere,
        };
      }),
  );
}

const toInfo = (s: any): ServerInfo => ({ id: s.id, name: s.name, status: s.status, taskState: s['OS-EXT-STS:task_state'] ?? null });

export async function listServers(creds: OpenStackCreds): Promise<ServerInfo[]> {
  const body = await compute(creds, '/servers/detail');
  return (body?.servers ?? []).map(toInfo);
}

export async function getServer(creds: OpenStackCreds, id: string): Promise<ServerInfo> {
  const body = await compute(creds, `/servers/${encodeURIComponent(id)}`);
  return toInfo(body.server);
}

/** Startet einen gestoppten (oder abgelegten) Server. Gibt false zurück, wenn nichts zu tun war. */
export async function startServer(creds: OpenStackCreds, id: string) {
  const server = await getServer(creds, id);
  if (server.taskState) return false;
  const action = server.status === 'SHUTOFF' ? { 'os-start': null } : server.status.startsWith('SHELVED') ? { unshelve: null } : null;
  if (!action) return false;
  await compute(creds, `/servers/${encodeURIComponent(id)}/action`, { method: 'POST', body: JSON.stringify(action) });
  return true;
}

/** Fährt den Server sauber herunter (ACPI). Gestoppte Instanzen kosten bei Infomaniak nur noch den Speicher. */
export async function stopServer(creds: OpenStackCreds, id: string) {
  const server = await getServer(creds, id);
  if (server.taskState || server.status !== 'ACTIVE') return false;
  await compute(creds, `/servers/${encodeURIComponent(id)}/action`, { method: 'POST', body: JSON.stringify({ 'os-stop': null }) });
  return true;
}

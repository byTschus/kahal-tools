import semver from 'semver';
import { config } from '../config.js';
import { readInstalled, type DirectPackage, type Installed } from '../lib/installedPackages.js';
import { sendMail } from './mail.js';
import { composeMail } from './mailTemplates.js';
import { readOperatorSetting, writeOperatorSetting } from './operatorSettings.js';

/**
 * Verwendete Libraries prüfen: neuste Version und bekannte Sicherheitslücken, für den Betreiber.
 * Täglich und nach jeder neuen Installation. An npm gehen nur Paketnamen und Versionen, an nodejs.org gar nichts.
 * Aktualisiert wird bewusst nie von hier aus, sondern über Code, Tests und Deploy.
 */

const REGISTRY = 'https://registry.npmjs.org';
const NODE_INDEX = 'https://nodejs.org/dist/index.json';

export type Severity = 'critical' | 'high' | 'moderate' | 'low';

export interface Finding {
  /** Für "schon gemeldet": Adresse der Meldung + Paket */
  key: string;
  name: string;
  versions: string[];
  severity: Severity;
  title: string;
  url: string;
  /** Betroffene Versionen, z.B. "<=0.12.4" */
  affected: string;
  /** Direkt verwendete Libraries, die das Paket mitbringen (leer, wenn es selbst direkt verwendet wird) */
  via: string[];
  /** Nur zum Entwickeln und Bauen, läuft nicht im Betrieb */
  dev: boolean;
}

export interface LibraryState {
  fingerprint: string;
  /** Letzte geglückte Prüfung */
  checkedAt: string | null;
  /** Letzter Versuch; mit error, wenn er gescheitert ist */
  triedAt: string;
  error: string | null;
  packages: (DirectPackage & { latest: string | null })[];
  node: { installed: string; latest: string | null; lts: string | null };
  findings: Finding[];
  /** Lücken, für die schon eine E-Mail verschickt wurde */
  notified: string[];
}

type FetchJson = (url: string, body?: unknown) => Promise<any>;

const fetchJson: FetchJson = async (url, body) => {
  const res = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: { accept: url.startsWith(REGISTRY) && !body ? 'application/vnd.npm.install-v1+json, application/json' : 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`${new URL(url).host} antwortet mit ${res.status}`);
  return res.json();
};

/** Neuste stabile Version. Manche Pakete veröffentlichen Vorabversionen als "latest": dann die höchste stabile suchen. */
async function latestVersion(name: string, get: FetchJson): Promise<string | null> {
  const path = name.replace('/', '%2F');
  const { latest } = await get(`${REGISTRY}/-/package/${path}/dist-tags`);
  if (semver.valid(latest) && !semver.prerelease(latest)) return latest;
  const { versions } = await get(`${REGISTRY}/${path}`);
  return semver.maxSatisfying(Object.keys(versions ?? {}), '*');
}

const SEVERITIES: Severity[] = ['critical', 'high', 'moderate', 'low'];

async function findAdvisories(installed: Installed, get: FetchJson): Promise<Finding[]> {
  const body = Object.fromEntries([...installed.all].map(([name, versions]) => [name, [...versions.keys()]]));
  const result = (await get(`${REGISTRY}/-/npm/v1/security/advisories/bulk`, body)) as Record<string, { url: string; title: string; severity: string; vulnerable_versions: string }[]>;
  if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error('Unerwartete Antwort von npm');
  const direct = new Set(installed.direct.map((d) => `${d.name}@${d.version}`));
  const findings: Finding[] = [];
  for (const [name, list] of Object.entries(result)) {
    const versions = installed.all.get(name);
    if (!versions) continue;
    for (const a of list) {
      const hit = [...versions].filter(([v]) => semver.satisfies(v, a.vulnerable_versions, { includePrerelease: true }));
      if (!hit.length) continue;
      findings.push({
        key: `${a.url}#${name}`,
        name,
        versions: hit.map(([v]) => v),
        severity: SEVERITIES.includes(a.severity as Severity) ? (a.severity as Severity) : 'moderate',
        title: a.title,
        url: a.url,
        affected: a.vulnerable_versions,
        via: hit.some(([v]) => direct.has(`${name}@${v}`)) ? [] : [...new Set(hit.flatMap(([, i]) => i.via))].sort(),
        dev: hit.every(([, i]) => i.dev),
      });
    }
  }
  return findings;
}

/** Node.js selbst: neuste Version derselben Hauptversion, neuste LTS und verpasste Sicherheitsupdates */
function checkNode(installed: string, releases: { version: string; lts: string | false; security: boolean }[]) {
  const stable = releases.filter((r) => semver.valid(r.version) && !semver.prerelease(r.version));
  const newest = (list: typeof stable) => semver.rsort(list.map((r) => r.version))[0] ?? null;
  const missed = stable.filter((r) => r.security && semver.major(r.version) === semver.major(installed) && semver.gt(r.version, installed));
  const fix = newest(missed);
  const finding: Finding | null = fix
    ? {
        key: `node#${fix}`,
        name: 'Node.js',
        versions: [installed],
        severity: 'high',
        title: `Sicherheitsupdate ${fix} ist verfügbar`,
        url: `https://nodejs.org/en/blog/release/${fix}`,
        affected: `<${fix.replace(/^v/, '')}`,
        via: [],
        dev: false,
      }
    : null;
  return { node: { installed, latest: newest(stable.filter((r) => semver.major(r.version) === semver.major(installed))), lts: newest(stable.filter((r) => r.lts)) }, finding };
}

const messageOf = (err: unknown) => (err instanceof Error ? ((err.cause as Error | undefined)?.message ?? err.message) : String(err));

/**
 * Eine Prüfung. Scheitert die Suche nach Sicherheitslücken, bleibt das letzte Ergebnis stehen und der Fehler wird
 * vermerkt: "Keine Lücken" darf nie heissen, dass gar nicht geprüft wurde.
 */
export async function runCheck(opts: {
  installed: Installed;
  previous: LibraryState | null;
  notify: (findings: Finding[]) => Promise<boolean>;
  get?: FetchJson;
  now?: Date;
}): Promise<LibraryState> {
  const { installed, previous, notify } = opts;
  const get = opts.get ?? fetchJson;
  const triedAt = (opts.now ?? new Date()).toISOString();
  const base = { fingerprint: installed.fingerprint, triedAt, notified: previous?.notified ?? [] };

  let findings: Finding[];
  let node: LibraryState['node'];
  try {
    const [advisories, releases] = await Promise.all([findAdvisories(installed, get), get(NODE_INDEX)]);
    const result = checkNode(installed.node, releases);
    node = result.node;
    findings = [...(result.finding ? [result.finding] : []), ...advisories];
  } catch (err) {
    return {
      ...base,
      checkedAt: previous?.checkedAt ?? null,
      error: messageOf(err),
      packages: installed.direct.map((d) => ({ ...d, latest: previous?.packages.find((p) => p.name === d.name)?.latest ?? null })),
      node: { installed: installed.node, latest: previous?.node.latest ?? null, lts: previous?.node.lts ?? null },
      findings: previous?.findings ?? [],
    };
  }
  // Betrieb vor Entwicklung, dann nach Schwere
  findings.sort((a, b) => Number(a.dev) - Number(b.dev) || SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) || a.name.localeCompare(b.name));

  // Neuste Versionen: Scheitert eine einzelne Abfrage, fehlt nur diese Angabe
  const latest = new Map<string, string | null>();
  const names = [...new Set(installed.direct.map((d) => d.name))];
  for (let i = 0; i < names.length; i += 8) {
    await Promise.all(names.slice(i, i + 8).map(async (name) => latest.set(name, await latestVersion(name, get).catch(() => null))));
  }

  const current = findings.map((f) => f.key);
  const known = base.notified.filter((key) => current.includes(key));
  const fresh = findings.filter((f) => !known.includes(f.key));
  const sent = fresh.length ? await notify(fresh) : false;
  return {
    ...base,
    checkedAt: triedAt,
    error: null,
    packages: installed.direct.map((d) => ({ ...d, latest: latest.get(d.name) ?? null })),
    node,
    findings,
    // Nicht verschickt: beim nächsten Mal erneut versuchen
    notified: sent ? current : known,
  };
}

const SEVERITY_LABEL: Record<Severity, string> = { critical: 'kritisch', high: 'hoch', moderate: 'mittel', low: 'tief' };

async function notifyOperators(findings: Finding[]) {
  const details = findings
    .map((f) => `- ${f.name} ${f.versions.join(', ')} (${SEVERITY_LABEL[f.severity]}${f.dev ? ', nur Entwicklung' : ''}${f.via.length ? `, über ${f.via.join(', ')}` : ''}): ${f.title}`)
    .join('\n');
  let sent = false;
  for (const to of config.operatorEmails) {
    try {
      await sendMail({ to, ...(await composeMail('libraryAlert', { anzahl: String(findings.length), details }, `${config.appUrl}/operator/libraries`)) });
      sent = true;
    } catch (err) {
      console.warn('[libraries] E-Mail fehlgeschlagen:', messageOf(err));
    }
  }
  return sent;
}

const KEY = 'libraries';
export const libraryState = async () => ((await readOperatorSetting(KEY)) as LibraryState | undefined) ?? null;

let running: Promise<LibraryState> | null = null;

/** Jetzt prüfen; laufende Prüfungen werden geteilt */
export function checkLibraries(): Promise<LibraryState> {
  running ??= (async () => {
    const state = await runCheck({ installed: await readInstalled(), previous: await libraryState(), notify: notifyOperators });
    await writeOperatorSetting(KEY, state);
    if (state.error) console.warn('[libraries] Prüfung fehlgeschlagen:', state.error);
    return state;
  })().finally(() => (running = null));
  return running;
}

const HOUR = 3600_000;

/** Täglich, nach einer neuen Installation sofort, nach einem Fehler stündlich */
export function isDue(state: LibraryState | null, fingerprint: string, now: number) {
  if (!state || state.fingerprint !== fingerprint) return true;
  return now - new Date(state.triedAt).getTime() >= (state.error ? HOUR : 24 * HOUR);
}

let nextLook = 0;

/** Vom Zeitplan aufgerufen. Ohne Betreiber gibt es niemanden, den das Ergebnis interessiert. */
export async function dueLibraryCheck() {
  if (!config.operatorEmails.length || Date.now() < nextLook) return;
  nextLook = Date.now() + HOUR;
  if (isDue(await libraryState(), (await readInstalled()).fingerprint, Date.now())) await checkLibraries();
}

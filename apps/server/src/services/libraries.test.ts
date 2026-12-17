import '../lib/testEnv.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeInstalled, readInstalled, type LockEntry } from '../lib/installedPackages.js';
import { isDue, runCheck, type Finding, type LibraryState } from './libraries.js';

const packages: Record<string, LockEntry> = {
  'node_modules/@kahal/server': { link: true },
  'node_modules/excel': { version: '4.4.0', dependencies: { zip: '^0.10.0', uuid: '^8.0.0' } },
  'node_modules/zip': { version: '0.10.14' },
  'node_modules/uuid': { version: '11.1.1' },
  'node_modules/excel/node_modules/uuid': { version: '8.3.2' },
  'node_modules/@scope/ui': { version: '1.0.0' },
  'node_modules/bundler': { version: '7.3.7', dev: true, dependencies: { zip: '*' } },
  'apps/server/node_modules/orm': { version: '6.19.3' },
  'node_modules/orm': { version: '5.0.0', dev: true },
};
const manifests = {
  '': { devDependencies: { bundler: '^7.0.0' } },
  'apps/server': { dependencies: { excel: '^4.0.0', orm: '^6.0.0' } },
  'apps/web': { dependencies: { '@scope/ui': '^1.0.0' } },
};
const installed = analyzeInstalled(packages, manifests, 'v26.12.1');

const advisory = (id: string, range: string, severity = 'high') => ({ url: `https://example.org/${id}`, title: `Lücke ${id}`, severity, vulnerable_versions: range });
const releases = [
  { version: 'v27.0.0-alpha.0', lts: false, security: false },
  { version: 'v26.15.0', lts: 'Lithium', security: true },
  { version: 'v26.12.1', lts: 'Lithium', security: false },
];

function npm(advisories: Record<string, unknown[]>, opts: { fail?: RegExp } = {}) {
  return async (url: string) => {
    if (opts.fail?.test(url)) throw new Error('nicht erreichbar');
    if (url.includes('/advisories/bulk')) return advisories;
    if (url.includes('nodejs.org')) return releases;
    if (url.endsWith('/orm/dist-tags')) return { latest: '8.0.0-rc.1' };
    if (url.endsWith('/orm')) return { versions: { '6.19.3': {}, '7.10.1': {}, '8.0.0-rc.1': {} } };
    return { latest: '9.0.0' };
  };
}

function inbox(ok = true) {
  const mails: string[][] = [];
  return { mails, notify: async (f: Finding[]) => (mails.push(f.map((x) => x.name)), ok) };
}

test('Installierte Pakete: verschachtelte Versionen, Bereich und Herkunft', () => {
  assert.deepEqual(
    installed.direct.map((d) => `${d.area} ${d.name}@${d.version}`),
    ['server excel@4.4.0', 'server orm@6.19.3', 'web @scope/ui@1.0.0', 'dev bundler@7.3.7'],
  );
  assert.deepEqual([...installed.all.get('uuid')!.keys()], ['11.1.1', '8.3.2']);
  assert.deepEqual(installed.all.get('uuid')!.get('8.3.2')!.via, ['excel']);
  assert.deepEqual(installed.all.get('zip')!.get('0.10.14'), { via: ['bundler', 'excel'], dev: false });
  assert.equal(installed.all.has('@kahal/server'), false);
});

test('liest die wirklich installierten Pakete dieses Projekts', async () => {
  const real = await readInstalled();
  assert.ok(real.direct.some((d) => d.name === 'express' && d.area === 'server'));
  assert.ok(real.direct.some((d) => d.name === 'react' && d.area === 'web'));
  assert.ok(real.all.size > 100);
});

test('findet Lücken nur in betroffenen Versionen, nennt die Herkunft und sortiert den Betrieb zuoberst', async () => {
  const box = inbox();
  const state = await runCheck({
    installed,
    previous: null,
    notify: box.notify,
    get: npm({ uuid: [advisory('a', '<11.1.1', 'moderate')], bundler: [advisory('b', '<7.3.8', 'critical')], orm: [advisory('c', '<6.0.0')] }),
  });
  assert.deepEqual(
    state.findings.map((f) => [f.name, f.versions, f.via, f.dev]),
    [
      ['Node.js', ['v26.12.1'], [], false],
      ['uuid', ['8.3.2'], ['excel'], false],
      // orm 5.0.0 ist nur für die Entwicklung installiert, der Server verwendet 6.19.3
      ['bundler', ['7.3.7'], [], true],
      ['orm', ['5.0.0'], [], true],
    ],
  );
  assert.deepEqual(state.node, { installed: 'v26.12.1', latest: 'v26.15.0', lts: 'v26.15.0' });
  // Vorabversion als "latest": die neuste stabile zählt
  assert.equal(state.packages.find((p) => p.name === 'orm')?.latest, '7.10.1');
});

test('meldet jede Lücke einmal, eine neue später wieder', async () => {
  const box = inbox();
  const first = { zip: [advisory('a', '<=0.12.4')] };
  let state = await runCheck({ installed, previous: null, notify: box.notify, get: npm(first) });
  state = await runCheck({ installed, previous: state, notify: box.notify, get: npm(first) });
  assert.deepEqual(box.mails, [['Node.js', 'zip']]);
  await runCheck({ installed, previous: state, notify: box.notify, get: npm({ ...first, excel: [advisory('b', '*')] }) });
  assert.deepEqual(box.mails[1], ['excel']);
});

test('nicht verschickte Meldung wird beim nächsten Mal wiederholt', async () => {
  const get = npm({ zip: [advisory('a', '<=0.12.4')] });
  const state = await runCheck({ installed, previous: null, notify: inbox(false).notify, get });
  assert.deepEqual(state.notified, []);
  const box = inbox();
  await runCheck({ installed, previous: state, notify: box.notify, get });
  assert.equal(box.mails.length, 1);
});

test('npm nicht erreichbar: Fehler sichtbar, letztes Ergebnis bleibt, keine erneute Meldung danach', async () => {
  const get = npm({ zip: [advisory('a', '<=0.12.4')] });
  const box = inbox();
  const good = await runCheck({ installed, previous: null, notify: box.notify, get });
  const bad = await runCheck({ installed, previous: good, notify: box.notify, get: npm({}, { fail: /bulk/ }) });
  assert.equal(bad.error, 'nicht erreichbar');
  assert.equal(bad.checkedAt, good.checkedAt);
  assert.equal(bad.findings.length, 2);
  await runCheck({ installed, previous: bad, notify: box.notify, get });
  assert.equal(box.mails.length, 1);

  const never = await runCheck({ installed, previous: null, notify: box.notify, get: npm({}, { fail: /bulk/ }) });
  assert.equal(never.checkedAt, null);
});

test('eine einzelne fehlende Versionsangabe verhindert die Prüfung nicht', async () => {
  const state = await runCheck({ installed, previous: null, notify: inbox().notify, get: npm({}, { fail: /excel/ }) });
  assert.equal(state.error, null);
  assert.equal(state.packages.find((p) => p.name === 'excel')?.latest, null);
});

test('fällig: täglich, nach neuer Installation sofort, nach Fehler stündlich', () => {
  const at = Date.parse('2026-12-16T12:00:00Z');
  const state = { fingerprint: 'x', triedAt: new Date(at).toISOString(), error: null } as LibraryState;
  assert.equal(isDue(null, 'x', at), true);
  assert.equal(isDue(state, 'x', at + 23 * 3600_000), false);
  assert.equal(isDue(state, 'x', at + 24 * 3600_000), true);
  assert.equal(isDue(state, 'neu', at + 1), true);
  assert.equal(isDue({ ...state, error: 'kaputt' }, 'x', at + 3600_000), true);
});

// ----- Podcast-Worker -----

import { alpineSupport, riskyRules, workerReportSchema, type WorkerReport } from './workerSecurity.js';
import type { IngressRule } from '../providers/cloud/openstack.js';

const report = (patch: Partial<WorkerReport> = {}): WorkerReport => ({
  workerId: 'worker-1',
  receivedAt: '2026-12-01T10:00:00.000Z',
  image: { builtAt: '2026-11-30T08:00:00Z', alpine: '3.23.8', node: 'v26.12.1', ffmpeg: '7.1', ytdlp: '2026.12.01' },
  npm: { dependencies: { ftp: '^6.0.0' }, packages: { '': {}, 'node_modules/ftp': { version: '6.2.6' } } },
  ports: ['IPv4 22'],
  host: {
    os: 'Ubuntu 24.04.3 LTS',
    kernel: '6.8.0-51-generic',
    newestKernel: '6.8.0-52-generic',
    updates: { total: 4, security: 2 },
    updatesCheckedAt: '2026-12-01T09:00:00Z',
    autoUpgrades: false,
    lastAptUpdateAt: null,
    lastAutoUpgradeAt: null,
  },
  ...patch,
});

const alpine = [
  { rel_branch: 'v3.23', eol_date: '2027-11-01', repos: [{ name: 'main' }, { name: 'community', eol_date: '2026-05-01' }], releases: [{ version: '3.23.9' }] },
];

function npmWithWorker(advisories: Record<string, unknown[]>) {
  const base = npm(advisories);
  return async (url: string, body?: unknown) => (url.includes('alpinelinux') ? { release_branches: alpine } : base(url));
}

const rule = (r: Partial<IngressRule>): IngressRule => ({ group: 'default', protocol: 'tcp', ports: '22', source: 'überall', open: true, ...r });

test('Worker: Pakete, Node.js, Alpine und Betriebssystem werden gemeldet', async () => {
  const state = await runCheck({
    installed,
    previous: null,
    notify: inbox().notify,
    get: npmWithWorker({ ftp: [advisory('ftp', '<6.3.0')] }),
    workers: [report()],
    now: new Date('2026-12-16T12:00:00Z'),
  });
  const worker = state.findings.filter((f) => f.scope === 'worker');
  assert.deepEqual(worker.map((f) => f.name).sort(), ['Alpine Linux', 'Node.js', 'Ubuntu 24.04.3 LTS', 'Ubuntu 24.04.3 LTS', 'ftp']);
  // Alpine: "community" (ffmpeg, Python) endet früher als "main"
  assert.equal(state.workers?.[0].image.alpineUntil, '2026-05-01');
  assert.equal(state.workers?.[0].packages[0].name, 'ftp');
  // Auf dem Server gefundene Lücken in gleichnamigen Paketen sind etwas anderes als beim Worker
  assert.ok(worker.every((f) => f.key.startsWith('worker:')));
});

test('Worker: mit automatischen Updates sind offene Sicherheitsupdates keine Meldung', async () => {
  const host = { ...report().host!, autoUpgrades: true };
  const state = await runCheck({ installed, previous: null, notify: inbox().notify, get: npmWithWorker({}), workers: [report({ host })], now: new Date('2026-01-01T00:00:00Z') });
  assert.deepEqual(state.findings.filter((f) => f.scope === 'worker' && f.name.startsWith('Ubuntu')), []);
});

test('Worker ohne freigegebenes Betriebssystem: keine Meldung dazu, Rest wird geprüft', async () => {
  const state = await runCheck({ installed, previous: null, notify: inbox().notify, get: npmWithWorker({}), workers: [report({ host: null })], now: new Date('2026-01-01T00:00:00Z') });
  assert.equal(state.workers?.[0].host, null);
  assert.deepEqual(state.findings.filter((f) => f.scope === 'worker').map((f) => f.name), ['Node.js']);
});

test('Firewall: alles ausser SSH offen ist eine Meldung; nicht lesbar heisst letzter Stand mit Fehler', async () => {
  const rules = [rule({}), rule({ ports: '80' }), rule({ ports: null, protocol: null, source: 'Gruppe default', open: false })];
  assert.deepEqual(riskyRules(rules).map((r) => r.ports), ['80']);
  const box = inbox();
  const good = await runCheck({ installed, previous: null, notify: box.notify, get: npm({}), firewall: async () => rules });
  assert.equal(good.findings.filter((f) => f.name.startsWith('Firewall')).length, 1);
  const bad = await runCheck({ installed, previous: good, notify: box.notify, get: npm({}), firewall: async () => Promise.reject(new Error('OpenStack: 503')) });
  assert.equal(bad.firewall?.error, 'OpenStack: 503');
  assert.deepEqual(bad.firewall?.rules, rules);
  assert.equal(bad.firewall?.checkedAt, good.firewall?.checkedAt);
  // Kein Worker-Server eingerichtet
  assert.equal((await runCheck({ installed, previous: null, notify: box.notify, get: npm({}) })).firewall, null);
});

test('Neue Versionen beim Worker lösen eine neue Prüfung aus', async () => {
  const a = await runCheck({ installed, previous: null, notify: inbox().notify, get: npmWithWorker({}), workers: [report()] });
  const newer = report({ image: { ...report().image, node: 'v26.15.0' } });
  assert.equal(isDue(a, a.fingerprint, Date.now()), false);
  const b = await runCheck({ installed, previous: a, notify: inbox().notify, get: npmWithWorker({}), workers: [newer] });
  assert.notEqual(a.fingerprint, b.fingerprint);
  // Ein neuer Bericht mit gleichen Versionen nicht
  const c = await runCheck({ installed, previous: b, notify: inbox().notify, get: npmWithWorker({}), workers: [{ ...newer, receivedAt: '2026-12-02T00:00:00.000Z' }] });
  assert.equal(c.fingerprint, b.fingerprint);
});

test('Bericht des Workers wird geprüft und auf das Nötige beschränkt', () => {
  const { receivedAt: _, ...input } = report();
  const parsed = workerReportSchema.parse({ ...input, extra: 'x', npm: { ...input.npm, packages: { 'node_modules/ftp': { version: '6.2.6', integrity: 'sha512-…', resolved: 'https://…' } } } });
  assert.deepEqual(parsed.npm.packages['node_modules/ftp'], { version: '6.2.6' });
  assert.equal('extra' in parsed, false);
  assert.throws(() => workerReportSchema.parse({ ...input, workerId: '' }));
  assert.throws(() => workerReportSchema.parse({ ...input, ports: Array(201).fill('IPv4 1') }));
});

test('Alpine: unbekannte Version ergibt keine Angabe', () => {
  assert.equal(alpineSupport('3.10.0', alpine), null);
  assert.deepEqual(alpineSupport('3.23.8', alpine), { until: '2026-05-01', latestPatch: '3.23.9' });
});

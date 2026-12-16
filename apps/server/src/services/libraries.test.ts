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

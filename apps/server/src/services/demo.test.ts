import '../lib/testDbDemo.js';
import { migrateTestDb, skipDb } from '../lib/testEnv.js';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { prisma } from '../db.js';
import { decryptJson } from '../lib/crypto.js';
import { withLanguage } from '../lib/i18n.js';
import { listPlanningProviders } from '../providers/planning/index.js';
import { demoService, nextDemoSunday } from '../providers/planning/demo.js';
import { demoAllows, ensureDemo } from './demo.js';
import { streamingFor } from './integrations.js';
import { AUTOMATED_TENANT } from './tenantState.js';

test('die Demo sperrt jeden schreibenden Aufruf, auch neue', () => {
  const routes = fileURLToPath(new URL('../routes', import.meta.url));
  const open: string[] = [];
  let checked = 0;
  for (const file of readdirSync(routes).filter((f) => f.endsWith('.ts'))) {
    for (const [, method, path] of readFileSync(`${routes}/${file}`, 'utf8').matchAll(/Router\.(post|put|patch|delete)\(\s*'(\/api\/[^']+)'/g)) {
      checked++;
      if (demoAllows(method.toUpperCase(), path)) open.push(`${method} ${path}`);
    }
  }
  assert.ok(checked > 70, String(checked));
  assert.deepEqual(open.sort(), ['post /api/livestreams/prepare', 'post /api/planning/preview', 'post /api/podcasts/prepare', 'put /api/language']);
});

test('die Demo lädt keine fremden Adressen und startet keine Google-Anmeldung', () => {
  for (const path of ['/api/material/image', '/API/Material/Image/', '/api/livestreams/image', '/api/integrations/streaming/youtube/connect', '/api/integrations/streaming/youtube/callback']) assert.equal(demoAllows('GET', path), false, path);
  assert.equal(demoAllows('POST', '/API/passwords'), false);
  assert.equal(demoAllows('GET', '/api/material/articles'), true);
  assert.equal(demoAllows('POST', '/auth/logout'), true);
});

test('die Demo ist keine Anmeldung', () => {
  assert.ok(!listPlanningProviders().some((p) => p.key === 'demo'));
});

test('Gottesdienste sind sonntags um 10 Uhr, im Sommer und im Winter', () => {
  const local = (d: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Zurich', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d).replace(',', '');
  for (const now of ['2027-01-01T08:00:00Z', '2027-03-27T12:00:00Z', '2027-07-04T07:00:00Z', '2027-10-30T12:00:00Z']) {
    for (const offset of [-30, -1, 0, 5]) assert.equal(local(demoService(offset, 'de', new Date(now)).date), 'Sun 10:00', `${now} ${offset}`);
  }
  // Am Sonntag selbst gilt der heutige Gottesdienst, bis er vorbei ist
  assert.equal(nextDemoSunday(new Date('2027-07-04T09:00:00Z')).toISOString(), '2027-07-04T08:00:00.000Z');
  assert.equal(nextDemoSunday(new Date('2027-07-04T12:00:00Z')).toISOString(), '2027-07-11T08:00:00.000Z');
});

test('Beispieldaten', { skip: skipDb }, async (t) => {
  const removeDemo = async () => {
    for (const { id: tenantId } of await prisma.tenant.findMany({ where: { planningProvider: 'demo' } })) {
      await prisma.passwordEntry.deleteMany({ where: { tenantId } });
      await prisma.wikiPage.deleteMany({ where: { tenantId } });
      await prisma.tenant.delete({ where: { id: tenantId } });
    }
  };
  before(async () => {
    migrateTestDb();
    await removeDemo();
  });
  after(async () => {
    await removeDemo();
    await prisma.$disconnect();
  });

  await t.test('werden angelegt und am gleichen Tag nicht nochmals, auch nicht bei gleichzeitigen Besuchen', async () => {
    const now = new Date('2027-01-06T10:00:00Z');
    const [a, b] = await Promise.all([ensureDemo('de', now), ensureDemo('de', now)]);
    assert.deepEqual(a, b);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: a.uid } });
    assert.equal(user.isAdmin, true);
    assert.equal(user.email, null);
    await prisma.article.update({ where: { id: 'demo-de-mixer' }, data: { name: 'TEST' } });
    await ensureDemo('de', new Date('2027-01-06T20:00:00Z'));
    assert.equal((await prisma.article.findUniqueOrThrow({ where: { id: 'demo-de-mixer' } })).name, 'TEST');
  });

  await t.test('sind am nächsten Tag wieder frisch, mit denselben Kennungen', async () => {
    const { tid } = await ensureDemo('de', new Date('2027-01-07T10:00:00Z'));
    assert.equal((await prisma.article.findUniqueOrThrow({ where: { id: 'demo-de-mixer' } })).name, 'Mischpult Saal');
    assert.equal(await prisma.article.count({ where: { tenantId: tid } }), 12);
    const entry = await prisma.passwordEntry.findUniqueOrThrow({ where: { id: 'demo-de-pw-1' } });
    assert.match(decryptJson<{ password: string }>(entry.secret)!.password, /^Beispiel-/);
  });

  await t.test('gibt es pro Sprache in einer eigenen Gemeinde', async () => {
    const [de, en] = await Promise.all([ensureDemo('de'), ensureDemo('en')]);
    assert.notEqual(de.tid, en.tid);
    assert.equal((await prisma.article.findUniqueOrThrow({ where: { id: 'demo-en-mixer' } })).name, 'Main hall mixer');
  });

  await t.test('lassen sich für beide Sprachen gleichzeitig erneuern', async () => {
    for (let day = 1; day <= 8; day++) {
      const now = new Date(Date.UTC(2027, 1, day, 10));
      await Promise.all([ensureDemo('de', now), ensureDemo('en', now)]);
    }
  });

  await t.test('passen zum Kanal: jeder Stream hat seinen Plan, der letzte noch keinen Podcast', async () => {
    const { tid } = await ensureDemo('de');
    const { client } = (await streamingFor(tid))!;
    const { items } = await withLanguage('de', () => client.listBroadcasts('all'));
    const local = await prisma.livestream.findMany({ where: { tenantId: tid } });
    assert.deepEqual(items.map((i) => i.id).sort(), local.map((l) => l.externalId).sort());
    const used = new Set((await prisma.podcast.findMany({ where: { tenantId: tid } })).map((p) => p.sourceVideoId));
    assert.deepEqual(items.filter((i) => i.status === 'completed' && !used.has(i.id)).length, 1);
    await assert.rejects(() => client.deleteBroadcast(items[0].id), /Demo/);
  });

  await t.test('laufen nicht in Automatiken und Fristen mit, und der Betreiber kann die Demo sperren', async () => {
    const { tid } = await ensureDemo('de');
    assert.equal(await prisma.tenant.count({ where: { id: tid, ...AUTOMATED_TENANT } }), 0);
    await prisma.tenant.update({ where: { id: tid }, data: { suspendedAt: new Date() } });
    await assert.rejects(() => ensureDemo('de'), /nicht verfügbar/);
  });
});

import { migrateTestDb, skipDb } from '../lib/testEnv.js';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, describe, it } from 'node:test';
import { Prisma } from '@prisma/client';
import cookieParser from 'cookie-parser';
import express from 'express';
import { loadUser } from '../auth/middleware.js';
import { prisma } from '../db.js';
import { errorHandler } from '../lib/http.js';
import { createOperatorLink } from '../lib/operatorSession.js';
import { setSession } from '../lib/session.js';
import { loginUser } from '../routes/auth.js';
import { feedsRouter } from '../routes/feeds.js';
import { meRouter } from '../routes/me.js';
import { operatorRouter } from '../routes/operator.js';
import { tenantRouter } from '../routes/tenant.js';
import { usersRouter } from '../routes/users.js';
import { phaseOf, workerServerRouter } from '../routes/workerServer.js';
import { claimJob, completeJob, registerJobHandler } from './jobs.js';
import { saveLifecycleSettings } from './operatorSettings.js';
import { addDays, deleteTenant, monthsBefore, processLifecycle, restoreTenant, suspendTenant, touchTenant, unsuspendTenant, type SendMail } from './tenantLifecycle.js';

const START = new Date('2026-01-10T12:00:00Z');
const MINUTE = 60_000;
const later = (date: Date, ms: number) => new Date(date.getTime() + ms);

/** Nimmt E-Mails entgegen statt sie zu verschicken */
function mailbox() {
  const mails: Parameters<SendMail>[0][] = [];
  return { mails, send: (async (mail) => void mails.push(mail)) as SendMail };
}
const brokenMail: SendMail = async () => {
  throw new Error('SMTP: Verbindung abgelehnt');
};

const tableOf = (m: (typeof Prisma.dmmf.datamodel.models)[number]) => m.dbName ?? m.name;
const models = Prisma.dmmf.datamodel.models;
/** Gehören zu keiner Gemeinde */
const GLOBAL = new Set(['OperatorSetting', 'OperatorLoginToken']);

/** Inhalt der ganzen Datenbank, pro Tabelle */
async function snapshot() {
  const out: Record<string, string[]> = {};
  for (const m of models) {
    const rows = await prisma.$queryRawUnsafe<object[]>(`SELECT * FROM \`${tableOf(m)}\``);
    out[m.name] = rows.map((r) => JSON.stringify(r, (_k, v) => (typeof v === 'bigint' ? String(v) : v))).sort();
  }
  return out;
}

let seq = 0;
async function simpleTenant(opts: { email?: string | null; lastActiveAt?: Date } = {}) {
  const n = ++seq;
  return prisma.tenant.create({
    data: {
      slug: `test-${n}`,
      name: `TEST Gemeinde ${n}`,
      planningProvider: 'mock',
      externalOrgId: `test-${n}`,
      lastActiveAt: opts.lastActiveAt ?? START,
      users: { create: { externalPersonId: 'admin', name: 'Anna Admin', email: opts.email === undefined ? `admin${n}@example.org` : opts.email, isAdmin: true } },
    },
    include: { users: true },
  });
}

/** Gemeinde mit mindestens einem Datensatz in jeder Tabelle */
async function fullTenant() {
  const tenant = await simpleTenant();
  const tenantId = tenant.id;
  const t = { tenantId };
  const userId = tenant.users[0].id;
  const data = new Uint8Array([1, 2, 3, 255]);
  const file = { fileName: 'bild.png', mimeType: 'image/png', size: data.length, data };

  await prisma.group.create({ data: { ...t, name: 'Technik', members: { create: { userId } } } });
  await prisma.integration.create({ data: { ...t, kind: 'podcastHost', provider: 'ftp', secrets: 'x' } });
  await prisma.oAuthApp.create({ data: { ...t, provider: 'churchtools', clientId: 'id', clientSecret: 'x' } });
  await prisma.toolSetting.create({ data: { ...t, tool: 'podcast', data: {} } });
  await prisma.livestream.create({ data: { ...t, provider: 'youtube', externalId: 'v1', title: 'Gottesdienst' } });
  const podcast = await prisma.podcast.create({ data: { ...t, title: 'Predigt' } });
  await prisma.job.create({ data: { ...t, type: 'test.job', refId: podcast.id } });
  await prisma.automationRun.create({ data: { ...t, tool: 'livestream' } });
  await prisma.autoCreatedPlan.create({ data: { ...t, tool: 'livestream', planId: 'p1' } });

  const place = await prisma.visitorLocation.create({ data: { ...t, name: 'Saal' } });
  await prisma.visitorCount.create({ data: { ...t, eventTitle: 'Gottesdienst', eventDate: START, values: { create: { locationId: place.id, value: 80 } } } });

  const group = await prisma.articleGroup.create({ data: { ...t, name: 'Stagebox', files: { create: { ...t, kind: 'image', ...file } } } });
  const article = await prisma.article.create({ data: { ...t, name: 'Mikrofon', groupId: group.id, files: { create: { ...t, kind: 'image', ...file } } } });
  const purchase = await prisma.articlePurchase.create({ data: { ...t, articleId: article.id, price: 99.5 } });
  // Mehr Dateien als eine Portion beim Löschen
  for (let i = 0; i < 25; i++) {
    await prisma.articleFile.create({ data: { ...t, ...file, links: { create: { articleId: article.id } }, purchaseLinks: { create: { purchaseId: purchase.id } } } });
  }
  await prisma.defectReport.create({ data: { ...t, articleId: article.id, reporterName: 'Lea', description: 'defekt', files: { create: { ...t, ...file } } } });

  const customer = await prisma.customer.create({ data: { ...t, name: 'Verein' } });
  await prisma.rental.create({
    data: {
      ...t,
      title: 'Sommerfest',
      customerId: customer.id,
      startDate: START,
      endDate: START,
      items: { create: { articleId: article.id, position: 0, name: 'Mikrofon' } },
      documents: { create: { ...t, kind: 'offer', number: 'OF-2027-001', total: 10, data } },
    },
  });
  await prisma.rentalCounter.create({ data: { ...t, kind: 'offer', year: 2027, last: 1 } });
  await prisma.rentalLogo.create({ data: { ...t, mimeType: 'image/png', data } });

  const category = await prisma.passwordCategory.create({ data: { ...t, name: 'Streaming' } });
  const entry = await prisma.passwordEntry.create({ data: { ...t, categoryId: category.id, title: 'YouTube', secret: 'x' } });
  await prisma.passwordLog.create({ data: { ...t, entryId: entry.id, title: 'YouTube', userName: 'Anna', action: 'reveal' } });
  await prisma.passwordLog.create({ data: { ...t, entryId: null, title: 'Gelöscht', userName: 'Anna', action: 'delete' } });

  const space = await prisma.wikiSpace.create({ data: { ...t, name: 'Technik' } });
  const page = { ...t, spaceId: space.id, content: '# Text', updatedBy: 'Anna' };
  const root = await prisma.wikiPage.create({ data: { ...page, title: 'Oben' } });
  const child = await prisma.wikiPage.create({ data: { ...page, title: 'Mitte', parentId: root.id } });
  await prisma.wikiPage.create({
    data: {
      ...page,
      title: 'Unten',
      parentId: child.id,
      revisions: { create: { version: 1, title: 'Unten', content: '# Text', userName: 'Anna' } },
      files: { create: { ...t, ...file } },
      articles: { create: { articleId: article.id } },
    },
  });
  return tenant;
}

const reload = (id: string) => prisma.tenant.findUnique({ where: { id } });

describe('Lebenszyklus einer Gemeinde', { skip: skipDb }, () => {
  before(() => migrateTestDb());

  beforeEach(async () => {
    const all = await prisma.tenant.findMany({ select: { id: true, name: true } });
    assert.ok(all.every((t) => t.name.startsWith('TEST ')), 'In der Test-Datenbank liegen fremde Gemeinden');
    await prisma.wikiPage.deleteMany();
    await prisma.passwordEntry.deleteMany();
    await prisma.tenant.deleteMany();
    await prisma.operatorSetting.deleteMany();
    await prisma.operatorLoginToken.deleteMany();
  });

  after(() => prisma.$disconnect());

  describe('Endgültig löschen', () => {
    it('erfasst jede Tabelle und lässt eine zweite Gemeinde unverändert', async () => {
      const other = await fullTenant();
      const before = await snapshot();
      const doomed = await fullTenant();
      const full = await snapshot();
      for (const m of models.filter((m) => !GLOBAL.has(m.name))) {
        // Schlägt fehl, wenn eine neue Tabelle dazukommt: dann fullTenant() ergänzen und das Löschen prüfen
        assert.ok(full[m.name].length > before[m.name].length, `fullTenant() legt nichts in ${m.name} an`);
      }

      await deleteTenant(doomed.id, 'Anna', { now: START, send: mailbox().send });
      await processLifecycle({ now: addDays(START, 30), send: mailbox().send });

      assert.equal(await reload(doomed.id), null);
      assert.deepEqual(await snapshot(), before);
      assert.ok(await reload(other.id));
    });

    it('setzt eine abgebrochene Löschung fort und lässt sie nicht mehr zurücknehmen', async () => {
      const tenant = await fullTenant();
      await deleteTenant(tenant.id, 'Anna', { now: START, send: mailbox().send });
      // Server ist mitten im Löschen abgestürzt
      await prisma.tenant.update({ where: { id: tenant.id }, data: { purgeStartedAt: addDays(START, 30) } });
      await prisma.wikiFile.deleteMany();
      assert.equal(await restoreTenant(tenant.id, addDays(START, 1)), false);
      await processLifecycle({ now: later(addDays(START, 30), 2 * MINUTE), send: mailbox().send });
      assert.equal(await reload(tenant.id), null);
    });
  });

  describe('Löschen und wiederherstellen', () => {
    it('informiert die Administratoren mit dem Datum der endgültigen Löschung', async () => {
      const tenant = await simpleTenant();
      const box = mailbox();
      const result = await deleteTenant(tenant.id, 'Max Muster', { now: START, send: box.send });
      assert.deepEqual(result?.purgeAt, addDays(START, 30));
      assert.equal(box.mails.length, 1);
      assert.match(box.mails[0].text, /Max Muster hat TEST Gemeinde \d+ bei kahal\.tools gelöscht/);
      assert.match(box.mails[0].text, /9\. Februar 2026/);
      assert.equal(await deleteTenant(tenant.id, 'Nochmals', { now: START, send: box.send }), null);
    });

    it('lässt sich kurz vor Ablauf wiederherstellen und bleibt dann erhalten', async () => {
      const tenant = await simpleTenant();
      await deleteTenant(tenant.id, 'Anna', { now: START, send: mailbox().send });
      const deadline = addDays(START, 30);
      await processLifecycle({ now: later(deadline, -MINUTE), send: mailbox().send });
      assert.equal(await restoreTenant(tenant.id, later(deadline, -MINUTE)), true);
      const box = mailbox();
      await processLifecycle({ now: later(deadline, MINUTE), send: box.send });
      const row = await reload(tenant.id);
      assert.equal(row?.deletedAt, null);
      // Gilt nicht gleich als inaktiv
      assert.equal(row?.inactivityWarnedAt, null);
      assert.equal(box.mails.length, 0);
    });

    it('nach Ablauf geht nichts mehr zurück', async () => {
      const tenant = await simpleTenant();
      await deleteTenant(tenant.id, 'Anna', { now: START, send: mailbox().send });
      assert.equal(await restoreTenant(tenant.id, addDays(START, 30)), false);
      await processLifecycle({ now: addDays(START, 30), send: mailbox().send });
      assert.equal(await reload(tenant.id), null);
    });

    it('eine kürzere Frist gilt nicht rückwirkend', async () => {
      const tenant = await simpleTenant();
      await deleteTenant(tenant.id, 'Anna', { now: START, send: mailbox().send });
      await saveLifecycleSettings({ restoreDays: 1, inactiveMonths: 3, warnDays: 30 });
      await processLifecycle({ now: addDays(START, 29), send: mailbox().send });
      assert.ok(await reload(tenant.id));
    });

    it('löscht auch, wenn die E-Mail nicht verschickt werden kann (die Person hat selbst gelöscht)', async () => {
      const tenant = await simpleTenant();
      const result = await deleteTenant(tenant.id, 'Anna', { now: START, send: brokenMail });
      assert.equal(result?.mail.sent, 0);
      assert.ok((await reload(tenant.id))?.deletedAt);
    });
  });

  describe('Inaktivität', () => {
    const INACTIVE = new Date('2026-04-11T12:00:00Z'); // drei Monate und einen Tag nach START

    it('warnt erst nach Ablauf der Frist, einmal, und löscht 30 Tage nach der Warnung', async () => {
      const tenant = await simpleTenant();
      const box = mailbox();
      await processLifecycle({ now: new Date('2026-04-10T11:00:00Z'), send: box.send });
      assert.equal(box.mails.length, 0);

      await processLifecycle({ now: INACTIVE, send: box.send });
      assert.equal(box.mails.length, 1);
      assert.match(box.mails[0].subject, /11\. Mai 2026/);
      await processLifecycle({ now: addDays(INACTIVE, 29), send: box.send });
      assert.equal(box.mails.length, 1);
      assert.ok(await reload(tenant.id));

      await processLifecycle({ now: addDays(INACTIVE, 30), send: box.send });
      assert.equal(await reload(tenant.id), null);
    });

    it('lange nicht gelaufener Server: warnt zuerst und löscht nie im gleichen Durchgang', async () => {
      const tenant = await simpleTenant({ lastActiveAt: new Date('2020-01-01T00:00:00Z') });
      const box = mailbox();
      await processLifecycle({ now: INACTIVE, send: box.send });
      await processLifecycle({ now: later(INACTIVE, 2 * MINUTE), send: box.send });
      assert.equal(box.mails.length, 1);
      assert.deepEqual((await reload(tenant.id))?.inactivityPurgeAt, addDays(INACTIVE, 30));
    });

    it('eine Anmeldung kurz vor Ablauf wendet die Löschung ab, die drei Monate zählen neu', async () => {
      const tenant = await simpleTenant();
      const box = mailbox();
      await processLifecycle({ now: INACTIVE, send: box.send });
      const back = later(addDays(INACTIVE, 30), -MINUTE);
      await touchTenant((await reload(tenant.id))!, back);
      await processLifecycle({ now: addDays(INACTIVE, 30), send: box.send });
      const row = await reload(tenant.id);
      assert.equal(row?.inactivityWarnedAt, null);
      assert.equal(row?.inactivityPurgeAt, null);
      assert.deepEqual(row?.lastActiveAt, back);
      assert.equal(box.mails.length, 1);
    });

    for (const [why, email, send] of [
      ['die Warnung nicht verschickt werden kann', undefined, brokenMail],
      ['kein Administrator eine E-Mail-Adresse hat', null, mailbox().send],
      ['kein SMTP eingerichtet ist', undefined, undefined],
    ] as const) {
      it(`löscht nie, wenn ${why}`, async () => {
        const tenant = await simpleTenant({ email });
        for (const days of [0, 1, 30, 31, 400]) await processLifecycle({ now: addDays(INACTIVE, days), send });
        const row = await reload(tenant.id);
        assert.ok(row);
        assert.equal(row.inactivityWarnedAt, null);
        assert.ok(row.inactivityError);
      });
    }

    it('versucht eine gescheiterte Warnung täglich erneut; die Frist zählt ab dem geglückten Versand', async () => {
      const tenant = await simpleTenant();
      const box = mailbox();
      await processLifecycle({ now: INACTIVE, send: brokenMail });
      await processLifecycle({ now: later(INACTIVE, 5 * MINUTE), send: box.send });
      assert.equal(box.mails.length, 0);
      await processLifecycle({ now: addDays(INACTIVE, 20), send: box.send });
      assert.equal(box.mails.length, 1);
      const row = await reload(tenant.id);
      assert.equal(row?.inactivityError, null);
      assert.deepEqual(row?.inactivityPurgeAt, addDays(INACTIVE, 50));
      await processLifecycle({ now: addDays(INACTIVE, 49), send: box.send });
      assert.ok(await reload(tenant.id));
    });

    it('eine gesperrte Gemeinde wird weder gewarnt noch gelöscht; nach dem Entsperren zählt die Zeit neu', async () => {
      const tenant = await simpleTenant();
      const box = mailbox();
      await processLifecycle({ now: INACTIVE, send: box.send });
      await suspendTenant(tenant.id, null, addDays(INACTIVE, 1));
      await processLifecycle({ now: addDays(INACTIVE, 365), send: box.send });
      assert.ok(await reload(tenant.id));
      await unsuspendTenant(tenant.id, addDays(INACTIVE, 365));
      await processLifecycle({ now: addDays(INACTIVE, 366), send: box.send });
      assert.equal(box.mails.length, 1);
    });

    it('rechnet Monate wie im Kalender', () => {
      assert.equal(monthsBefore(new Date('2026-05-31T08:00:00Z'), 3).toISOString(), '2026-02-28T08:00:00.000Z');
      assert.equal(monthsBefore(new Date('2026-01-15T08:00:00Z'), 3).toISOString(), '2025-10-15T08:00:00.000Z');
    });
  });

  describe('Worker-Aufträge', () => {
    it('einer gelöschten Gemeinde ruhen, nach dem Wiederherstellen laufen sie weiter', async () => {
      registerJobHandler('test.job', { buildPayload: async () => ({}), onComplete: async () => assert.fail('Ergebnis angenommen'), onFailed: async () => {} });
      const tenant = await simpleTenant();
      await prisma.job.create({ data: { tenantId: tenant.id, type: 'test.job' } });
      const job = await claimJob('w1', ['test.job']);
      assert.ok(job);
      await deleteTenant(tenant.id, 'Anna', { send: mailbox().send });
      assert.equal(await completeJob(job.id, 'w1', {}), false);
      assert.equal(await claimJob('w1', ['test.job']), null);
      await restoreTenant(tenant.id);
      assert.equal((await claimJob('w1', ['test.job']))?.id, job.id);
    });
  });

  describe('Zugriff', () => {
    let base = '';
    let close = () => {};
    before(async () => {
      const app = express();
      app.use(express.json(), cookieParser());
      app.get('/test/login/:tid/:uid', async (req, res) => {
        await setSession(res, { uid: req.params.uid, tid: req.params.tid });
        res.json({});
      });
      app.use(feedsRouter, operatorRouter, loadUser, meRouter, tenantRouter, usersRouter, workerServerRouter, errorHandler);
      const server = app.listen(0);
      await new Promise((r) => server.once('listening', r));
      base = `http://localhost:${(server.address() as AddressInfo).port}`;
      close = () => void server.close();
    });
    after(() => close());

    const call = async (path: string, cookie = '', body?: unknown, method = body === undefined ? 'GET' : 'POST') => {
      const res = await fetch(base + path, { method, headers: { cookie, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
      const text = await res.text();
      return { status: res.status, text, json: text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : null, cookie: res.headers.get('set-cookie')?.split(';')[0] ?? '' };
    };
    const tokenOf = (link: string) => ({ token: link.split('#token=')[1] });
    const loginAs = async (t: { id: string; users: { id: string }[] }) => (await call(`/test/login/${t.id}/${t.users[0].id}`)).cookie;

    it('Gemeinde löschen: Name muss stimmen, danach ist alles gesperrt, ein Administrator stellt wieder her', async () => {
      const tenant = await simpleTenant();
      const cookie = await loginAs(tenant);
      assert.equal((await call(`/feeds/${tenant.slug}/podcast.xml`)).status, 200);
      assert.equal((await call('/api/tenant/delete', cookie, { name: 'falsch' })).status, 400);
      assert.equal((await call('/api/tenant/delete', cookie, { name: tenant.name })).status, 200);

      const blocked = await call('/api/users', cookie);
      assert.equal(blocked.status, 403);
      assert.equal(blocked.json.code, 'tenant-blocked');
      assert.equal((await call(`/feeds/${tenant.slug}/podcast.xml`)).status, 404);
      const me = (await call('/api/me', cookie)).json;
      assert.equal(me.tenant.blocked.canRestore, true);
      assert.deepEqual(me.permissions, {});

      assert.equal((await call('/api/tenant/restore', cookie, {})).status, 200);
      assert.equal((await call('/api/users', cookie)).status, 200);
    });

    it('ohne Administratorrechte kann man weder löschen noch wiederherstellen', async () => {
      const tenant = await simpleTenant();
      const user = await prisma.user.create({ data: { tenantId: tenant.id, externalPersonId: 'u', name: 'Ueli' } });
      const cookie = await loginAs({ id: tenant.id, users: [user] });
      assert.equal((await call('/api/tenant/delete', cookie, { name: tenant.name })).status, 403);
      await deleteTenant(tenant.id, 'Anna', { send: mailbox().send });
      assert.equal((await call('/api/tenant/restore', cookie, {})).status, 403);
    });

    it('eine Sperre des Betreibers kann der Administrator nicht durch Wiederherstellen umgehen', async () => {
      const tenant = await simpleTenant();
      const cookie = await loginAs(tenant);
      await deleteTenant(tenant.id, 'Anna', { send: mailbox().send });
      await suspendTenant(tenant.id, 'Missbrauch');
      assert.equal((await call('/api/tenant/restore', cookie, {})).status, 403);
    });

    it('in eine gelöschte Gemeinde kommen keine neuen Personen, bekannte können sich anmelden', async () => {
      const tenant = await simpleTenant();
      await deleteTenant(tenant.id, 'Anna', { send: mailbox().send });
      const identity = (externalId: string) => ({ org: { externalId: tenant.externalOrgId, name: tenant.name }, person: { externalId, name: 'Person' } });
      await assert.rejects(loginUser('mock', identity('neu') as never, {} as never), /gelöscht/);
      assert.equal((await loginUser('mock', identity('admin') as never, {} as never)).id, tenant.users[0].id);
    });

    it('eine bestehende Sitzung zählt als Benutzung, auch ohne neue Anmeldung', async () => {
      const tenant = await simpleTenant();
      await processLifecycle({ now: addDays(START, 120), send: mailbox().send });
      assert.ok((await reload(tenant.id))?.inactivityWarnedAt);
      await call('/api/me', await loginAs(tenant));
      const row = await reload(tenant.id);
      assert.equal(row?.inactivityWarnedAt, null);
      assert.ok(row!.lastActiveAt > addDays(START, 120));
    });

    it('Betreiber: nur mit eigenem, einmal gültigem Link; ein Administrator einer Gemeinde kommt nicht hinein', async () => {
      const tenant = await simpleTenant();
      const admin = await loginAs(tenant);
      for (const path of ['/tenants', `/tenants/${tenant.id}`, '/users', '/lifecycle', '/mails', '/libraries']) {
        assert.equal((await call(`/api/operator${path}`)).status, 401, path);
        assert.equal((await call(`/api/operator${path}`, admin)).status, 401, path);
      }
      // Ein Gemeinde-Token im Betreiber-Cookie hilft nicht
      assert.equal((await call('/api/operator/tenants', admin.replace('kt_session', 'kt_operator'))).status, 401);

      const token = tokenOf(await createOperatorLink('betreiber@example.org'));
      const login = await call('/api/operator/login', '', token);
      assert.equal(login.status, 200);
      assert.equal((await call('/api/operator/login', '', token)).status, 400);
      assert.equal((await call('/api/operator/tenants', login.cookie)).json.length, 1);
      // Umgekehrt gibt die Betreiber-Sitzung keinen Zugang zu einer Gemeinde
      assert.equal((await call('/api/users', login.cookie)).status, 401);
      assert.equal((await call('/api/me', login.cookie.replace('kt_operator', 'kt_session'))).status, 401);

      const expired = tokenOf(await createOperatorLink('betreiber@example.org', new Date(Date.now() - 16 * MINUTE)));
      assert.equal((await call('/api/operator/login', '', expired)).status, 400);
      const stranger = tokenOf(await createOperatorLink('fremd@example.org'));
      assert.equal((await call('/api/operator/login', '', stranger)).status, 400);
    });

    it('Betreiber: sieht keine Inhalte und keine Geheimnisse, verwaltet Gemeinden und Benutzer', async () => {
      const tenant = await fullTenant();
      await prisma.user.updateMany({ data: { planningAuth: 'GEHEIMES-TOKEN' } });
      await prisma.passwordEntry.updateMany({ data: { secret: 'GEHEIMES-PASSWORT', title: 'GEHEIMER-TITEL' } });
      await prisma.wikiPage.updateMany({ data: { content: 'GEHEIMER-INHALT' } });
      const { cookie } = await call('/api/operator/login', '', tokenOf(await createOperatorLink('betreiber@example.org')));
      const url = `/api/operator/tenants/${tenant.id}`;
      const detail = await call(url, cookie);
      assert.equal(detail.json.counts.find((c: { label: string }) => c.label === 'Wiki-Seiten').value, 3);
      for (const path of ['/api/operator/tenants', url, '/api/operator/users']) assert.doesNotMatch((await call(path, cookie)).text, /GEHEIM/);

      const admin = `/api/operator/users/${tenant.users[0].id}`;
      assert.equal((await call(admin, cookie, { status: 'disabled' }, 'PATCH')).status, 400, 'letzter Administrator');
      assert.equal((await call(admin, cookie, undefined, 'DELETE')).status, 400, 'letzter Administrator');

      const session = await loginAs(tenant);
      assert.equal((await call(`${url}/suspend`, cookie, { reason: 'Test' })).status, 200);
      assert.equal((await call('/api/users', session)).status, 403);
      assert.equal((await call(`${url}/unsuspend`, cookie, {})).status, 200);
      assert.equal((await call('/api/users', session)).status, 200);
      assert.equal((await call(`${url}/delete`, cookie, { name: 'falsch' })).status, 400);
      assert.equal((await call(`${url}/delete`, cookie, { name: tenant.name })).status, 200);
      assert.equal((await call(`${url}/restore`, cookie, {})).status, 200);
    });

    it('Worker-Server: Gemeinden sehen nur den Status, starten und stoppen kann nur der Betreiber', async () => {
      const tenant = await simpleTenant();
      // Administrator, hat also auch das Recht Podcast → Einstellungen
      const admin = await loginAs(tenant);
      assert.deepEqual((await call('/api/worker-server', admin)).json, { enabled: false });
      for (const action of ['start', 'stop']) {
        assert.equal((await call(`/api/worker-server/${action}`, admin, {})).status, 404, action);
        assert.equal((await call(`/api/operator/worker-server/${action}`, admin, {})).status, 401, action);
      }
      const { cookie } = await call('/api/operator/login', '', tokenOf(await createOperatorLink('betreiber@example.org')));
      // Hier ist keiner eingerichtet: Der Betreiber kommt bis zur Prüfung, die Gemeinde nicht einmal dahin
      assert.match((await call('/api/operator/worker-server/start', cookie, {})).json.error, /Kein Worker-Server eingerichtet/);
      assert.deepEqual((await call('/api/operator/worker-server', cookie)).json, { enabled: false });

      assert.equal(phaseOf({ status: 'SHUTOFF', taskState: 'powering-on' }), 'starting');
      assert.equal(phaseOf({ status: 'ACTIVE', taskState: null }), 'running');
      assert.equal(phaseOf({ status: 'SHELVED_OFFLOADED', taskState: null }), 'stopped');
      assert.equal(phaseOf(null), 'unknown');
    });

    it('Betreiber: Fristen und Vorlagen werden geprüft und wirken', async () => {
      const { cookie } = await call('/api/operator/login', '', tokenOf(await createOperatorLink('betreiber@example.org')));
      assert.equal((await call('/api/operator/lifecycle', cookie, { restoreDays: 0, inactiveMonths: 3, warnDays: 30 }, 'PUT')).status, 400);
      assert.equal((await call('/api/operator/lifecycle', cookie, { restoreDays: 10, inactiveMonths: 3, warnDays: 30 }, 'PUT')).status, 200);
      const tpl = { subject: 'Weg: {{gemeinde}}', heading: 'H', body: 'Am {{loeschdatum}}', button: 'Los' };
      const url = '/api/operator/mails/tenantDeleted';
      assert.match((await call(url, cookie, { ...tpl, body: 'Ohne Datum' }, 'PUT')).json.error, /loeschdatum/);
      assert.match((await call(url, cookie, { ...tpl, subject: '{{foo}}' }, 'PUT')).json.error, /foo/);
      assert.equal((await call(url, cookie, tpl, 'PUT')).status, 200);

      const tenant = await simpleTenant();
      const box = mailbox();
      await deleteTenant(tenant.id, 'Anna', { now: START, send: box.send });
      assert.equal(box.mails[0].subject, `Weg: ${tenant.name}`);
      assert.match(box.mails[0].text, /^Am 20\. Januar 2026/);
      assert.equal((await call(url, cookie, undefined, 'DELETE')).status, 200);
      assert.equal((await call('/api/operator/mails', cookie)).json.find((m: { key: string }) => m.key === 'tenantDeleted').customized, false);
    });
  });
});

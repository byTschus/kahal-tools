import '../lib/testDbExport.js';
import { migrateTestDb, skipDb } from '../lib/testEnv.js';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it, test } from 'node:test';
import cookieParser from 'cookie-parser';
import express from 'express';
import { strFromU8, unzipSync } from 'fflate';
import { loadUser } from '../auth/middleware.js';
import { prisma } from '../db.js';
import { encryptJson } from '../lib/crypto.js';
import { errorHandler } from '../lib/http.js';
import { setSession } from '../lib/session.js';
import { passwordsRouter } from '../routes/passwords.js';
import { wikiRouter } from '../routes/wiki.js';
import { parseCsv } from './visitorImport.js';
import { passwordsToCsv } from './passwordExport.js';
import { safeName, wikiExportEntries, zipEntries } from './wikiExport.js';

const date = new Date('2026-05-01T10:00:00Z');
const page = (id: string, title: string, more: Partial<Parameters<typeof wikiExportEntries>[1][number]> = {}) => ({ id, spaceId: 's', parentId: null, title, content: '', editedAt: date, files: [], ...more });
const textOf = (entries: ReturnType<typeof wikiExportEntries>, path: string) => {
  const entry = entries.find((e) => e.path === path);
  assert.ok(entry && 'text' in entry, `${path} fehlt: ${entries.map((e) => e.path).join(', ')}`);
  return entry.text;
};

test('Passwörter bleiben in der CSV-Datei unverändert', () => {
  const password = ' =1+1;"a,b"\nzweite Zeile ';
  const csv = passwordsToCsv([{ category: 'Büro', title: 'WLAN', url: null, username: '@gast', password, notes: '-x' }]);
  const [header, row] = parseCsv(csv, ',');
  const value = (name: string) => row![header!.indexOf(name)];
  assert.deepEqual([value('folder'), value('type'), value('name'), value('login_username'), value('notes')], ['Büro', 'login', 'WLAN', '@gast', '-x']);
  // Ohne Umweg über den Leser geprüft, weil dieser Leerzeichen am Rand entfernen darf
  assert.ok(csv.includes(`" =1+1;""a,b""\nzweite Zeile "`));
});

test('Dateinamen sind überall gültig', () => {
  assert.equal(safeName('Ton/Licht: "neu"?'), 'Ton_Licht_ _neu__');
  assert.equal(safeName('../..'), '_');
  assert.equal(safeName('CON'), '_CON');
  assert.equal(safeName('aux.txt'), '_aux.txt');
  assert.equal(safeName('Ende. '), 'Ende');
  assert.equal(safeName('...'), '_');
  const long = safeName(`${'x'.repeat(200)}.pdf`);
  assert.ok(long.length <= 60 && long.endsWith('.pdf'));
});

test('Wiki-Export: Ordner, eindeutige Namen und funktionierende Verweise', () => {
  const file = (id: string, fileName: string) => ({ id, fileName, createdAt: date });
  const entries = wikiExportEntries(
    [{ id: 's', name: 'Technik' }],
    [
      page('p1', 'Ton', {
        content: '![Bild](/api/wiki/files/f1 "Titel") [Kind](https://kahal.test/wiki/p2#oben) [weg](/wiki/fehlt) [aussen](https://example.org/wiki/p2)',
        files: [file('f1', 'Plan (1).png'), file('f2', 'plan (1).png'), file('f3', 'alt.excalidraw.png')],
      }),
      page('p2', 'Kanäle', { parentId: 'p1', content: '[hoch](/wiki/p1) ![b](/api/wiki/files/f1)' }),
      page('p3', 'ton'),
      page('p4', 'Dateien'),
      // Kreis: darf nicht verloren gehen
      page('k1', 'Kreis A', { parentId: 'k2' }),
      page('k2', 'Kreis B', { parentId: 'k1' }),
    ],
    'https://kahal.test',
  );
  assert.deepEqual(entries.map((e) => e.path).sort(), [
    'Technik/Dateien (2).md',
    'Technik/Dateien/Plan (1).png',
    'Technik/Dateien/plan (1) (2).png',
    'Technik/Kreis A.md',
    'Technik/Kreis A/Kreis B.md',
    'Technik/Ton.md',
    'Technik/Ton/Kanäle.md',
    'Technik/ton (2).md',
  ].sort());
  const ton = textOf(entries, 'Technik/Ton.md');
  assert.ok(ton.startsWith('# Ton\n\n![Bild](Dateien/Plan%20%281%29.png "Titel") [Kind](Ton/Kan%C3%A4le.md#oben) [weg](/wiki/fehlt) [aussen](https://example.org/wiki/p2)'), ton);
  assert.ok(ton.endsWith('## Anhänge\n\n- [plan (1).png](Dateien/plan%20%281%29%20%282%29.png)\n'), ton);
  assert.equal(textOf(entries, 'Technik/Ton/Kanäle.md'), '# Kanäle\n\n[hoch](../Ton.md) ![b](../Dateien/Plan%20%281%29.png)\n');
});

test('ZIP: gelöschte Dateien werden ausgelassen, ein Fehler bricht ab', async () => {
  const entries = [{ path: 'a/ä.md', date, text: 'Grüezi' }, { path: 'a/b.bin', date, fileId: 'b' }, { path: 'a/weg.bin', date, fileId: 'weg' }];
  const chunks: Uint8Array[] = [];
  for await (const c of zipEntries(entries, async (id) => (id === 'b' ? new Uint8Array([1, 2, 3]) : null))) chunks.push(c);
  const files = unzipSync(Buffer.concat(chunks));
  assert.deepEqual(Object.keys(files), ['a/ä.md', 'a/b.bin']);
  assert.equal(strFromU8(files['a/ä.md']!), 'Grüezi');
  assert.deepEqual([...files['a/b.bin']!], [1, 2, 3]);
  await assert.rejects(async () => {
    for await (const _ of zipEntries(entries, async () => Promise.reject(new Error('DB weg'))));
  }, /DB weg/);
});

describe('Export über die API', { skip: skipDb }, () => {
  let base = '';
  let server: ReturnType<ReturnType<typeof express>['listen']>;
  let tenantId = '';
  const ids: Record<'admin' | 'manager' | 'viewer', string> = { admin: '', manager: '', viewer: '' };

  before(async () => {
    migrateTestDb();
    await prisma.tenant.deleteMany();
    const app = express().use(cookieParser(), express.json());
    app.get('/test/login/:id', async (req, res) => {
      await setSession(res, { uid: req.params.id, tid: tenantId });
      res.json({ ok: true });
    });
    app.use(loadUser, passwordsRouter, wikiRouter, errorHandler);
    server = app.listen(0);
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const other = await prisma.tenant.create({ data: { name: 'Andere', slug: 'andere', planningProvider: 'mock', externalOrgId: 'x' } });
    await prisma.passwordEntry.create({ data: { tenantId: other.id, title: 'Fremd', secret: encryptJson({ password: 'fremd', notes: '' }) } });
    tenantId = (await prisma.tenant.create({ data: { name: 'Test', slug: 'test', planningProvider: 'mock', externalOrgId: 't' } })).id;
    for (const key of ['admin', 'manager', 'viewer'] as const) {
      ids[key] = (await prisma.user.create({ data: { tenantId, externalPersonId: key, name: key, isAdmin: key === 'admin', status: 'active' } })).id;
    }
    const group = (name: string, permissions: object, userId: string) => prisma.group.create({ data: { tenantId, name, permissions, members: { create: { userId } } } });
    await group('Leitung', { passwords: ['view', 'create', 'edit', 'delete', 'settings'], wiki: ['view', 'settings'] }, ids.manager);
    await group('Team', { passwords: ['view'], wiki: ['view'] }, ids.viewer);
    await prisma.passwordEntry.create({ data: { tenantId, title: 'Router', username: 'admin', secret: encryptJson({ password: '=geheim', notes: 'n' }) } });
    await prisma.passwordEntry.create({ data: { tenantId, title: 'Kaputt', secret: 'kein-gültiger-inhalt' } });
    const open = await prisma.wikiSpace.create({ data: { tenantId, name: 'Offen' } });
    const closed = await prisma.wikiSpace.create({ data: { tenantId, name: 'Leitungskreis', groupIds: ['andere-gruppe'] } });
    await prisma.wikiPage.create({ data: { tenantId, spaceId: closed.id, title: 'Vertraulich', content: 'x', updatedBy: 'admin' } });
    await prisma.wikiPage.create({ data: { tenantId, spaceId: open.id, title: 'Seite', content: 'Hallo', updatedBy: 'admin', files: { create: { tenantId, fileName: 'a.pdf', mimeType: 'application/pdf', size: 3, data: new Uint8Array([7, 8, 9]) } } } });
  });
  after(async () => {
    server?.close();
    await prisma.$disconnect();
  });

  const as = async (who: keyof typeof ids, path: string, method = 'GET') => {
    const cookie = (await fetch(`${base}/test/login/${ids[who]}`)).headers.get('set-cookie')!.split(';')[0]!;
    return fetch(`${base}${path}`, { method, headers: { cookie } });
  };

  it('Passwörter exportiert nur ein Administrator, und es steht im Protokoll', async () => {
    assert.equal((await fetch(`${base}/api/passwords/export`, { method: 'POST' })).status, 401);
    assert.equal((await as('viewer', '/api/passwords/export', 'POST')).status, 403);
    assert.equal((await as('manager', '/api/passwords/export', 'POST')).status, 403);
    assert.equal(await prisma.passwordLog.count(), 0);
    const res = await as('admin', '/api/passwords/export', 'POST');
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const body = (await res.json()) as { csv: string; unreadable: string[] };
    assert.ok(body.csv.includes('Router,n,,0,,admin,=geheim,'), body.csv);
    assert.ok(!body.csv.includes('fremd') && !body.csv.includes('Kaputt'));
    assert.deepEqual(body.unreadable, ['Kaputt']);
    const logs = await prisma.passwordLog.findMany({ where: { tenantId } });
    assert.deepEqual(logs.map((l) => [l.action, l.title, l.userName]), [['export', 'Alle Einträge (1)', 'admin']]);
    for (let i = 0; i < 4; i++) assert.equal((await as('admin', '/api/passwords/export', 'POST')).status, 200);
    assert.equal((await as('admin', '/api/passwords/export', 'POST')).status, 429);
  });

  it('das Wiki enthält nur Bereiche, die die Person sieht', async () => {
    assert.equal((await as('viewer', '/api/wiki/export')).status, 403);
    const names = async (who: 'admin' | 'manager') => {
      const res = await as(who, '/api/wiki/export');
      assert.equal(res.headers.get('content-type'), 'application/zip');
      return unzipSync(new Uint8Array(await res.arrayBuffer()));
    };
    const manager = await names('manager');
    assert.deepEqual(Object.keys(manager).sort(), ['Offen/Dateien/a.pdf', 'Offen/Seite.md']);
    assert.deepEqual([...manager['Offen/Dateien/a.pdf']!], [7, 8, 9]);
    assert.ok(Object.keys(await names('admin')).includes('Leitungskreis/Vertraulich.md'));
  });
});

import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
// config.ts verlangt diese Werte beim Laden (für die Tests ohne Bedeutung)
process.env.SESSION_SECRET ||= 'test-session-secret-mit-genug-zeichen';
process.env.ENCRYPTION_KEY ||= 'test-encryption-key-mit-genug-zeichen';

const { isSupportedVersion, normalizeHost, responsibleText, toContact, toDetail, toPerson, toSummary } = await import('./churchtoolsMap.js');
const { churchtoolsProvider, probeChurchTools, transport } = await import('./churchtools.js');
const { safeRequest } = await import('../../lib/safeFetch.js');
const { render } = await import('../../lib/template.js');

// ----- Nachgestellte Antworten, Felder gemäss OpenAPI-Beschreibung der ChurchTools-API -----

const person = (firstName: string, lastName: string, icon = 'user') => ({
  title: `${firstName} ${lastName}`,
  domainType: 'person',
  domainIdentifier: '7',
  icon,
  domainAttributes: { firstName, lastName },
});
const calendar = { title: 'Gottesdienste', domainType: 'calendar', domainIdentifier: '2' };

const EVENT = {
  id: 42,
  name: 'Gottesdienst mit Abendmahl',
  description: 'Thema: Hoffnung',
  note: 'Thema: Hoffnung',
  startDate: '2026-12-20T09:00:00Z',
  endDate: '2026-12-20T10:30:00Z',
  isCanceled: false,
  calendar,
  eventServices: [
    { serviceId: 1, serviceName: 'Predigt', name: null, person: person('David', 'Pastor'), isValid: true, isAccepted: true },
    { serviceId: 2, serviceName: 'Ton', name: null, person: person('Ben', 'Techniker'), isValid: true, isAccepted: false },
    { serviceId: 2, serviceName: 'Ton', name: null, person: person('Clara', 'Abgesagt'), isValid: false, isAccepted: false },
    { serviceId: 2, serviceName: 'Ton', name: 'Externe Firma', person: null, isValid: true, isAccepted: true },
    { serviceId: 3, serviceName: 'Kamera', name: null, person: null, isValid: true, isAccepted: false },
    { serviceId: 3, serviceName: 'Kamera', name: null, person: person('Verborgene', 'Person', 'user-shield'), isValid: true, isAccepted: true },
  ],
};
const SERVICES = [
  { id: 1, name: 'Predigt', serviceGroupId: 10 },
  { id: 2, name: 'Ton', serviceGroupId: 11 },
  { id: 3, name: 'Kamera', serviceGroupId: 11 },
];
const GROUPS = [
  { id: 10, name: 'Verkündigung' },
  { id: 11, name: 'Technik' },
];
const AGENDA = {
  items: [
    {
      id: 3,
      type: 'song' as const,
      title: '',
      note: '',
      duration: 300,
      position: 2,
      start: '2026-12-20T09:00:00Z',
      startTimes: { '42': '2026-12-20T09:00:00Z' },
      serviceGroupNotes: [{ serviceGroupId: 11, note: 'Kamera 2' }],
      song: { title: 'Stille Nacht', arrangement: 'Standard', key: 'C', bpm: 80, category: 'Weihnachten' },
    },
    {
      id: 1,
      type: 'text' as const,
      title: 'Livestream Start',
      note: '',
      duration: 600,
      position: 0,
      isBeforeEvent: true,
      start: '2026-12-20T08:50:00Z',
      startTimes: { '42': '2026-12-20T08:50:00Z' },
      serviceGroupNotes: [{ serviceGroupId: 11, note: 'Vorspann' }],
    },
    { id: 2, type: 'header' as const, title: 'Beginn', duration: 0, calculatedDuration: 2100, position: 1, start: '2026-12-20T09:00:00Z', startTimes: { '42': '2026-12-20T09:00:00Z' } },
    { id: 4, type: 'text' as const, title: 'Nur im zweiten Gottesdienst', duration: 60, position: 3, start: '2026-12-20T09:05:00Z', startTimes: { '42': null, '43': '2026-12-20T11:05:00Z' } },
    {
      id: 5,
      type: 'text' as const,
      title: 'Predigt',
      note: 'Römer 15,13',
      duration: 1800,
      position: 4,
      start: '2026-12-20T09:05:00Z',
      startTimes: { '42': '2026-12-20T09:05:00Z' },
      responsible: { text: '[Predigt], [Übersetzung]?', persons: [{ service: '[Predigt]', accepted: true, person: person('David', 'Pastor') }, { service: '[Übersetzung]?', person: null }] },
    },
  ],
};

// ----- Umwandlung -----

test('Event wird zu einem Plan', () => {
  assert.deepEqual(toSummary(EVENT), { id: '42', title: 'Gottesdienst mit Abendmahl', sourceName: 'Gottesdienste', startsAt: '2026-12-20T09:00:00Z' });
  assert.equal(toSummary({ ...EVENT, name: ' ' }).title, 'Gottesdienste');
  assert.equal(toSummary({ ...EVENT, calendar: null }).sourceName, undefined);
});

test('Ablaufpunkte: Reihenfolge, Zeiten und ausgeblendete Punkte', () => {
  const { items } = toDetail(EVENT, AGENDA, SERVICES, GROUPS);
  assert.deepEqual(
    items.map((i) => [i.title, i.startsAt, i.lengthSec]),
    [
      ['Livestream Start', '2026-12-20T08:50:00Z', 600],
      ['Beginn', '2026-12-20T09:00:00Z', 2100],
      ['Stille Nacht', '2026-12-20T09:00:00Z', 300],
      ['Predigt', '2026-12-20T09:05:00Z', 1800],
    ],
  );
});

test('Dienste, Dienstgruppen und Notizen stehen als Variablen bereit', () => {
  const { variables } = toDetail(EVENT, AGENDA, SERVICES, GROUPS);
  // Ohne Absagen, offene Dienste und verborgene Personen
  assert.deepEqual(variables.people, { Predigt: ['David Pastor'], Ton: ['Ben Techniker', 'Externe Firma'] });
  assert.deepEqual(variables.teams, { Verkündigung: ['David Pastor'], Technik: ['Ben Techniker', 'Externe Firma'] });
  assert.deepEqual(variables.notes, { Technik: 'Vorspann\nKamera 2', Beschreibung: 'Thema: Hoffnung' });

  const t = (tpl: string) => render(tpl, variables, { timeZone: 'Europe/Zurich' });
  assert.equal(t('{{event.title}} | {{event.date | date:"dd.MM.yyyy HH:mm"}}'), 'Gottesdienst mit Abendmahl | 20.12.2026 10:00');
  assert.equal(t('{{people.Predigt | default:"-"}} / {{people.Moderation | default:"-"}}'), 'David Pastor / -');
  assert.equal(t('{{items.Predigt.description}} ({{items.Predigt.responsible}})'), 'Römer 15,13 (David Pastor)');
  assert.equal(t('{{items["Stille Nacht"].song.key}}{{items["Stille Nacht"].notes.Technik}}'), 'CKamera 2');
  assert.equal(t('{{series.artwork}}{{event.seriesTitle}}'), '');
  assert.equal(t('{{serviceType.name}}, {{notes.Beschreibung}}'), 'Gottesdienste, Thema: Hoffnung');
});

test('Event ohne Ablaufplan, Dienste und Stammdaten', () => {
  const d = toDetail({ id: 1, name: 'Gebet', startDate: '2026-12-21T18:00:00Z' }, null, [], []);
  assert.deepEqual(d.items, []);
  assert.deepEqual(d.variables.people, {});
  assert.equal(d.startsAt, '2026-12-21T18:00:00Z');
  // Leere startTimes kommen als Liste statt als Objekt
  const withItem = toDetail(EVENT, { items: [{ id: 1, title: 'A', start: '2026-12-20T09:00:00Z', startTimes: [] }] }, [], []);
  assert.equal(withItem.items[0].startsAt, '2026-12-20T09:00:00Z');
});

test('Verantwortliche: Platzhalter werden durch Namen ersetzt', () => {
  assert.equal(responsibleText({ text: 'Begrüssung durch [Moderation]', persons: [{ service: '[Moderation]', person: person('Anna', 'Admin') }] }), 'Begrüssung durch Anna Admin');
  assert.equal(responsibleText({ text: '[Band]?', persons: [{ service: '[Band]?', person: null }] }), '');
  assert.equal(responsibleText(null), '');
});

test('Person', () => {
  assert.deepEqual(toPerson({ id: 5, firstName: 'Anna', lastName: 'Admin', email: 'anna@example.org', imageUrl: null }), {
    externalId: '5',
    name: 'Anna Admin',
    email: 'anna@example.org',
    avatarUrl: undefined,
  });
});

test('Adresse einer Person', () => {
  assert.deepEqual(toContact({ id: 5, firstName: 'Anna', lastName: 'Admin', email: '', street: 'Weg 3', zip: '8000', city: ' Zürich ', country: null, phonePrivate: '044 123 45 67', mobile: '' }), {
    name: 'Anna Admin',
    email: undefined,
    phone: '044 123 45 67',
    address: 'Weg 3',
    zip: '8000',
    city: 'Zürich',
    country: undefined,
  });
});

// ----- Adresse und Version -----

test('Adresse eines ChurchTools', () => {
  for (const input of ['gemeinde', 'gemeinde.church.tools', ' https://Gemeinde.church.tools/?q=home#x ', 'http://gemeinde.church.tools']) {
    assert.equal(normalizeHost(input), 'gemeinde.church.tools', input);
  }
  assert.equal(normalizeHost('https://ct.meine-gemeinde.ch/events'), 'ct.meine-gemeinde.ch');
  for (const input of ['', '  ', '127.0.0.1', 'https://127.1/', 'http://[::1]/', '2130706433', 'https://user:pw@gemeinde.church.tools', 'gemeinde.church.tools:8443', 'ftp://gemeinde.church.tools', 'a b']) {
    assert.equal(normalizeHost(input), null, input);
  }
});

test('Mindestversion', () => {
  assert.equal(isSupportedVersion('3.135.0'), true);
  assert.equal(isSupportedVersion('3.140.0'), true);
  assert.equal(isSupportedVersion('4.0.0'), true);
  assert.equal(isSupportedVersion('3.99.9'), false);
  assert.equal(isSupportedVersion(undefined), false);
});

// ----- API-Client mit nachgestelltem Server -----

type Reply = { status?: number; body?: unknown; headers?: Record<string, string> };
const calls: { url: URL; method: string; auth?: string; body?: string }[] = [];

function serve(handler: (url: URL, call: { auth?: string; body?: string }) => Reply) {
  transport.request = async (input, opts) => {
    const url = new URL(String(input));
    const call = { url, method: opts.method ?? 'GET', auth: opts.headers?.Authorization, body: opts.body };
    calls.push(call);
    const r = handler(url, call);
    return { status: r.status ?? 200, headers: r.headers ?? {}, data: Buffer.from(JSON.stringify(r.body ?? {})), truncated: false };
  };
}

afterEach(() => {
  transport.request = safeRequest;
  calls.length = 0;
});

const BASE = 'https://gemeinde.church.tools';
const APP = { clientId: 'client', clientSecret: 'geheim', baseUrl: BASE };
const client = (latest?: () => Promise<{ accessToken: string } | null>) => churchtoolsProvider.createClient({ accessToken: 'alt', baseUrl: BASE }, latest);

test('Anmeldung: Adresse, Scope und PKCE', () => {
  const url = new URL(churchtoolsProvider.getAuthorizeUrl('st', 'https://kahal.example/auth/churchtools/callback', APP, 'challenge'));
  assert.equal(url.origin + url.pathname, `${BASE}/oauth/authorize`);
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    client_id: 'client',
    redirect_uri: 'https://kahal.example/auth/churchtools/callback',
    response_type: 'code',
    scope: 'api',
    state: 'st',
    code_challenge: 'challenge',
    code_challenge_method: 'S256',
  });
  assert.ok(!url.href.includes('geheim'));
});

test('Code und Refresh-Token tauschen', async () => {
  serve(() => ({ body: { token_type: 'Bearer', expires_in: 3600, access_token: 'a1', refresh_token: 'r1' } }));
  const tokens = await churchtoolsProvider.exchangeCode('code', 'https://x/cb', APP, 'verifier');
  assert.equal(tokens.accessToken, 'a1');
  assert.equal(tokens.refreshToken, 'r1');
  assert.equal(tokens.baseUrl, BASE);
  assert.ok(tokens.expiresAt! > Date.now() + 3000_000 && tokens.expiresAt! < Date.now() + 3600_000);
  const sent = new URLSearchParams(calls[0].body);
  assert.equal(calls[0].url.href, `${BASE}/oauth/access_token`);
  assert.deepEqual([sent.get('grant_type'), sent.get('client_secret'), sent.get('code_verifier')], ['authorization_code', 'geheim', 'verifier']);

  await churchtoolsProvider.refresh(tokens, APP);
  assert.equal(new URLSearchParams(calls[1].body).get('refresh_token'), 'r1');

  serve(() => ({ status: 400, body: { error: 'invalid_grant', error_description: 'x' } }));
  await assert.rejects(churchtoolsProvider.refresh(tokens, APP), { status: 401, code: 'reauth' });
  await assert.rejects(churchtoolsProvider.refresh(tokens, null), { status: 401, code: 'reauth' });
  serve(() => ({ status: 401, body: { error: 'invalid_client' } }));
  await assert.rejects(churchtoolsProvider.exchangeCode('c', 'r', APP), /Zugangsdaten/);
});

const INFO = { build: '32971', version: '3.140.0', siteName: 'Testgemeinde' };

test('Identität: Gemeinde und Person', async () => {
  serve((url) => {
    if (url.pathname === '/api/info') return { body: INFO };
    if (url.pathname === '/api/config') return { body: { timezone: 'Europe/Berlin', site_url: BASE, site_logo: 'javascript:alert(1)' } };
    return { body: { data: { id: 5, firstName: 'Anna', lastName: 'Admin', email: 'anna@example.org' } } };
  });
  const id = await client().getIdentity();
  assert.deepEqual(id.org, { externalId: 'gemeinde.church.tools', name: 'Testgemeinde', timeZone: 'Europe/Berlin', avatarUrl: undefined });
  assert.equal(id.person.externalId, '5');
  // Das Token geht nur an die geschützten Endpunkte
  assert.deepEqual(calls.filter((c) => c.auth).map((c) => c.url.pathname), ['/api/whoami']);

  serve((url) => (url.pathname === '/api/whoami' ? { body: { data: { id: -1, lastName: 'Anonymous' } } } : { body: INFO }));
  await assert.rejects(client().getIdentity(), { status: 401 });
});

test('Events: Zeitraum, Kalender, Absagen und Sortierung', async () => {
  const ev = (id: number, startDate: string, over = {}) => ({ ...EVENT, id, startDate, ...over });
  serve(() => ({
    body: {
      data: [
        ev(3, '2026-12-27T09:00:00Z'),
        ev(1, '2026-12-20T09:00:00Z'),
        ev(2, '2026-12-20T17:00:00Z', { calendar: { ...calendar, domainIdentifier: '9' } }),
        ev(4, '2026-12-21T09:00:00Z', { isCanceled: true }),
        ev(5, '2026-12-19T09:00:00Z'),
      ],
    },
  }));
  const range = { from: new Date('2026-12-20T00:00:00Z'), to: new Date('2026-12-28T00:00:00Z') };
  assert.deepEqual((await client().listEvents(range)).map((e) => e.id), ['1', '2', '3']);
  assert.equal(calls[0].url.search, '?from=2026-12-19&to=2026-12-30');
  assert.equal(calls[0].auth, 'Bearer alt');
  assert.deepEqual((await client().listEvents({ ...range, sourceIds: ['2'], order: 'desc' })).map((e) => e.id), ['3', '1']);

  // Lange Zeiträume in Teilen, ohne Doppelte
  calls.length = 0;
  const all = await client().listEvents({ from: new Date('2023-01-01'), to: new Date('2026-12-31'), limit: 3000 });
  assert.equal(calls.length, 4);
  assert.equal(all.length, 4);
});

test('Event ohne Ablaufplan (404) und ohne Recht auf Stammdaten (403)', async () => {
  serve((url) => {
    if (url.pathname === '/api/events/42') return { body: { data: EVENT } };
    return { status: url.pathname.startsWith('/api/events/') ? 404 : 403, body: { message: 'x' } };
  });
  const d = await client().getEvent('42');
  assert.deepEqual(d.items, []);
  assert.deepEqual(d.variables.people, { Predigt: ['David Pastor'], Ton: ['Ben Techniker', 'Externe Firma'] });
  assert.deepEqual(d.variables.teams, {});
  await assert.rejects(client().getEvent('99'), { status: 404 });
  await assert.rejects(client().getEvent('../persons/1'), { status: 400 });
});

test('Dienste und Dienstgruppen werden pro Client nur einmal geladen', async () => {
  serve((url) => ({ body: { data: url.pathname === '/api/services' ? SERVICES : url.pathname === '/api/servicegroups' ? GROUPS : url.pathname.endsWith('/agenda') ? AGENDA : EVENT } }));
  const c = client();
  await c.getEvent('42');
  await c.getEvent('42');
  assert.equal(calls.filter((x) => x.url.pathname === '/api/services').length, 1);
});

test('Inzwischen erneuertes Token wird übernommen, sonst neu anmelden', async () => {
  serve((_url, call) => (call.auth === 'Bearer neu' ? { body: { data: [{ id: 2, name: 'Gottesdienste', type: 'church' }, { id: 3, name: 'Privat', type: 'personal' }] } } : { status: 401 }));
  assert.deepEqual(await client(async () => ({ accessToken: 'neu' })).listEventSources(), [{ id: '2', name: 'Gottesdienste' }]);
  calls.length = 0;
  await assert.rejects(client(async () => ({ accessToken: 'alt' })).listEventSources(), { status: 401, code: 'reauth' });
  assert.equal(calls.length, 1);
});

test('Personensuche nach Name oder E-Mail', async () => {
  serve(() => ({ body: { data: [{ id: 5, firstName: 'Anna', lastName: 'Admin' }] } }));
  assert.equal((await client().searchPeople('anna'))[0].name, 'Anna Admin');
  await client().searchPeople('anna@example.org');
  assert.equal(calls[0].url.searchParams.get('query'), 'anna');
  assert.equal(calls[1].url.searchParams.get('email'), 'anna@example.org');
});

test('Adresse prüfen: Version, Hauptadresse und fremde Server', async () => {
  serve((url) => ({ body: url.pathname === '/api/info' ? INFO : { site_url: BASE, timezone: 'Quatsch/Zone' } }));
  assert.equal((await probeChurchTools('ct.gemeinde.ch')).host, 'gemeinde.church.tools');
  assert.equal((await probeChurchTools('gemeinde')).timeZone, undefined);

  serve(() => ({ body: { ...INFO, version: '3.120.1' } }));
  await assert.rejects(probeChurchTools('gemeinde'), /3\.135/);

  serve((url) => (url.hostname === 'alt.church.tools' ? { status: 301, headers: { location: `${BASE}/api/info` } } : { body: url.pathname === '/api/info' ? INFO : {} }));
  assert.equal((await probeChurchTools('alt')).host, 'gemeinde.church.tools');

  serve(() => ({ body: { hello: 'world' } }));
  await assert.rejects(probeChurchTools('example.com'), /kein ChurchTools/);
  await assert.rejects(probeChurchTools('http://127.0.0.1/'), { status: 400 });
});

test('Weiterleitungen mit Token werden nicht verfolgt', async () => {
  serve(() => ({ status: 302, headers: { location: 'https://boese.example/' } }));
  await assert.rejects(client().listEventSources(), { status: 502 });
  assert.equal(calls.length, 1);
});

test('safeRequest lehnt interne Ziele ab', async () => {
  for (const url of ['http://127.0.0.1/', 'https://[::1]/', 'http://169.254.169.254/', 'https://localhost/']) {
    await assert.rejects(safeRequest(url, { what: 'Test', maxBytes: 1000 }), { status: 400 }, url);
  }
});

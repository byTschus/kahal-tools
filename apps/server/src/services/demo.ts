import type { Prisma } from '@prisma/client';
import type { NextFunction, Request, Response } from 'express';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { encryptJson } from '../lib/crypto.js';
import { HttpError } from '../lib/http.js';
import { tr, type Language } from '../lib/i18n.js';
import { setSession } from '../lib/session.js';
import { DEMO, DEMO_PEOPLE, DEMO_ZONE, demoReadOnly, demoService } from '../providers/planning/demo.js';
import { demoVideoId, demoViewers } from '../providers/streaming/demo.js';
import { isDemo, isLive } from './tenantState.js';

/**
 * Öffentliche Demo: eine Gemeinde mit erfundenen Daten pro Sprache, in der sich alle ohne Konto umsehen können.
 * Alle teilen sich dieselbe Gemeinde, deshalb wird nichts gespeichert: demoGuard() sperrt jeden schreibenden Aufruf,
 * der nicht ausdrücklich erlaubt ist. Die Daten beziehen sich auf heute und werden darum täglich neu angelegt.
 */

/** Erhöhen, wenn sich die Beispieldaten ändern: Sie werden dann beim nächsten Besuch neu angelegt */
const VERSION = 1;
const DAY = 86400_000;
const SESSION_DAYS = 1;

// ----- Schreibschutz -----

/** Erlaubt, weil sie nur Vorschläge berechnen und nichts speichern */
const ALLOWED_POST = new Set(['/api/livestreams/prepare', '/api/podcasts/prepare', '/api/planning/preview']);
/** Lesende Aufrufe, die fremde Adressen laden oder eine Anmeldung bei Google starten */
const BLOCKED_GET = /^\/api\/(material\/image|livestreams\/image)\/?$/;
const STREAMING_LOGIN = /^\/api\/integrations\/streaming\/[^/]+\/(connect|callback)\/?$/;

/** Ob die Demo diesen Aufruf zulässt. Alles Schreibende ist gesperrt, auch was später dazukommt. */
export function demoAllows(method: string, rawPath: string) {
  // Express unterscheidet bei Pfaden nicht zwischen Gross- und Kleinschreibung
  const path = rawPath.toLowerCase();
  // Aus der Demo heraus darf man sich anmelden und abmelden
  if (path.startsWith('/auth/')) return true;
  if (method === 'GET' || method === 'HEAD') return !BLOCKED_GET.test(path) && !STREAMING_LOGIN.test(path);
  if (method === 'PUT') return path === '/api/language';
  return method === 'POST' && ALLOWED_POST.has(path);
}

/** Middleware nach loadUser() */
export function demoGuard(req: Request, res: Response, next: NextFunction) {
  if (!isDemo(req.user?.tenant) || demoAllows(req.method, req.path)) return next();
  const error = demoReadOnly();
  // Diese Adresse öffnet der Browser direkt: zurück in die App statt einer Seite mit JSON
  if (req.method === 'GET' && STREAMING_LOGIN.test(req.path.toLowerCase())) return res.redirect(`/settings/livestream?error=${encodeURIComponent(error.message)}`);
  throw error;
}

// ----- Einstieg -----

/** Meldet den Browser in der Demo an (kurze Sitzung) */
export async function enterDemo(res: Response, language: Language) {
  await setSession(res, await ensureDemo(language), SESSION_DAYS);
}

const pending = new Map<Language, Promise<{ tid: string; uid: string }>>();

/** Legt die Demo-Gemeinde an oder bringt ihre Daten auf den heutigen Stand */
export function ensureDemo(language: Language, now = new Date()) {
  const running = pending.get(language);
  if (running) return running;
  const run = prepare(language, now).finally(() => pending.delete(language));
  pending.set(language, run);
  return run;
}

let queue: Promise<unknown> = Promise.resolve();

/** Beide Sprachen gleichzeitig zu erneuern führt in der Datenbank fast immer zu einem Deadlock */
function oneByOne<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn);
  queue = run.catch(() => undefined);
  return run;
}

/** Konflikte mit Schreibzugriffen von anderswo (z.B. einer zweiten Server-Instanz): die Transaktion ist zurückgerollt, also wiederholen */
async function retryOnConflict<T>(fn: () => Promise<T>, attempts = 5): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (err) {
      if ((err as { code?: string }).code !== 'P2034' || i >= attempts) throw err;
      await new Promise((resolve) => setTimeout(resolve, i * 100 * (1 + Math.random())));
    }
  }
}

async function prepare(language: Language, now: Date) {
  const key = { planningProvider: DEMO, externalOrgId: language };
  const data = { name: language === 'en' ? 'Demo church' : 'Demo-Gemeinde', language, timeZone: DEMO_ZONE, country: 'CH' };
  const tenant =
    (await prisma.tenant.findUnique({ where: { planningProvider_externalOrgId: key } })) ??
    (await prisma.tenant.upsert({ where: { planningProvider_externalOrgId: key }, create: { ...key, ...data, slug: `kahal-demo-${language}` }, update: {} }));
  // Der Betreiber kann die Demo sperren wie jede andere Gemeinde
  if (!isLive(tenant)) throw new HttpError(503, tr('Die Demo ist gerade nicht verfügbar.'));
  const uid = `demo-${language}-${DEMO_PEOPLE[0].externalId}`;
  const stamp = `${VERSION}:${now.toISOString().slice(0, 10)}`;
  const marker = { tenantId_tool: { tenantId: tenant.id, tool: DEMO } };
  const isCurrent = (row: { data: Prisma.JsonValue } | null) => (row?.data as { stamp?: string } | undefined)?.stamp === stamp;
  const refresh = () =>
    prisma.$transaction(
      async (tx) => {
        // Sperrt die Zeile: Mehrere Server-Instanzen legen die Daten nicht gleichzeitig an
        await tx.tenant.update({ where: { id: tenant.id }, data });
        if (isCurrent(await tx.toolSetting.findUnique({ where: marker }))) return;
        await clear(tx, tenant.id);
        await seed(tx, tenant.id, language, now);
        await tx.toolSetting.create({ data: { tenantId: tenant.id, tool: DEMO, data: { stamp } } });
      },
      // ReadCommitted sperrt weniger Zeilen, die anderen Gemeinden gehören
      { timeout: 60_000, maxWait: 15_000, isolationLevel: 'ReadCommitted' },
    );
  if (!isCurrent(await prisma.toolSetting.findUnique({ where: marker }))) await oneByOne(() => retryOnConflict(refresh));
  return { tid: tenant.id, uid };
}

// ----- Beispieldaten -----

type Tx = Prisma.TransactionClient;

/** Reihenfolge: zuerst, was auf anderes verweist */
async function clear(tx: Tx, tenantId: string) {
  const where = { tenantId };
  await tx.passwordLog.deleteMany({ where });
  await tx.passwordEntry.deleteMany({ where });
  await tx.passwordCategory.deleteMany({ where });
  await tx.wikiPage.deleteMany({ where });
  await tx.wikiSpace.deleteMany({ where });
  await tx.rental.deleteMany({ where });
  await tx.customer.deleteMany({ where });
  await tx.defectReport.deleteMany({ where });
  await tx.article.deleteMany({ where });
  await tx.articleGroup.deleteMany({ where });
  await tx.visitorCount.deleteMany({ where });
  await tx.visitorLocation.deleteMany({ where });
  await tx.podcast.deleteMany({ where });
  await tx.livestream.deleteMany({ where });
  await tx.integration.deleteMany({ where });
  await tx.toolSetting.deleteMany({ where });
  await tx.group.deleteMany({ where });
  await tx.user.deleteMany({ where });
}

async function seed(tx: Tx, tenantId: string, language: Language, now: Date) {
  const t = (de: string, en: string) => (language === 'en' ? en : de);
  /** Feste Kennungen: Offene Seiten zeigen nach dem Erneuern weiterhin auf dieselben Einträge */
  const id = (name: string) => `demo-${language}-${name}`;
  const ago = (days: number) => new Date(now.getTime() - days * DAY);
  /** Datum ohne Uhrzeit */
  const day = (offset: number) => new Date(`${new Date(now.getTime() + offset * DAY).toISOString().slice(0, 10)}T00:00:00Z`);
  const [lea, ben, clara, david] = DEMO_PEOPLE;

  // Personen und Gruppen. Lea hat keine E-Mail: An Administratoren gehen Mails, hier soll nie eine hinaus
  await tx.user.createMany({
    data: [lea, ben, clara, david].map((p, i) => ({
      id: id(p.externalId),
      tenantId,
      externalPersonId: p.externalId,
      name: p.name,
      email: i ? p.email : null,
      isAdmin: i === 0,
      planningAuth: i ? null : encryptJson({ accessToken: `demo:${language}` }),
      lastLoginAt: ago(i * 3),
    })),
  });
  const groups = [
    { key: 'tech', name: t('Technik', 'Tech team'), members: [ben, clara], permissions: { livestream: ['view', 'create', 'edit'], podcast: ['view', 'create', 'edit'], material: ['view', 'create', 'edit', 'notify'], wiki: ['view', 'create', 'edit'], passwords: ['view'] } },
    { key: 'welcome', name: t('Begrüssung', 'Welcome team'), members: [david], permissions: { visitors: ['view', 'create'], wiki: ['view'] } },
  ];
  for (const g of groups) {
    await tx.group.create({ data: { id: id(g.key), tenantId, name: g.name, permissions: g.permissions, members: { create: g.members.map((m) => ({ userId: id(m.externalId) })) } } });
  }

  // Verbindungen: erfundener YouTube-Kanal und Speicherplatz, beide ohne Gegenstelle
  await tx.integration.createMany({
    data: [
      { tenantId, kind: 'streaming', provider: DEMO, config: { accountName: t('Demo-Gemeinde', 'Demo church') }, secrets: encryptJson({ accessToken: 'demo' }) },
      { tenantId, kind: 'podcastHost', provider: 'ftp', config: { host: 'ftp.example.org', port: 21, secure: 'explicit', user: 'podcast', path: '/podcast', publicUrl: 'https://example.org/podcast' }, secrets: encryptJson({ password: 'demo' }) },
    ],
  });
  const sermon = t('Predigt', 'Sermon');
  const image = `${config.appUrl}/demo-assets/anker.svg`;
  await tx.toolSetting.createMany({
    data: [
      { tenantId, tool: 'livestream', data: { streamKeyId: 'demo-key', playlistId: 'demo-playlist' } },
      { tenantId, tool: 'podcast', data: { scriptureTemplate: `{{items.${sermon}.description}}`, feed: { title: t('Predigten der Demo-Gemeinde', 'Sermons of the demo church'), language, imageUrl: image, websiteUrl: 'https://example.org' } } },
      { tenantId, tool: 'material', data: { reportToken: `demo-${language}-defekt` } },
      // IBAN aus den Beispielen des Schweizer Standards
      { tenantId, tool: 'rental', data: { sender: { name: t('Demo-Gemeinde', 'Demo church'), address: 'Beispielweg 1', zip: '8000', city: 'Zürich', country: 'CH' }, iban: 'CH9300762011623852957' } },
      { tenantId, tool: 'visitors', data: { livestreamEnabled: true } },
    ],
  });

  // Livestreams (wie im erfundenen Kanal) und die Podcasts daraus. Der letzte Gottesdienst ist noch frei zum Ausprobieren
  const services = Array.from({ length: 31 }, (_, i) => demoService(-i, language, now));
  await tx.livestream.createMany({
    data: services.slice(0, 13).map((s, i) => ({
      tenantId,
      provider: DEMO,
      externalId: demoVideoId(s),
      planId: s.planId,
      planTitle: s.title,
      title: `${s.title} | ${s.series}`,
      scheduledStart: new Date(s.date.getTime() - 5 * 60_000),
      status: i ? 'completed' : 'upcoming',
      peakConcurrent: i ? demoViewers(s) : null,
      viewCount: i ? demoViewers(s) * 3 : null,
    })),
  });
  await tx.podcast.createMany({
    data: services.slice(2, 13).map((s, i) => ({
      id: id(`podcast-${i}`),
      tenantId,
      sourceProvider: DEMO,
      sourceVideoId: demoVideoId(s),
      planId: s.planId,
      planTitle: s.title,
      title: s.title,
      speaker: s.speaker,
      scripture: s.scripture,
      description: t('Beispiel aus der Demo: Statt der Predigt ist nur ein kurzer Klang zu hören.', 'Example from the demo: you will hear a short sound instead of the sermon.'),
      imageUrl: s.artwork,
      startSec: 1800,
      endSec: 3900,
      durationSec: 2100,
      fileName: `demo-${i}.mp3`,
      fileSize: 25_200_000,
      audioUrl: `${config.appUrl}/demo-assets/klang.wav`,
      status: 'published',
      progress: 100,
      publishedAt: new Date(s.date.getTime() + 4 * 3600_000),
      createdAt: new Date(s.date.getTime() + 3 * 3600_000),
    })),
  });

  // Besucherzahlen über gut ein halbes Jahr
  const places = [
    { id: id('hall'), name: t('Saal', 'Main hall'), base: 118, swing: 22 },
    { id: id('kids'), name: t('Kinderprogramm', 'Kids programme'), base: 24, swing: 7 },
  ];
  await tx.visitorLocation.createMany({ data: places.map((p, sortOrder) => ({ id: p.id, tenantId, name: p.name, sortOrder })) });
  const counted = services.slice(1);
  await tx.visitorCount.createMany({
    data: counted.map((s, i) => ({
      id: id(`count-${i}`),
      tenantId,
      planId: s.planId,
      eventTitle: s.title,
      eventDate: s.date,
      livestreamEnabled: true,
      livestreamMode: 'concurrent',
      livestreamVideoId: demoVideoId(s),
      livestreamCount: demoViewers(s),
    })),
  });
  await tx.visitorCountValue.createMany({
    data: counted.flatMap((s, i) => {
      const week = Math.floor(s.date.getTime() / DAY / 7);
      return places.map((p, n) => ({ countId: id(`count-${i}`), locationId: p.id, value: Math.round(p.base + p.swing * Math.sin(week / 5 + n) + ((week * 7 + n * 3) % 9) - 4) }));
    }),
  });

  // Material mit Käufen, Baugruppe und Defekten
  const audio = 'Audio';
  const video = 'Video';
  const light = t('Licht', 'Lighting');
  const mics = t('Mikrofone', 'Microphones');
  await tx.articleGroup.create({ data: { id: id('stage'), tenantId, name: t('Bühnenkoffer', 'Stage case'), category: audio, description: t('Alles für kleine Anlässe ausserhalb des Saals.', 'Everything needed for small events outside the main hall.') } });
  const articles: { key: string; name: string; brand?: string; model?: string; category: string; subcategory?: string; quantity: number; price: number; years: number; status?: string; group?: boolean; rentalPrice?: number }[] = [
    { key: 'mixer', name: t('Mischpult Saal', 'Main hall mixer'), brand: 'Behringer', model: 'X32', category: audio, subcategory: t('Mischpulte', 'Mixers'), quantity: 1, price: 1990, years: 4 },
    { key: 'handheld', name: t('Funkmikrofon Hand', 'Handheld wireless microphone'), brand: 'Sennheiser', model: 'EW 100', category: audio, subcategory: mics, quantity: 4, price: 590, years: 3, status: 'defect' },
    { key: 'headset', name: t('Kopfbügelmikrofon', 'Headset microphone'), category: audio, subcategory: mics, quantity: 2, price: 340, years: 2 },
    { key: 'sm58', name: t('Gesangsmikrofon', 'Vocal microphone'), brand: 'Shure', model: 'SM58', category: audio, subcategory: mics, quantity: 6, price: 109, years: 6, group: true },
    { key: 'speaker', name: t('Aktivlautsprecher', 'Active speaker'), brand: 'RCF', model: 'ART 712-A', category: audio, subcategory: t('Lautsprecher', 'Speakers'), quantity: 2, price: 649, years: 5, rentalPrice: 35 },
    { key: 'smallmixer', name: t('Kleinmischpult', 'Compact mixer'), brand: 'Yamaha', model: 'MG10XU', category: audio, subcategory: t('Mischpulte', 'Mixers'), quantity: 1, price: 249, years: 5, group: true, rentalPrice: 20 },
    { key: 'xlr', name: t('XLR-Kabel 10 m', 'XLR cable 10 m'), category: audio, subcategory: t('Kabel', 'Cables'), quantity: 24, price: 19, years: 3 },
    { key: 'camera', name: t('Kamera Livestream', 'Livestream camera'), brand: 'Sony', model: 'ZV-E10', category: video, subcategory: t('Kameras', 'Cameras'), quantity: 2, price: 790, years: 2 },
    { key: 'switcher', name: t('Bildmischer', 'Video switcher'), brand: 'Blackmagic Design', model: 'ATEM Mini Pro', category: video, quantity: 1, price: 349, years: 3 },
    { key: 'projector', name: 'Beamer', brand: 'Epson', model: 'EB-L200F', category: video, quantity: 1, price: 1890, years: 4, rentalPrice: 80 },
    { key: 'par', name: t('LED-Scheinwerfer', 'LED par light'), category: light, quantity: 8, price: 129, years: 4, status: 'repair', rentalPrice: 8 },
    { key: 'desk', name: t('Lichtpult', 'Lighting desk'), category: light, quantity: 1, price: 420, years: 4 },
  ];
  if (language === 'en') articles.find((a) => a.key === 'projector')!.name = 'Projector';
  for (const [i, a] of articles.entries()) {
    await tx.article.create({
      data: {
        id: id(a.key),
        tenantId,
        name: a.name,
        brand: a.brand,
        model: a.model,
        category: a.category,
        subcategory: a.subcategory,
        quantity: a.quantity,
        status: a.status ?? 'ok',
        inventoryNumber: `T-${String(i + 1).padStart(3, '0')}`,
        rentalPrice: a.rentalPrice,
        groupId: a.group ? id('stage') : null,
        purchases: { create: [{ tenantId, date: day(-a.years * 365 - i * 11), quantity: a.quantity, price: a.price }] },
      },
    });
  }
  await tx.defectReport.createMany({
    data: [
      { id: id('report-1'), tenantId, articleId: id('handheld'), reporterName: 'Clara Muster', description: t('Mikrofon 2 knackt, sobald man es bewegt. Mit neuen Batterien ist es gleich.', 'Microphone 2 crackles as soon as you move it. New batteries make no difference.'), createdAt: ago(2) },
      { id: id('report-2'), tenantId, articleId: id('par'), reporterName: 'Ben Beispiel', description: t('Der Scheinwerfer links vorne flackert bei Rot.', 'The front left light flickers on red.'), status: 'in_progress', note: t('Zur Reparatur gebracht.', 'Taken in for repair.'), createdAt: ago(9) },
      { id: id('report-3'), tenantId, articleId: id('projector'), reporterName: 'David Beispiel', description: t('Filteranzeige leuchtet.', 'The filter light is on.'), status: 'resolved', note: t('Filter gereinigt.', 'Filter cleaned.'), resolvedAt: ago(30), createdAt: ago(33) },
    ],
  });

  // Vermietungen
  await tx.customer.createMany({
    data: [
      { id: id('customer-1'), tenantId, name: t('Turnverein Beispiel', 'Example sports club'), contact: 'Nina Muster', address: 'Hallenweg 4', zip: '8000', city: 'Zürich', email: 'nina@example.org' },
      { id: id('customer-2'), tenantId, name: 'Peter Beispiel', address: 'Seeweg 12', zip: '8000', city: 'Zürich', email: 'peter@example.org' },
    ],
  });
  const speakers = { articleId: id('speaker'), name: t('Aktivlautsprecher', 'Active speaker'), quantity: 2, unitPrice: 35 };
  const projector = { articleId: id('projector'), name: t('Beamer', 'Projector'), quantity: 1, unitPrice: 80 };
  const lights = { articleId: id('par'), name: t('LED-Scheinwerfer', 'LED par light'), quantity: 4, unitPrice: 8 };
  const transport = { name: 'Transport', quantity: 1, unitPrice: 50, perDay: false };
  const rentals: { title: string; status: string; customer: number; from: number; to: number; items: Omit<Prisma.RentalItemUncheckedCreateWithoutRentalInput, 'position'>[] }[] = [
    { title: t('Vereinsabend', 'Club evening'), status: 'confirmed', customer: 1, from: 12, to: 13, items: [speakers, lights, transport] },
    { title: t('Hochzeit', 'Wedding'), status: 'offered', customer: 2, from: 26, to: 27, items: [speakers, projector] },
    { title: t('Filmabend im Quartier', 'Neighbourhood film night'), status: 'draft', customer: 2, from: 40, to: 40, items: [projector] },
  ];
  for (const [i, r] of rentals.entries()) {
    await tx.rental.create({
      data: {
        id: id(`rental-${i + 1}`),
        tenantId,
        title: r.title,
        status: r.status,
        customerId: id(`customer-${r.customer}`),
        startDate: day(r.from),
        endDate: day(r.to),
        days: r.to - r.from + 1,
        items: { create: r.items.map((item, position) => ({ ...item, position })) },
      },
    });
  }

  // Wiki
  await tx.wikiSpace.create({ data: { id: id('wiki'), tenantId, name: t('Technik', 'Tech') } });
  const pages: { key: string; parent?: string; title: string; content: string }[] = [
    {
      key: 'sunday',
      title: t('Ablauf am Sonntag', 'Sunday checklist'),
      content: t(
        '## Vor dem Gottesdienst\n\n| Zeit | Aufgabe | Wer |\n| --- | --- | --- |\n| 08:15 | Strom und Mischpult einschalten | Ton |\n| 08:30 | Soundcheck mit der Band | Ton |\n| 09:30 | Kameras ausrichten, Testbild | Bild |\n| 09:55 | Encoder starten | Stream |\n\n> Der Livestream ist schon angelegt: Er entsteht aus dem Gottesdienstplan.\n\n## Danach\n\n- [ ] Encoder stoppen\n- [ ] Batterien der Funkmikrofone laden\n- [ ] Defekte über den QR-Code am Gerät melden',
        '## Before the service\n\n| Time | Task | Who |\n| --- | --- | --- |\n| 08:15 | Switch on power and mixer | Sound |\n| 08:30 | Sound check with the band | Sound |\n| 09:30 | Set up cameras, test picture | Video |\n| 09:55 | Start the encoder | Stream |\n\n> The livestream already exists: it is created from the service plan.\n\n## Afterwards\n\n- [ ] Stop the encoder\n- [ ] Charge the wireless microphone batteries\n- [ ] Report defects using the QR code on the device',
      ),
    },
    {
      key: 'signal',
      title: t('Signalweg Livestream', 'Livestream signal flow'),
      content: t(
        'So kommen Bild und Ton zu YouTube:\n\n```mermaid\nflowchart LR\n  K[Kameras] --> B[Bildmischer]\n  M[Mischpult] --> B\n  B --> E[Encoder]\n  E --> Y[YouTube]\n```\n\nFehlt der Ton im Stream, zuerst am Mischpult den Ausgang zum Bildmischer prüfen.',
        'How picture and sound reach YouTube:\n\n```mermaid\nflowchart LR\n  K[Cameras] --> B[Video switcher]\n  M[Mixer] --> B\n  B --> E[Encoder]\n  E --> Y[YouTube]\n```\n\nIf the stream has no sound, first check the mixer output that feeds the video switcher.',
      ),
    },
    {
      key: 'channels',
      parent: 'signal',
      title: t('Kanalliste Mischpult', 'Mixer channel list'),
      content: t(
        '| Kanal | Quelle |\n| --- | --- |\n| 1–4 | Funkmikrofone |\n| 5–6 | Kopfbügel |\n| 7–12 | Gesang |\n| 13–16 | Band |\n| 31–32 | Zuspielung Computer |',
        '| Channel | Source |\n| --- | --- |\n| 1–4 | Wireless microphones |\n| 5–6 | Headsets |\n| 7–12 | Vocals |\n| 13–16 | Band |\n| 31–32 | Computer playback |',
      ),
    },
  ];
  for (const [position, p] of pages.entries()) {
    await tx.wikiPage.create({
      data: {
        id: id(p.key),
        tenantId,
        spaceId: id('wiki'),
        parentId: p.parent ? id(p.parent) : null,
        title: p.title,
        content: p.content,
        position,
        updatedBy: ben.name,
        editedAt: ago(5 + position),
        revisions: { create: { version: 1, title: p.title, content: p.content, userName: ben.name } },
        articles: p.key === 'channels' ? { create: { articleId: id('mixer') } } : undefined,
      },
    });
  }

  // Passwörter: frei erfunden
  await tx.passwordCategory.createMany({
    data: [
      { id: id('pw-tech'), tenantId, name: t('Technik', 'Tech'), color: 'blue' },
      { id: id('pw-web'), tenantId, name: 'Website', color: 'green', groupIds: [id('tech')] },
    ],
  });
  const secret = (password: string, notes = '') => encryptJson({ password, notes });
  await tx.passwordEntry.createMany({
    data: [
      { id: id('pw-1'), tenantId, categoryId: id('pw-tech'), title: t('WLAN Gäste', 'Guest Wi-Fi'), username: 'gast', secret: secret('Beispiel-Willkommen-2027'), passwordChangedAt: ago(60) },
      { id: id('pw-2'), tenantId, categoryId: id('pw-tech'), title: t('Streaming-Computer', 'Streaming computer'), username: 'technik', secret: secret('Beispiel-Encoder-4711', t('Steht im Technikraum links.', 'In the tech room on the left.')), passwordChangedAt: ago(140) },
      { id: id('pw-3'), tenantId, categoryId: id('pw-web'), title: 'Website', username: 'admin@example.org', url: 'https://example.org', secret: secret('Beispiel-Website-0815'), passwordChangedAt: ago(20) },
    ],
  });
}

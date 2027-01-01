import { tr, type Language } from '../../lib/i18n.js';
import { HttpError, notFound } from '../../lib/http.js';
import { config } from '../../config.js';
import { computeItemTimes } from './pco.js';
import type { PlanningClient, PlanningEventDetail, PlanningProvider } from './types.js';

/**
 * Planungstool der öffentlichen Demo (services/demo.ts): erfundene Gottesdienste, jeden Sonntag um 10 Uhr.
 * Alles ergibt sich aus dem Datum, es gibt keine Verbindung nach aussen. Anmelden kann man sich damit nicht.
 */
export const DEMO = 'demo';
export const DEMO_ZONE = 'Europe/Zurich';

/** Antwort auf alles, was in der Demo etwas ändern würde */
export const demoReadOnly = () => new HttpError(403, tr('Das ist die Demo: Hier wird nichts gespeichert. Mit deiner eigenen Gemeinde funktioniert es.'), 'demo');

const DAY = 86400_000;
type Text = Record<Language, string>;

const SERIES: { key: string; title: Text; parts: { title: Text; scripture: Text }[] }[] = [
  {
    key: 'anker',
    title: { de: 'Fest verankert', en: 'Anchored' },
    parts: [
      { title: { de: 'Hoffnung, die trägt', en: 'A hope that holds' }, scripture: { de: 'Römer 5,1–5', en: 'Romans 5:1–5' } },
      { title: { de: 'Wenn der Sturm kommt', en: 'When the storm comes' }, scripture: { de: 'Markus 4,35–41', en: 'Mark 4:35–41' } },
      { title: { de: 'Ein Anker für die Seele', en: 'An anchor for the soul' }, scripture: { de: 'Hebräer 6,13–20', en: 'Hebrews 6:13–20' } },
      { title: { de: 'Getragen im Alltag', en: 'Carried through the week' }, scripture: { de: 'Jesaja 46,3–4', en: 'Isaiah 46:3–4' } },
    ],
  },
  {
    key: 'weg',
    title: { de: 'Unterwegs mit Jesus', en: 'On the road with Jesus' },
    parts: [
      { title: { de: 'Komm und sieh', en: 'Come and see' }, scripture: { de: 'Johannes 1,35–51', en: 'John 1:35–51' } },
      { title: { de: 'Am Brunnen', en: 'At the well' }, scripture: { de: 'Johannes 4,1–26', en: 'John 4:1–26' } },
      { title: { de: 'Fünf Brote, zwei Fische', en: 'Five loaves, two fish' }, scripture: { de: 'Johannes 6,1–15', en: 'John 6:1–15' } },
      { title: { de: 'Auf dem Weg nach Emmaus', en: 'On the way to Emmaus' }, scripture: { de: 'Lukas 24,13–35', en: 'Luke 24:13–35' } },
    ],
  },
  {
    key: 'psalmen',
    title: { de: 'Psalmen', en: 'Psalms' },
    parts: [
      { title: { de: 'Mein Hirte', en: 'My shepherd' }, scripture: { de: 'Psalm 23', en: 'Psalm 23' } },
      { title: { de: 'Aus der Tiefe', en: 'Out of the depths' }, scripture: { de: 'Psalm 130', en: 'Psalm 130' } },
      { title: { de: 'Von allen Seiten', en: 'On every side' }, scripture: { de: 'Psalm 139', en: 'Psalm 139' } },
      { title: { de: 'Alles, was atmet', en: 'Everything that breathes' }, scripture: { de: 'Psalm 150', en: 'Psalm 150' } },
    ],
  },
  {
    key: 'gemeinsam',
    title: { de: 'Gemeinsam', en: 'Together' },
    parts: [
      { title: { de: 'Ein Leib, viele Glieder', en: 'One body, many parts' }, scripture: { de: '1. Korinther 12,12–27', en: '1 Corinthians 12:12–27' } },
      { title: { de: 'Offene Türen', en: 'Open doors' }, scripture: { de: 'Römer 12,9–13', en: 'Romans 12:9–13' } },
      { title: { de: 'Lasten teilen', en: 'Sharing the load' }, scripture: { de: 'Galater 6,1–5', en: 'Galatians 6:1–5' } },
      { title: { de: 'Salz und Licht', en: 'Salt and light' }, scripture: { de: 'Matthäus 5,13–16', en: 'Matthew 5:13–16' } },
    ],
  },
];

export const DEMO_PEOPLE = [
  { externalId: 'p1', name: 'Lea Muster', email: 'lea@example.org' },
  { externalId: 'p2', name: 'Ben Beispiel', email: 'ben@example.org' },
  { externalId: 'p3', name: 'Clara Muster', email: 'clara@example.org' },
  { externalId: 'p4', name: 'David Beispiel', email: 'david@example.org' },
];
const SPEAKERS = ['David Beispiel', 'Clara Muster', 'David Beispiel'];

/** Sonntag dieses Datums um 10 Uhr in Zürich (Sommer- und Winterzeit) */
function serviceStart(day: string) {
  const noon = new Date(`${day}T12:00:00Z`);
  const offset = Number(new Intl.DateTimeFormat('en-GB', { timeZone: DEMO_ZONE, hour: '2-digit', hourCycle: 'h23' }).format(noon)) - 12;
  return new Date(noon.getTime() - (2 + offset) * 3600_000);
}

/** Der nächste Gottesdienst; am Sonntag selbst bis zu seinem Ende */
export function nextDemoSunday(now = new Date()) {
  const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + ((7 - now.getUTCDay()) % 7)));
  const start = serviceStart(day.toISOString().slice(0, 10));
  return start.getTime() + 2 * 3600_000 > now.getTime() ? start : serviceStart(new Date(day.getTime() + 7 * DAY).toISOString().slice(0, 10));
}

export interface DemoService {
  planId: string;
  date: Date;
  series: string;
  title: string;
  scripture: string;
  speaker: string;
  artwork: string;
}

/** Gottesdienst n Wochen nach (oder mit negativem n vor) dem nächsten */
export function demoService(offset: number, language: Language, now = new Date()): DemoService {
  const next = nextDemoSunday(now);
  const day = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth(), next.getUTCDate()) + offset * 7 * DAY);
  return serviceOn(day.toISOString().slice(0, 10), language);
}

function serviceOn(day: string, language: Language): DemoService {
  const week = Math.floor(Date.parse(`${day}T00:00:00Z`) / (7 * DAY));
  const series = SERIES[Math.floor(week / 4) % SERIES.length];
  const part = series.parts[week % 4];
  return {
    planId: `demo-${day}`,
    date: serviceStart(day),
    series: series.title[language],
    title: part.title[language],
    scripture: part.scripture[language],
    speaker: SPEAKERS[week % SPEAKERS.length],
    artwork: `${config.appUrl}/demo-assets/${series.key}.svg`,
  };
}

function buildEvent(s: DemoService, language: Language): PlanningEventDetail {
  const t = (de: string, en: string) => (language === 'en' ? en : de);
  const sourceName = t('Gottesdienst', 'Sunday service');
  const startsAt = s.date.toISOString();
  const items = computeItemTimes(
    [
      { title: t('Livestream Start', 'Livestream start'), lengthSec: 300, position: 'pre' },
      { title: t('Begrüssung', 'Welcome'), lengthSec: 300, position: 'during' },
      { title: t('Lieder', 'Songs'), lengthSec: 1200, position: 'during' },
      { title: t('Predigt', 'Sermon'), description: s.scripture, lengthSec: 2100, position: 'during' },
      { title: t('Gebet und Segen', 'Prayer and blessing'), lengthSec: 420, position: 'during' },
    ],
    startsAt,
  );
  return {
    id: s.planId,
    title: s.title,
    subtitle: s.series,
    sourceName,
    startsAt,
    items,
    variables: {
      event: { id: s.planId, title: s.title, planTitle: s.title, seriesTitle: s.series, serviceType: sourceName, date: startsAt },
      plan: { title: s.title, series_title: s.series },
      series: { title: s.series, artwork: s.artwork },
      serviceType: { name: sourceName },
      times: { service: startsAt, services: [startsAt], rehearsal: '' },
      people: { Pastor: [s.speaker], Moderation: ['Lea Muster'], Technik: ['Ben Beispiel'] },
      teams: { Technik: ['Ben Beispiel'], Band: ['Clara Muster'] },
      items: Object.fromEntries(items.map((it) => [it.title, { title: it.title, description: it.description ?? '', startsAt: it.startsAt }])),
      notes: {},
    },
  };
}

class DemoClient implements PlanningClient {
  constructor(private language: Language) {}

  private get org() {
    return { externalId: this.language, name: this.language === 'en' ? 'Demo church' : 'Demo-Gemeinde', timeZone: DEMO_ZONE, country: 'CH' };
  }

  async getIdentity() {
    return { org: this.org, person: DEMO_PEOPLE[0] };
  }

  async listEventSources() {
    return [{ id: 'st1', name: this.language === 'en' ? 'Sunday service' : 'Gottesdienst' }];
  }

  async listEvents({ from, to, order = 'asc', limit = 100 }: Parameters<PlanningClient['listEvents']>[0]) {
    const list = Array.from({ length: 40 }, (_, i) => demoService(i - 30, this.language))
      .filter(({ date }) => (!from || date >= from) && (!to || date <= to))
      .map((s) => {
        const { items: _items, variables: _variables, ...summary } = buildEvent(s, this.language);
        return summary;
      });
    if (order === 'desc') list.reverse();
    return list.slice(0, limit);
  }

  async getEvent(id: string) {
    const day = /^demo-(\d{4}-\d{2}-\d{2})$/.exec(id)?.[1];
    if (!day || isNaN(Date.parse(day)) || new Date(day).getUTCDay() !== 0) throw notFound();
    return buildEvent(serviceOn(day, this.language), this.language);
  }

  async searchPeople(query: string) {
    const q = query.toLowerCase();
    return DEMO_PEOPLE.filter((p) => p.name.toLowerCase().includes(q) || p.email.includes(q));
  }

  async getPersonContact(id: string) {
    const person = DEMO_PEOPLE.find((p) => p.externalId === id);
    if (!person) throw notFound();
    return { name: person.name, email: person.email, address: 'Beispielweg 3', zip: '8000', city: 'Zürich', country: 'CH' };
  }

  async getOrgContact() {
    return { name: this.org.name, address: 'Beispielweg 1', zip: '8000', city: 'Zürich', country: 'CH', website: 'https://example.org' };
  }
}

export const demoProvider: PlanningProvider = {
  key: DEMO,
  label: 'Demo',
  sourceLabel: 'Service Types',
  requiresApp: false,
  // Der Login-Link der Demo-Gemeinde führt zur Demo; eine Anmeldung über OAuth gibt es nicht
  getAuthorizeUrl: () => '/demo',
  exchangeCode: async () => {
    throw new HttpError(400, tr('Ungültiger Login-Status'));
  },
  refresh: async (tokens) => tokens,
  createClient: (tokens) => new DemoClient(tokens.accessToken === 'demo:en' ? 'en' : 'de'),
};

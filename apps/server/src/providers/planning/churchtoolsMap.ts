import { tr } from '../../lib/i18n.js';
import type { PlanningContact, PlanningEventDetail, PlanningEventSummary, PlanningItem, PlanningPerson } from './types.js';

/**
 * Umwandlung der ChurchTools-Daten in die gemeinsame Form der Planungstools (ohne Netzwerkzugriff, damit testbar).
 * Grundlage: OpenAPI-Beschreibung der ChurchTools-REST-API (https://<gemeinde>.church.tools/api).
 *
 * ChurchTools         -> hier
 * Kalender            -> Quelle (wie ein "Service Type" in Planning Center)
 * Event               -> Plan
 * Ablaufplan (agenda) -> Items
 * Dienst              -> people["…"], Dienstgruppe -> teams["…"]
 */

/** Verweis auf ein Objekt (Person, Kalender …) */
export interface CtDomainObject {
  title?: string;
  domainType?: string;
  domainIdentifier?: string | null;
  icon?: string | null;
  domainAttributes?: { firstName?: string; lastName?: string } | null;
}

export interface CtEventService {
  serviceId: number;
  serviceName?: string | null;
  /** Freitext-Name, wenn keine Person aus der Datenbank eingeteilt ist */
  name?: string | null;
  person?: CtDomainObject | null;
  /** false = abgelöste oder abgesagte Einteilung */
  isValid?: boolean;
  isAccepted?: boolean;
}

export interface CtEvent {
  id: number;
  name: string;
  description?: string | null;
  /** Veralteter Name von description */
  note?: string | null;
  startDate: string | null;
  endDate?: string | null;
  isCanceled?: boolean;
  calendar?: CtDomainObject | null;
  eventServices?: CtEventService[];
}

export interface CtAgendaItem {
  id: number;
  type?: 'text' | 'song' | 'header';
  title?: string | null;
  note?: string | null;
  duration?: number | null;
  /** Nur bei Überschriften: Summe der Elemente darunter */
  calculatedDuration?: number | null;
  position?: number;
  start?: string | null;
  /** Startzeit pro verknüpftem Event; null = in diesem Event ausgeblendet. Ohne Einträge kommt eine leere Liste. */
  startTimes?: Record<string, string | null> | unknown[] | null;
  responsible?: { text?: string | null; persons?: { service?: string | null; person?: CtDomainObject | null }[] | null } | null;
  serviceGroupNotes?: { serviceGroupId: number; note?: string | null }[] | null;
  song?: { title?: string | null; arrangement?: string | null; key?: string | null; bpm?: number | null; category?: string | null } | null;
}

export interface CtAgenda {
  items?: CtAgendaItem[] | null;
}

export interface CtService {
  id: number;
  name: string;
  serviceGroupId?: number | null;
}

export interface CtServiceGroup {
  id: number;
  name: string;
}

export interface CtPerson {
  id: number;
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
  imageUrl?: string | null;
  street?: string | null;
  addressAddition?: string | null;
  zip?: string | null;
  city?: string | null;
  country?: string | null;
  mobile?: string | null;
  phonePrivate?: string | null;
  phoneWork?: string | null;
}

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const httpUrl = (v: unknown) => (/^https?:\/\//i.test(text(v)) ? text(v) : undefined);

/** Sichtbarer Name einer Person; verborgene Personen (Platzhalter "user-shield") werden nicht genannt */
export function personName(person: CtDomainObject | null | undefined): string {
  if (!person || person.icon === 'user-shield') return '';
  const a = person.domainAttributes;
  return [text(a?.firstName), text(a?.lastName)].filter(Boolean).join(' ') || text(person.title);
}

/** Fügt einen Namen unter einem Schlüssel hinzu (ohne Doppelte) */
function add(map: Record<string, string[]>, key: string, name: string) {
  const list = (map[key] ??= []);
  if (!list.includes(name)) list.push(name);
}

const calendarName = (event: CtEvent) => text(event.calendar?.title);

export function toSummary(event: CtEvent): PlanningEventSummary {
  return {
    id: String(event.id),
    title: text(event.name) || calendarName(event) || tr('Ohne Titel'),
    sourceName: calendarName(event) || undefined,
    startsAt: event.startDate ?? null,
  };
}

/**
 * Verantwortliche eines Ablaufpunkts: "[Predigt]" im Text wird durch die eingeteilten Personen ersetzt,
 * Platzhalter ohne Einteilung fallen weg.
 */
export function responsibleText(responsible: CtAgendaItem['responsible']): string {
  const persons = responsible?.persons ?? [];
  return text(responsible?.text)
    .replace(/\[[^\]]+\]\??/g, (placeholder) => {
      const key = placeholder.replace(/\?$/, '');
      const names = persons
        .filter((p) => text(p.service) === key)
        .map((p) => personName(p.person))
        .filter(Boolean);
      return [...new Set(names)].join(', ');
    })
    .replace(/(\s*,)+/g, ',')
    .replace(/^[\s,]+|[\s,]+$/g, '')
    .replace(/\s{2,}/g, ' ');
}

/** Startzeit im gewünschten Event; undefined = in diesem Event ausgeblendet */
function itemStart(item: CtAgendaItem, eventId: number): string | null | undefined {
  const times = item.startTimes;
  if (times && !Array.isArray(times) && String(eventId) in times) return times[String(eventId)] ?? undefined;
  return item.start ?? null;
}

export function toDetail(event: CtEvent, agenda: CtAgenda | null, services: CtService[], groups: CtServiceGroup[]): PlanningEventDetail {
  const summary = toSummary(event);
  const groupNames = new Map(groups.map((g) => [g.id, text(g.name)]));
  const serviceById = new Map(services.map((s) => [s.id, s]));

  // Eingeteilte Personen nach Dienst und Dienstgruppe (auch erst angefragte, aber keine abgesagten)
  const people: Record<string, string[]> = {};
  const teams: Record<string, string[]> = {};
  for (const es of event.eventServices ?? []) {
    if (es.isValid === false) continue;
    const name = es.person ? personName(es.person) : text(es.name);
    if (!name) continue;
    const service = serviceById.get(es.serviceId);
    add(people, text(es.serviceName) || text(service?.name) || tr('Ohne Dienst'), name);
    const group = service?.serviceGroupId != null ? groupNames.get(service.serviceGroupId) : undefined;
    if (group) add(teams, group, name);
  }

  const description = text(event.description) || text(event.note);
  const groupNotes: Record<string, string[]> = {};
  const items: PlanningItem[] = [];
  const itemsVar: Record<string, unknown> = {};
  const sorted = [...(agenda?.items ?? [])].sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  for (const it of sorted) {
    const startsAt = itemStart(it, event.id);
    if (startsAt === undefined) continue;
    const title = text(it.title) || text(it.song?.title);
    const note = text(it.note);
    const lengthSec = Number(it.duration || it.calculatedDuration || 0);
    items.push({ title, description: note, startsAt, lengthSec });

    const itemNotes: Record<string, string> = {};
    for (const n of it.serviceGroupNotes ?? []) {
      const value = text(n.note);
      if (!value) continue;
      const group = groupNames.get(n.serviceGroupId) || tr('Dienstgruppe {serviceGroupId}', { serviceGroupId: n.serviceGroupId });
      itemNotes[group] = value;
      (groupNotes[group] ??= []).push(value);
    }
    if (!title || Object.hasOwn(itemsVar, title)) continue;
    itemsVar[title] = {
      title,
      description: note,
      type: it.type ?? 'text',
      length: lengthSec,
      startsAt,
      responsible: responsibleText(it.responsible),
      ...(it.song
        ? { song: { title: text(it.song.title), arrangement: text(it.song.arrangement), key: text(it.song.key), bpm: it.song.bpm ?? '', category: text(it.song.category) } }
        : {}),
      notes: itemNotes,
    };
  }

  const start = summary.startsAt;
  return {
    ...summary,
    items,
    variables: {
      event: {
        id: summary.id,
        title: summary.title,
        planTitle: text(event.name),
        // ChurchTools kennt keine Serien; die Felder bleiben leer, damit Vorlagen gleich funktionieren
        seriesTitle: '',
        serviceType: calendarName(event),
        description,
        date: start,
        endDate: event.endDate ?? '',
      },
      plan: { title: text(event.name), description, start, end: event.endDate ?? '' },
      series: { title: '', artwork: '' },
      serviceType: { name: calendarName(event) },
      times: { service: start, services: start ? [start] : [], rehearsal: '' },
      people,
      teams,
      items: itemsVar,
      // Notizen der Dienstgruppen (alle Ablaufpunkte zusammen) und die Beschreibung des Events
      notes: { ...Object.fromEntries(Object.entries(groupNotes).map(([group, list]) => [group, list.join('\n')])), Beschreibung: description },
    },
  };
}

export function toPerson(p: CtPerson): PlanningPerson {
  return {
    externalId: String(p.id),
    name: [text(p.firstName), text(p.lastName)].filter(Boolean).join(' ') || tr('Person {id}', { id: p.id }),
    email: text(p.email) || undefined,
    avatarUrl: httpUrl(p.imageUrl),
  };
}

export function toContact(p: CtPerson): PlanningContact {
  const { name, email } = toPerson(p);
  return {
    name,
    email,
    phone: text(p.mobile) || text(p.phonePrivate) || text(p.phoneWork) || undefined,
    address: [text(p.street), text(p.addressAddition)].filter(Boolean).join(', ') || undefined,
    zip: text(p.zip) || undefined,
    city: text(p.city) || undefined,
    country: text(p.country) || undefined,
  };
}

/** Mindestversion: Seit 3.135 (August 2026) gilt ein OAuth-Token mit Scope "api" auch für die REST-API */
export const MIN_VERSION = '3.135';

export function isSupportedVersion(version: unknown): boolean {
  const [major, minor] = text(version).split('.').map(Number);
  const [minMajor, minMinor] = MIN_VERSION.split('.').map(Number);
  if (!Number.isInteger(major) || !Number.isInteger(minor)) return false;
  return major > minMajor || (major === minMajor && minor >= minMinor);
}

/**
 * Eingegebene Adresse -> Rechnername. Erlaubt "gemeinde", "gemeinde.church.tools" und vollständige Links.
 * null = keine gültige Adresse.
 */
export function normalizeHost(input: string): string | null {
  const raw = input.trim();
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  const full = host.includes('.') ? host : `${host}.church.tools`;
  // Nur Rechnernamen, keine IP-Adressen
  return full.length <= 190 && /^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/.test(full) ? full : null;
}

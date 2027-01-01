import type { NextFunction, Request, Response } from 'express';
import { Reader, type CountryResponse } from 'mmdb-lib';
import { readFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { createRequire } from 'node:module';
import type { Tenant, User } from '@prisma/client';
import { isPrivateAddress } from '../lib/safeFetch.js';
import { isLanguage, setRequestLanguage, withLanguage, type Language } from '../lib/i18n.js';

/**
 * Welche Sprache jemand sieht:
 * - Eigene Wahl (Cookie bzw. gespeichert beim Benutzer) geht immer vor.
 * - Angemeldet: Sprache der Gemeinde, egal wo man sich gerade befindet.
 * - Nicht angemeldet: Deutsch, wenn man die Seite in einem deutschsprachigen Land öffnet, sonst Englisch.
 */
export const LANGUAGE_COOKIE = 'kt_lang';

const GERMAN_COUNTRIES = new Set(['CH', 'DE', 'AT', 'LI']);
const GERMAN_ZONES = new Set(['Europe/Zurich', 'Europe/Berlin', 'Europe/Vienna', 'Europe/Vaduz', 'Europe/Busingen']);

/** Sprache nach Land und Zeitzone des Planungstools. Ohne Angabe zum Land entscheidet die Zeitzone. */
export const detectedTenantLanguage = (t: Pick<Tenant, 'country' | 'timeZone'>): Language =>
  (t.country ? GERMAN_COUNTRIES.has(t.country.toUpperCase()) : GERMAN_ZONES.has(t.timeZone)) ? 'de' : 'en';

export const tenantLanguage = (t: Pick<Tenant, 'language' | 'country' | 'timeZone'>): Language => (isLanguage(t.language) ? t.language : detectedTenantLanguage(t));

export const userLanguage = (u: Pick<User, 'language'>, t: Pick<Tenant, 'language' | 'country' | 'timeZone'>): Language => (isLanguage(u.language) ? u.language : tenantLanguage(t));

/** Die Felder, aus denen sich die Sprache einer Gemeinde ergibt */
export const LANGUAGE_FIELDS = { language: true, country: true, timeZone: true } as const;

let countries: Reader<CountryResponse> | null | undefined;

/** Land einer IP-Adresse aus einer Datenbank auf diesem Server; die Adresse wird nirgends hingeschickt und nicht gespeichert */
export function countryOf(ip: string | undefined): string | null {
  const address = ip?.replace(/^::ffff:/, '') ?? '';
  if (!isIP(address) || isPrivateAddress(address)) return null;
  if (countries === undefined) {
    try {
      countries = new Reader<CountryResponse>(readFileSync(createRequire(import.meta.url).resolve('@ip-location-db/geo-whois-asn-country-mmdb/geo-whois-asn-country.mmdb')));
    } catch (err) {
      console.warn('[sprache] Länder-Datenbank nicht lesbar, es gilt die Sprache des Browsers:', err instanceof Error ? err.message : err);
      countries = null;
    }
  }
  try {
    const hit = countries?.get(address) as { country_code?: string; country?: { iso_code?: string } } | null | undefined;
    return hit?.country_code ?? hit?.country?.iso_code ?? null;
  } catch {
    return null;
  }
}

/** Nach dem Land; ist es unbekannt (z.B. im lokalen Netz), nach der Sprache des Browsers */
export function detectGuestLanguage(ip: string | undefined, acceptLanguage: string | undefined): Language {
  const country = countryOf(ip);
  if (country) return GERMAN_COUNTRIES.has(country) ? 'de' : 'en';
  return /^\s*de\b/i.test(acceptLanguage ?? '') ? 'de' : 'en';
}

/** Ausdrücklich gewählte Sprache, sonst null */
export const chosenLanguage = (req: Request): Language | null => {
  const value: unknown = req.cookies?.[LANGUAGE_COOKIE];
  return isLanguage(value) ? value : null;
};

/** Für diese eine Anfrage verlangte Sprache: ?lang=en (Links für Suchmaschinen) oder die Sprache der geöffneten App */
export const requestedLanguage = (req: Request): Language | null => {
  const value = req.headers['x-language'] ?? req.query.lang;
  return isLanguage(value) ? value : null;
};

export const guestLanguage = (req: Request): Language => chosenLanguage(req) ?? detectGuestLanguage(req.ip, req.headers['accept-language']);

/** Middleware: Sprache der Anfrage. loadUser() passt sie an, sobald die angemeldete Person bekannt ist. */
export function useLanguage(req: Request, _res: Response, next: NextFunction) {
  withLanguage(requestedLanguage(req) ?? guestLanguage(req), () => next());
}

/** Öffentliche Seiten einer Gemeinde (Defekt melden, Podcast-Widget) erscheinen in ihrer Sprache, ausser es wurde eine andere verlangt */
export function usePageLanguage(tenant: Pick<Tenant, 'language' | 'country' | 'timeZone'>, chosen: Language | null) {
  const content = tenantLanguage(tenant);
  setRequestLanguage({ language: chosen ?? content, content });
}

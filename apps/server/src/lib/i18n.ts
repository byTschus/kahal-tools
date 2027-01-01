import { AsyncLocalStorage } from 'node:async_hooks';
import { en } from '../locales/en.js';

/**
 * Sprache der Texte, die der Server erzeugt (Fehlermeldungen, E-Mails, PDF, öffentliche Seiten).
 * Der deutsche Text im Code ist zugleich der Schlüssel, locales/en.ts enthält die Übersetzungen.
 * Die Sprache gilt pro Anfrage bzw. pro Auftrag im Hintergrund, siehe useLanguage() und withLanguage().
 */
export type Language = 'de' | 'en';
export const LANGUAGES = ['de', 'en'] as const;
export const isLanguage = (v: unknown): v is Language => v === 'de' || v === 'en';

interface Context {
  /** Sprache der Person, die den Text liest */
  language: Language;
  /** Sprache der Gemeinde: für Inhalte, die für andere entstehen (z.B. Monatsnamen in Titeln, Standardtexte) */
  content: Language;
}

const storage = new AsyncLocalStorage<Context>();

export const currentLanguage = (): Language => storage.getStore()?.language ?? 'de';
export const contentLanguage = (): Language => storage.getStore()?.content ?? 'de';

/** Führt fn mit dieser Sprache aus (Anfrage, E-Mail an eine Person, Auftrag einer Gemeinde) */
export const withLanguage = <T>(language: Language, fn: () => T, content: Language = language): T => storage.run({ language, content }, fn);

/** Sprache der laufenden Anfrage ändern, sobald bekannt ist, wer angemeldet ist */
export function setRequestLanguage(next: Partial<Context>) {
  const store = storage.getStore();
  if (store) Object.assign(store, next);
}

/** {name} oder mit Einzahl und Mehrzahl: {name|item|items}. Doppelte Klammern ({{…}}) gehören zu den Vorlagen und bleiben stehen. */
const PLACEHOLDER = /(?<!\{)\{(\w+)(?:\|([^{}|]*)\|([^{}|]*))?\}(?!\})/g;

/** Übersetzt einen Text in die Sprache der Anfrage: tr('{n} Artikel', { n }) */
export function tr(key: string, vars?: Record<string, unknown>, language = currentLanguage()): string {
  const text = language === 'en' ? (en[key] ?? key) : key;
  if (!vars) return text;
  return text.replace(PLACEHOLDER, (all, name: string, one?: string, many?: string) => {
    if (!Object.hasOwn(vars, name)) return all;
    const value = vars[name];
    if (one !== undefined) return String(value) === '1' ? one : many!;
    return value === null || value === undefined || value === false ? '' : String(value);
  });
}

/** Markiert einen Text in einer Konstanten als übersetzbar. Übersetzt wird erst bei der Ausgabe mit tr(). */
export const msg = (key: string) => key;

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Übersetzt Texte, die auf Deutsch gespeichert sind (Meldungen des Workers, Ergebnisse der Sicherheitsprüfung).
 * templates: die möglichen Texte mit Platzhaltern. Unbekanntes bleibt, wie es ist.
 */
export function createStoredTranslator(templates: string[]) {
  const patterns = templates
    .filter((key) => key.includes('{'))
    .map((key) => {
      const names: string[] = [];
      const source = key
        .split(/(\{\w+\})/)
        .map((part) => {
          const name = part.match(/^\{(\w+)\}$/)?.[1];
          if (!name) return escapeRegExp(part);
          names.push(name);
          return '([\\s\\S]*?)';
        })
        .join('');
      return { key, names, regexp: new RegExp(`^${source}$`) };
    });
  const exact = new Set(templates);
  return function translate(text: string, depth = 0): string {
    if (currentLanguage() === 'de') return text;
    if (exact.has(text)) return tr(text);
    for (const p of patterns) {
      const m = text.match(p.regexp);
      if (m && depth < 4) return tr(p.key, Object.fromEntries(p.names.map((n, i) => [n, translate(m[i + 1]!, depth + 1)])));
    }
    return text;
  };
}

import { createElement, Fragment, type ReactNode } from 'react';

/**
 * Sprache der Oberfläche. Der deutsche Text im Code ist zugleich der Schlüssel, src/locales/en.ts enthält die Übersetzungen.
 * Die Sprache steht fest, bevor die App geladen wird (siehe main.tsx), und ein Wechsel lädt die Seite neu.
 * Deshalb funktioniert tr() auch in Konstanten ausserhalb von Komponenten.
 */
export type Language = 'de' | 'en';

let language: Language = 'de';
let texts: Record<string, string> = {};

export function setLanguage(next: Language, translations: Record<string, string> = {}) {
  language = next;
  texts = translations;
}

export const getLanguage = () => language;
/** Schreibweise von Datum und Zahlen */
export const locale = () => (language === 'en' ? 'en-GB' : 'de-CH');

/** {name} oder mit Einzahl und Mehrzahl: {name|item|items}. Doppelte Klammern ({{…}}) gehören zu den Vorlagen und bleiben stehen. */
const PLACEHOLDER = /(?<!\{)\{(\w+)(?:\|([^{}|]*)\|([^{}|]*))?\}(?!\})/g;

function parts<T>(key: string, vars: Record<string, T>): (string | T)[] {
  const text = texts[key] ?? key;
  const out: (string | T)[] = [];
  let last = 0;
  for (const m of text.matchAll(PLACEHOLDER)) {
    const name = m[1]!;
    if (!Object.hasOwn(vars, name)) continue;
    out.push(text.slice(last, m.index));
    out.push(m[2] === undefined ? vars[name]! : String(vars[name]) === '1' ? m[2] : m[3]!);
    last = m.index + m[0].length;
  }
  out.push(text.slice(last));
  return out;
}

type Value = string | number | null | undefined | false;

/** Übersetzt einen Text: tr('{n} Artikel', { n }) */
export function tr(key: string, vars?: Record<string, Value>): string {
  if (!vars) return texts[key] ?? key;
  return parts<Value>(key, vars)
    .map((p) => (p === null || p === undefined || p === false ? '' : String(p)))
    .join('');
}

/** Wie tr(), aber die Werte dürfen Elemente sein: rich('Weiter zu {link}', { link: <a>…</a> }) */
export function rich(key: string, vars: Record<string, ReactNode>): ReactNode {
  return createElement(Fragment, null, ...parts<ReactNode>(key, vars));
}

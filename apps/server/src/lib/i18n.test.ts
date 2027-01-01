import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { en } from '../locales/en.js';
import { storedText } from '../services/storedTexts.js';
import { currentLanguage, tr, withLanguage } from './i18n.js';
import { formatDate } from './template.js';

/* Wacht darüber, dass jeder Text in tr() und msg() eine englische Übersetzung mit denselben Platzhaltern hat. */
const SRC = fileURLToPath(new URL('..', import.meta.url));
const keys = new Map<string, string>();

for (const file of readdirSync(SRC, { recursive: true }) as string[]) {
  if (!file.endsWith('.ts') || /\.test\.|locales|lib[\\/]i18n\.ts$/.test(file)) continue;
  const source = ts.createSourceFile(file, readFileSync(join(SRC, file), 'utf8'), ts.ScriptTarget.Latest, true);
  const collect = (node: ts.Expression): void => {
    if (ts.isStringLiteralLike(node)) keys.set(node.text, file);
    else if (ts.isConditionalExpression(node)) [node.whenTrue, node.whenFalse].forEach(collect);
    else assert.ok(!ts.isTemplateExpression(node), `${file}: ${node.getText()} (Platzhalter als {name} schreiben)`);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && /^(tr|msg)$/.test(node.expression.text) && node.arguments[0]) collect(node.arguments[0]);
    ts.forEachChild(node, visit);
  };
  visit(source);
}

const placeholders = (s: string) => [...new Set([...s.matchAll(/(?<!\{)\{(\w+)(?:\|[^{}|]*\|[^{}|]*)?\}(?!\})/g)].map((m) => m[1]))].sort();

test('jeder Text des Servers ist übersetzt, nichts ist übrig', () => {
  assert.ok(keys.size > 400);
  assert.deepEqual([...keys].filter(([key]) => !en[key]).map(([key, file]) => `${file}: ${key}`), []);
  assert.deepEqual(Object.keys(en).filter((key) => !keys.has(key)), []);
  for (const [key, text] of Object.entries(en)) assert.deepEqual(placeholders(text), placeholders(key), key);
});

test('die Sprache gilt pro Anfrage, auch nach Wartezeiten und nebeneinander', async () => {
  const run = (language: 'de' | 'en') =>
    withLanguage(language, async () => {
      await new Promise((done) => setTimeout(done, language === 'de' ? 10 : 5));
      return tr('{what} nicht gefunden', { what: tr('Gemeinde') });
    });
  assert.deepEqual(await Promise.all([run('en'), run('de')]), ['Church not found', 'Gemeinde nicht gefunden']);
  assert.equal(currentLanguage(), 'de');
});

test('Datum in Vorlagen folgt der Sprache der Gemeinde', () => {
  const date = new Date('2027-03-07T10:00:00Z');
  assert.equal(formatDate(date, 'EEEE, d. MMMM', 'Europe/Zurich'), 'Sonntag, 7. März');
  assert.equal(withLanguage('en', () => formatDate(date, 'EEE, d MMMM', 'Europe/Zurich'), 'en'), 'Sun, 7 March');
  // Person auf Englisch, Gemeinde auf Deutsch
  assert.equal(withLanguage('en', () => formatDate(date, 'MMMM', 'Europe/Zurich'), 'de'), 'März');
});

test('auf Deutsch gespeicherte Meldungen werden beim Anzeigen übersetzt', () => {
  assert.equal(storedText('Worker wurde neu gestartet'), 'Worker wurde neu gestartet');
  withLanguage('en', () => {
    assert.equal(storedText('Worker wurde neu gestartet – neuer Versuch folgt'), 'Worker was restarted – will be retried');
    assert.equal(storedText('Bekommt seit 2027-04-01 keine Sicherheitsupdates mehr: Image neu bauen'), 'No longer receives security updates since 2027-04-01: rebuild the image');
    assert.equal(
      storedText('Gruppe „worker“ öffnet tcp Port 22 für das ganze Internet. Der Worker braucht keine eingehenden Verbindungen.'),
      'Group “worker” opens tcp port 22 to the entire internet. The worker does not need any incoming connections.',
    );
    assert.equal(storedText('HTTP Error 403'), 'HTTP Error 403');
  });
});

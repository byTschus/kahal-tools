import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import ts from 'typescript';
import { en } from '../locales/en.js';
import { setLanguage, tr } from './i18n.js';

/*
 * Wacht darüber, dass die Oberfläche vollständig übersetzt ist:
 * Jeder Text in tr() und rich() hat eine englische Übersetzung, und im JSX steht kein Text ausserhalb davon (ausser in <code>).
 */
const SRC = fileURLToPath(new URL('..', import.meta.url));

/** Eigennamen und Technisches, das in jeder Sprache gleich bleibt */
const SAME = /^(GitHub|kahal\.tools|Kahal:?|Node\.js|Planning Center|ChurchTools|qahal|ekklesia|CSV \(Excel\)|JSON|\d+ kbit\/s)$/;

const files = (readdirSync(SRC, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f) && !/\.test\.|locales/.test(f) && !/lib[\\/]i18n\.ts$/.test(f));
const keys = new Map<string, string>();
const loose: string[] = [];

for (const file of files) {
  const source = ts.createSourceFile(file, readFileSync(join(SRC, file), 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const collect = (node: ts.Expression): void => {
    if (ts.isStringLiteralLike(node)) keys.set(node.text, file);
    else if (ts.isConditionalExpression(node)) [node.whenTrue, node.whenFalse].forEach(collect);
    else if (ts.isTemplateExpression(node)) loose.push(`${file}: ${node.getText()} (Platzhalter als {name} schreiben)`);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && /^(tr|rich)$/.test(node.expression.text) && node.arguments[0]) collect(node.arguments[0]);
    if (ts.isJsxText(node) && !(ts.isJsxElement(node.parent) && node.parent.openingElement.tagName.getText() === 'code')) {
      const text = node.text.trim().replace(/\s+/g, ' ');
      if (/\p{L}{2}/u.test(text) && !SAME.test(text)) loose.push(`${file}: ${text}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
}

const placeholders = (s: string) => [...new Set([...s.matchAll(/(?<!\{)\{(\w+)(?:\|[^{}|]*\|[^{}|]*)?\}(?!\})/g)].map((m) => m[1]))].sort();

test('jeder Text der Oberfläche ist übersetzt', () => {
  assert.ok(keys.size > 1000);
  assert.deepEqual([...keys].filter(([key]) => !en[key]).map(([key, file]) => `${file}: ${key}`), []);
});

test('kein Text steht ohne tr() im JSX', () => {
  assert.deepEqual(loose, []);
});

test('keine überflüssigen Übersetzungen', () => {
  assert.deepEqual(Object.keys(en).filter((key) => !keys.has(key)), []);
});

test('Übersetzungen haben dieselben Platzhalter', () => {
  for (const [key, text] of Object.entries(en)) assert.deepEqual(placeholders(text), placeholders(key), key);
});

test('tr() setzt Werte, Einzahl und Mehrzahl ein und lässt Vorlagen stehen', () => {
  assert.equal(tr('{n} {n|Tag|Tage}', { n: 1 }), '1 Tag');
  assert.equal(tr('{n} {n|Tag|Tage}', { n: 0 }), '0 Tage');
  assert.equal(tr('Wert {{event.title}} {x}', { x: false }), 'Wert {{event.title}} ');
  setLanguage('en', en);
  assert.equal(tr('{n} {n|Tag|Tage}', { n: 2 }), '2 days');
  assert.equal(tr('Löschen'), 'Delete');
  setLanguage('de');
  assert.equal(tr('Löschen'), 'Löschen');
});

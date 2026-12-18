import assert from 'node:assert/strict';
import { test } from 'node:test';
import { publicContent } from './SharedWikiPage.js';

test('Öffentliche Ansicht: Dateien über den Link der Seite, Wiki-Links als Text', () => {
  const md = '![Schema](/api/wiki/files/abc_1) [Plan](/api/wiki/files/x2)\n\nSiehe [Mischpult](/wiki/cm123) und [extern](https://example.org).';
  const out = publicContent(md, 'TOKEN');
  assert.match(out, /!\[Schema\]\(\/api\/public\/wiki\/TOKEN\/files\/abc_1\)/);
  assert.match(out, /\[Plan\]\(\/api\/public\/wiki\/TOKEN\/files\/x2\)/);
  assert.match(out, /Siehe Mischpult und \[extern\]\(https:\/\/example\.org\)\./);
  assert.doesNotMatch(out, /\/api\/wiki\/files|\/wiki\/cm123/);
});

test('Wiki-Links werden auch mit Leerzeichen, spitzen Klammern oder voller Adresse zu Text', () => {
  const md = '[A]( /wiki/x) [B](</wiki/y>) [C](https://tools.example.ch/wiki/z "Titel") [D](https://example.org/wikipedia)';
  assert.equal(publicContent(md, 'T'), 'A B C [D](https://example.org/wikipedia)');
});


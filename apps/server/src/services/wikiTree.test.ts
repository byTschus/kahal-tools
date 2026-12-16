import assert from 'node:assert/strict';
import { test } from 'node:test';
import { plainText, searchPage, searchTerms, subtreeIds } from './wikiTree.js';

test('Unterseiten werden über alle Ebenen gefunden, Kreise brechen ab', () => {
  const pages = [
    { id: 'a', parentId: null },
    { id: 'b', parentId: 'a' },
    { id: 'c', parentId: 'b' },
    { id: 'd', parentId: null },
  ];
  assert.deepEqual(subtreeIds(pages, 'a'), ['a', 'b', 'c']);
  assert.deepEqual(subtreeIds([{ id: 'a', parentId: 'b' }, { id: 'b', parentId: 'a' }], 'a'), ['a', 'b']);
});

test('Markdown wird für Suchtreffer lesbar', () => {
  assert.equal(plainText('# Titel\n\n- [x] **Pult** [an](https://x.ch)\n\n| A | B |\n| --- | :-: |\n| 1 | 2 |'), 'Titel Pult an A B 1 2');
  assert.equal(plainText('snake\\_case 1 &lt; 2'), 'snake_case 1 < 2');
});

test('Suche: alle Wörter nötig, Titel zählt mehr', () => {
  const page = { title: 'Mischpult M32', content: 'Zuerst **Strom** einschalten, dann die Stagebox.' };
  assert.equal(searchPage(page, searchTerms('strom beamer')), null);
  const title = searchPage(page, searchTerms('M32'))!;
  const text = searchPage(page, searchTerms('stagebox'))!;
  assert.ok(title.score > text.score);
  assert.match(text.snippet, /Strom einschalten/);
});

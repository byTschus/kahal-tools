import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fitsEditor, isSafeLink, parseMarkdown, toMarkdown } from './markdown.js';

const roundTrip = (text: string) => toMarkdown(parseMarkdown(text));

/** Schon sauber geschriebenes Markdown kommt unverändert zurück */
const UNCHANGED: Record<string, string> = {
  Titel: '# Titel\n\nText **fett** *kursiv* ~~weg~~ `code`\n\n## Zwei',
  Links: '[extern](https://example.org) und [Seite](/wiki/abc)',
  Listen: '- a\n- b\n  - c\n\n1. x\n2. y',
  'Nummerierte Liste mit Absätzen': '1. a\n\n   zwei\n\n   drei\n2. b',
  'Code in Liste': '1. a\n   ```\n   x\n     y\n   ```\n2. b',
  'Start bei 3': '3. a\n4. b',
  Checkliste: '- [ ] offen\n- [x] fertig\n  - [ ] darunter',
  Codeblock: '```js\nconst a = 1 < 2 && "x";\n\n\n\nEnde\n```',
  Diagramm: '```mermaid\nflowchart LR\n  A["Router<br/>Rack"] ---|10.0.1.x| B[Switch]\n  B -.- C\n```',
  Zitat: '> Zitat\n> zwei\n\n---\n\nEnde',
  Bild: 'Text\n\n![Bild](/api/wiki/files/1)\n\nmehr',
  'Bild im Text': 'Text ![Bild](/api/wiki/files/1) mehr',
  'Bild in Liste': '- ![Bild](/a.png)\n- b',
  'Bild in Tabelle': '| A               | B   |\n| --------------- | --- |\n| ![Bild](/a.png) | x   |',
  Umbruch: 'Zeile eins  \nZeile zwei',
  Tabelle: '| Grind  | Water | Time |\n| ------ | ----- | ---- |\n| Medium | 93 °C | 2:45 |\n| Fine   | 91 °C | 3:20 |',
  'Zwei Tabellen': '| A   |\n| --- |\n| 1   |\n\n| B   |\n| --- |\n| 2   |',
  'Strich in Zelle': '| A      | B   |\n| ------ | --- |\n| a \\| b | `x` |',
  'Text wie Markdown': '\\# kein Titel\n\n1\\. kein Punkt\n\n\\- kein Strich\n\n\\+ auch nicht',
};

for (const [name, text] of Object.entries(UNCHANGED)) {
  test(`${name} bleibt beim Umschalten gleich`, () => {
    assert.equal(roundTrip(text), text);
    assert.ok(fitsEditor(text), 'passt nicht in den Editor');
  });
}

test('Einfach geschriebene Tabelle wird erkannt und bleibt danach stabil', () => {
  const text = '| Grind | Water | Time |\n| --- | :-: | --: |\n| Medium | 93 °C | 2:45 |';
  const doc = parseMarkdown(text);
  assert.equal(doc.content?.[0]?.type, 'table');
  assert.equal(doc.content?.[0]?.content?.[0]?.content?.length, 3);
  const once = roundTrip(text);
  assert.equal(roundTrip(once), once);
});

test('Sonderzeichen im Text gehen nicht verloren', () => {
  const text = '5 * 3 * 2, snake_case, 1 < 2 & 3 > 2, [x] und C:\\Ordner';
  const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] };
  const back = parseMarkdown(toMarkdown(doc));
  assert.equal(back.content?.[0]?.content?.map((n) => n.text).join(''), text);
});

test('Leere Absätze hinterlassen keine Spuren', () => {
  const p = (text?: string) => ({ type: 'paragraph', content: text ? [{ type: 'text', text }] : undefined });
  assert.equal(toMarkdown({ type: 'doc', content: [p('a'), p(), p(), p(), p('b'), p(), p()] }), 'a\n\nb');
  assert.equal(toMarkdown({ type: 'doc', content: [p()] }), '');
});

test('Nur sichere Links', () => {
  for (const ok of ['https://x.ch', '/wiki/abc', 'mailto:a@b.ch', '#oben']) assert.ok(isSafeLink(ok), ok);
  for (const bad of ['javascript:alert(1)', ' JavaScript:alert(1)', 'data:text/html,x', '//evil.example', 'vbscript:x']) assert.ok(!isSafeLink(bad), bad);
});

test('Leere und ungewöhnliche Texte passen in den Editor', () => {
  for (const text of ['', '\n\n', '| A | B |\n| --- | --- |\n| 1 |', '|  |  |\n| --- | --- |\n|  |  |', '-', '> - a\n>   1. b', '1. a\n\n   Absatz\n\n   ```\n   x\n   ```', '##### Ebene 5', 'a\n\n\n\n\nb'])
    assert.ok(fitsEditor(text), JSON.stringify(text));
});

test('Text, der beim Umwandeln wegfiele, wird erkannt', () => {
  assert.ok(!fitsEditor('[ref]: https://x.ch'));
  assert.ok(fitsEditor('1 < 2 & "x"'));
});

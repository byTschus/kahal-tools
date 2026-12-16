import '../lib/testEnv.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkTemplate, isMailKey, layoutMail, previewMail } from './mailTemplates.js';

const tpl = { subject: 'S {{gemeinde}}', heading: 'H', body: 'Am {{loeschdatum}} ist Schluss', button: 'Los' };

test('Angaben landen nie als HTML in der E-Mail, der Betreff bleibt einzeilig', () => {
  const mail = layoutMail({ subject: 'Defekt\r\nBcc: x@example.org', heading: '<b>H</b>', body: '<script>alert(1)</script>\nzweite Zeile', button: 'Öffnen', link: 'https://example.org/?a=1&b="2"' });
  assert.equal(mail.subject, 'Defekt Bcc: x@example.org');
  assert.doesNotMatch(mail.html, /<script>|<b>/);
  assert.match(mail.html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;<br>zweite Zeile/);
  assert.match(mail.html, /href="https:\/\/example\.org\/\?a=1&amp;b=&quot;2&quot;"/);
});

test('leere Angaben hinterlassen keine Lücken im Text', () => {
  const mail = layoutMail({ subject: 'S', heading: 'H', body: 'oben\n\n\n\nunten\n\n', button: 'Los', link: 'https://example.org' });
  assert.match(mail.text, /^oben\n\nunten\n\nLos:\nhttps:\/\/example\.org/);
});

test('Vorlage: unbekannte, offene und fehlende Platzhalter werden abgelehnt', () => {
  assert.deepEqual(checkTemplate('inactivityWarning', tpl), tpl);
  assert.throws(() => checkTemplate('inactivityWarning', { ...tpl, heading: '{{constructor}}' }), /constructor/);
  assert.throws(() => checkTemplate('inactivityWarning', { ...tpl, heading: '{{gemeinde}' }), /geschlossen/);
  assert.throws(() => checkTemplate('inactivityWarning', { ...tpl, body: 'Bald' }), /loeschdatum/);
  assert.throws(() => checkTemplate('inactivityWarning', { ...tpl, subject: ' ' }));
});

test('Vorschau setzt Beispiele ein', () => {
  const mail = previewMail('inactivityWarning', tpl);
  assert.equal(mail.subject, 'S Beispielgemeinde');
  assert.doesNotMatch(mail.html + mail.text, /\{\{/);
  assert.equal(isMailKey('toString'), false);
});

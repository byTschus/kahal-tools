import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDay, parsePrice, parseStatus, readImportFile, rowToArticle, toCsv } from './materialTransfer.js';

test('Preise in verschiedenen Schreibweisen', () => {
  assert.equal(parsePrice("1'680.50"), 1680.5);
  assert.equal(parsePrice('1680,50'), 1680.5);
  assert.equal(parsePrice('1.680,50'), 1680.5);
  assert.equal(parsePrice('CHF 250.–'), 250);
  assert.equal(parsePrice(99.999), 100);
  assert.equal(parsePrice(''), null);
  assert.equal(parsePrice('gratis'), 'invalid');
  assert.equal(parsePrice('-5'), 'invalid');
});

test('Datum und Status', () => {
  assert.equal((parseDay('31.12.2025') as Date).toISOString().slice(0, 10), '2025-12-31');
  assert.equal((parseDay('2025-02-03') as Date).toISOString().slice(0, 10), '2025-02-03');
  assert.equal(parseDay('31.02.2025'), 'invalid');
  assert.equal(parseDay(''), null);
  assert.equal(parseStatus('Defekt'), 'defect');
  assert.equal(parseStatus('in reparatur'), 'repair');
  assert.equal(parseStatus('ok'), 'ok');
  assert.equal(parseStatus('weg'), 'invalid');
});

test('Zeile prüfen: nur vorhandene Spalten, unsichere Links abgelehnt', () => {
  const r = rowToArticle({ name: 'Mikrofon', purchasePrice: '120', productUrl: 'javascript:alert(1)' }, ['name', 'purchasePrice', 'productUrl']);
  assert.deepEqual(r.errors, ['Link ist keine http(s)-Adresse']);
  assert.equal('brand' in r.data, false);
  const ok = rowToArticle({ name: 'Mikrofon', quantity: '3', purchasePrice: '95.33', purchaseDate: '16.03.2020' }, ['name', 'quantity', 'purchasePrice', 'purchaseDate']);
  assert.equal(ok.purchase?.price, 95.33);
  assert.equal(ok.purchase?.quantity, 3);
  assert.equal(ok.purchase?.date?.toISOString().slice(0, 10), '2020-03-16');
  // Ohne Kaufangaben kein Kauf (nur Anzahl)
  assert.equal(rowToArticle({ name: 'Kabel', quantity: '5' }, ['name', 'quantity']).purchase, null);
  assert.deepEqual(rowToArticle({ name: '' }, ['name']).errors, ['Name fehlt']);
});

test('CSV-Export lässt sich wieder einlesen', async () => {
  const row = {
    id: 'a1', name: 'Case; "Rack"', brand: '', model: '', category: 'Audio', subcategory: '', group: 'DL32', inventoryNumber: '',
    quantity: 2, status: 'ok', purchaseDate: '2025-01-31', purchasePrice: 250, currency: 'CHF', warrantyUntil: '',
    productUrl: '', imageUrl: '', description: 'Zeile 1\nZeile 2', notes: '=SUMME(A1)', purchaseNote: 'Rechnung 1',
  };
  const csv = toCsv([row]);
  const file = await readImportFile('x.csv', Buffer.from(csv, 'utf8'));
  assert.equal(file.rows.length, 1);
  const d = file.rows[0].data;
  assert.equal(d.name, 'Case; "Rack"');
  assert.equal(d.description, 'Zeile 1\nZeile 2');
  assert.equal(d.group, 'DL32');
  // Formeln sind in der Datei entschärft und kommen beim Import unverändert zurück
  assert.ok(csv.includes("'=SUMME(A1)"));
  assert.equal(d.notes, '=SUMME(A1)');
});

test('JSON-Import erkennt deutsche und englische Schlüssel', async () => {
  const file = await readImportFile('x.json', Buffer.from(JSON.stringify([{ Name: 'A', Kaufpreis: 10, foo: 1 }, { name: 'B' }])));
  assert.deepEqual(file.columns.sort(), ['name', 'purchasePrice']);
  assert.deepEqual(file.ignored, ['foo']);
});

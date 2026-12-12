import assert from 'node:assert/strict';
import { test } from 'node:test';
import { matchPurchases, type PurchaseInput } from './materialPurchases.js';

const day = (d: string) => new Date(`${d}T00:00:00Z`);
const input = (date: string | null, price: number | null, id: string | null = null): PurchaseInput => ({ id, date: date ? day(date) : null, quantity: 1, price, currency: 'CHF', warrantyUntil: null, note: null });
const existing = [
  { id: 'a', date: day('2020-03-01'), price: 349 },
  { id: 'b', date: day('2022-09-12'), price: 329 },
];

test('Käufe werden über die ID gefunden, fremde IDs gelten als neu', () => {
  assert.deepEqual(matchPurchases(existing, [input('2021-01-01', 1, 'b'), input('2021-01-01', 1, 'fremd')]), ['b', null]);
});

test('Ohne ID zählt gleiches Datum und gleicher Preis, jeder Kauf nur einmal', () => {
  assert.deepEqual(matchPurchases(existing, [input('2022-09-12', 329), input('2022-09-12', 329), input('2020-03-01', 300)]), ['b', null, null]);
});

test('Eine ID hat Vorrang vor gleichem Datum und Preis', () => {
  assert.deepEqual(matchPurchases(existing, [input('2020-03-01', 349), input('2020-03-01', 349, 'a')]), [null, 'a']);
});

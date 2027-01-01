import assert from 'node:assert/strict';
import { test } from 'node:test';
import { daysBetween, isQrIban, lanes, rentalTotals } from './rental.js';

test('Summen wie auf dem Server', () => {
  const items = [
    { quantity: 2, unitPrice: 12.5, perDay: true },
    { quantity: 1, unitPrice: 40, perDay: false },
  ];
  assert.deepEqual(rentalTotals(items, 3, 10, 0), { subtotal: 115, discount: 11.5, net: 103.5, vat: 0, total: 103.5 });
  assert.deepEqual(rentalTotals(items, 3, 0, 8.1), { subtotal: 115, discount: 0, net: 115, vat: 9.32, total: 124.32 });
  assert.equal(daysBetween('2027-03-27', '2027-03-29'), 3);
});

test('QR-IBAN erkennen', () => {
  assert.equal(isQrIban('CH44 3199 9123 0008 8901 2'), true);
  assert.equal(isQrIban('CH93 0076 2011 6238 5295 7'), false);
});

test('Kalender: überschneidende Balken auf eigene Zeilen', () => {
  const s = (startDate: string, endDate: string) => ({ startDate, endDate });
  assert.deepEqual(lanes([s('2027-03-01', '2027-03-05'), s('2027-03-05', '2027-03-06'), s('2027-03-06', '2027-03-09')]), [0, 1, 0]);
});

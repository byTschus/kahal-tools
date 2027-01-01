import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isQRReferenceValid, isSCORReferenceValid } from 'swissqrbill/utils';
import { daysBetween, documentNumber, lineTotal, newPriceOf, paymentReference, peakUsage, rentalPriceOf, rentalTotals, round05 } from './rentalMath.js';

const day = (d: string) => new Date(`${d}T00:00:00Z`);

test('Runden auf 5 Rappen', () => {
  assert.equal(round05(1.02), 1);
  assert.equal(round05(1.025), 1.05);
  assert.equal(round05(8.4), 8.4);
  assert.equal(round05(0), 0);
});

test('Mietpreis: eigener Preis vor Prozentsatz des neusten Kaufs', () => {
  const purchases = [
    { date: day('2024-01-01'), price: 200, currency: 'CHF' },
    { date: day('2026-01-01'), price: 250, currency: 'CHF' },
    { date: day('2026-06-01'), price: 999, currency: 'EUR' },
    { date: null, price: 100, currency: 'CHF' },
  ];
  assert.equal(newPriceOf(purchases), 250);
  assert.deepEqual(rentalPriceOf({ rentalPrice: null, purchases }, 5), { price: 12.5, source: 'percent', newPrice: 250 });
  assert.deepEqual(rentalPriceOf({ rentalPrice: 0, purchases }, 5), { price: 0, source: 'own', newPrice: 250 });
  assert.equal(rentalPriceOf({ rentalPrice: null, purchases: [] }, 5).price, null);
});

test('Tage und Summen', () => {
  assert.equal(daysBetween(day('2027-03-12'), day('2027-03-14')), 3);
  // über die Zeitumstellung
  assert.equal(daysBetween(day('2027-03-27'), day('2027-03-29')), 3);
  const items = [
    { quantity: 2, unitPrice: 12.5, perDay: true },
    { quantity: 1, unitPrice: 40, perDay: false },
  ];
  assert.equal(lineTotal(items[0]!, 3), 75);
  assert.deepEqual(rentalTotals(items, 3, 10, 0), { subtotal: 115, discount: 11.5, net: 103.5, vat: 0, total: 103.5 });
  assert.deepEqual(rentalTotals(items, 3, 0, 8.1), { subtotal: 115, discount: 0, net: 115, vat: 9.32, total: 124.32 });
});

test('Verfügbarkeit: nur gleichzeitige Vermietungen zählen zusammen', () => {
  const b = (from: string, to: string, quantity: number, articleId = 'a') => ({ articleId, quantity, from: day(from), to: day(to) });
  const list = [b('2027-03-01', '2027-03-05', 2), b('2027-03-06', '2027-03-08', 3), b('2027-03-08', '2027-03-09', 1), b('2027-04-01', '2027-04-02', 9)];
  assert.equal(peakUsage(list, day('2027-03-01'), day('2027-03-05')).get('a'), 2);
  assert.equal(peakUsage(list, day('2027-03-01'), day('2027-03-07')).get('a'), 3);
  assert.equal(peakUsage(list, day('2027-03-01'), day('2027-03-31')).get('a'), 4);
  assert.equal(peakUsage(list, day('2027-03-10'), day('2027-03-31')).get('a'), undefined);
});

test('Referenzen der QR-Rechnung', () => {
  const number = documentNumber('invoice', 2027, 7);
  assert.equal(number, 'RE-2027-007');
  const scor = paymentReference('CH9300762011623852957', number);
  assert.ok(isSCORReferenceValid(scor), scor);
  const qrr = paymentReference('CH4431999123000889012', number, '123456');
  assert.equal(qrr.length, 27);
  assert.ok(qrr.startsWith('123456') && isQRReferenceValid(qrr), qrr);
});

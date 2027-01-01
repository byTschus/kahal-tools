import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { withLanguage } from '../lib/i18n.js';
import { settingsSchemas } from '../settings.js';
import { pdfText, renderRentalPdf, type RentalPdfInput } from './rentalPdf.js';

const day = (d: string) => new Date(`${d}T00:00:00Z`);
const settings = settingsSchemas.rental.parse({
  iban: 'CH93 0076 2011 6238 5295 7',
  sender: { name: 'Gemeinde Beispiel', address: 'Kirchgasse 1a', zip: '8000', city: 'Zürich', email: 'info@example.org', website: 'https://www.example.org/' },
});
const input = (kind: 'offer' | 'invoice', count: number, extra: Partial<RentalPdfInput> = {}): RentalPdfInput => ({
  kind,
  number: kind === 'offer' ? 'OF-2027-001' : 'RE-2027-001',
  preview: false,
  title: 'Sommerfest auf dem Dorfplatz',
  date: day('2027-01-05'),
  dueDate: day('2027-02-04'),
  from: day('2027-03-12'),
  to: day('2027-03-14'),
  days: 3,
  customer: { name: 'Verein Łódź & Müller', contact: 'Lea Beispiel', address: 'Dorfstrasse 12', zip: '3000', city: 'Bern', country: 'CH' },
  items: Array.from({ length: count }, (_, i) => ({ name: `Funkmikrofon ${i + 1}`, description: i % 3 ? null : 'Shure SLXD2 mit Empfänger und Koffer', quantity: 2, unitPrice: 612.5, perDay: i !== 1 })),
  discountPercent: 10,
  intro: 'Guten Tag Lea Beispiel\n\nGerne offerieren wir das folgende Material.',
  terms: settings.offerTerms,
  settings,
  logo: null,
  ...extra,
});
const pages = (pdf: Buffer) => pdf.toString('latin1').match(/\/Type \/Page\b(?!s)/g)?.length ?? 0;

test('Offerte und Rechnung mit wenigen und vielen Positionen', async () => {
  for (const [name, kind, count, expected, extra] of [
    ['offer', 'offer', 5, 1, {}],
    ['invoice', 'invoice', 3, 1, { terms: 'Zahlbar bis 04.02.2027.', discountPercent: 0 }],
    ['invoice-long', 'invoice', 30, 3, {}],
    ['preview', 'invoice', 3, 1, { preview: true, number: 'Vorschau', terms: 'Zahlbar bis 04.02.2027.', settings: { ...settings, iban: 'CH4431999123000889012' } }],
  ] as const) {
    const pdf = await renderRentalPdf(input(kind, count, extra));
    if (process.env.PDF_OUT) writeFileSync(`${process.env.PDF_OUT}/${name}.pdf`, pdf);
    assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
    if (!process.env.PDF_OUT) assert.equal(pages(pdf), expected, name);
    else console.log(name, pages(pdf));
  }
});

test('auf Englisch', async () => {
  for (const kind of ['offer', 'invoice'] as const) {
    const { offerTerms, invoiceIntro } = withLanguage('en', () => settingsSchemas.rental.parse({}), 'en');
    assert.match(offerTerms, /Kind regards/);
    const pdf = await withLanguage('en', () => renderRentalPdf(input(kind, 3, { intro: invoiceIntro, terms: offerTerms })), 'en');
    if (process.env.PDF_OUT) writeFileSync(`${process.env.PDF_OUT}/${kind}-en.pdf`, pdf);
    assert.equal(pages(pdf), kind === 'offer' ? 1 : 2);
  }
});

test('Zeichen, die die PDF-Schrift nicht kennt', () => {
  assert.equal(pdfText('Łódź – Čapek „ok“ 🎤'), 'Lódz – Capek „ok“ ?');
  assert.equal(pdfText('Zu\u0308rich'), 'Zürich');
});

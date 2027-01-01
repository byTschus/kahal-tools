import { currentLanguage, tr } from '../lib/i18n.js';
import PDFDocument from 'pdfkit';
import { SwissQRBill } from 'swissqrbill/pdf';

import type { Settings } from '../settings.js';
import { lineTotal, paymentReference, rentalTotals, type PricedItem } from './rentalMath.js';

/** Offerte und Rechnung (mit QR-Zahlteil) als PDF, A4. Alle Angaben kommen fertig aufbereitet herein. */

const mm = (v: number) => (v * 72) / 25.4;
const PAGE = { width: mm(210), height: mm(297) };
const LEFT = mm(20);
const RIGHT = PAGE.width - mm(20);
const WIDTH = RIGHT - LEFT;
const TOP = mm(20);
const BOTTOM = PAGE.height - mm(18);
const QR_HEIGHT = mm(105);
/** Linker Rand der Empfängeradresse (Sichtfenster rechts) */
const ADDRESS_X = mm(118);
const GREY = '#666666';
const RULE = '#cccccc';

export interface PdfAddress {
  name: string;
  contact?: string | null;
  address?: string | null;
  zip?: string | null;
  city?: string | null;
  country: string;
}

export interface RentalPdfInput {
  kind: 'offer' | 'invoice';
  number: string;
  /** Noch nicht erstellt: Aufdruck "Vorschau" */
  preview: boolean;
  title: string;
  /** Datum des Dokuments */
  date: Date;
  /** Offerte: gültig bis, Rechnung: zahlbar bis */
  dueDate: Date;
  from: Date;
  to: Date;
  days: number;
  customer: PdfAddress;
  items: (PricedItem & { name: string; description?: string | null })[];
  discountPercent: number;
  intro: string;
  terms: string;
  settings: Settings<'rental'>;
  logo: Buffer | null;
}

export const fmtDay = (d: Date) => d.toISOString().slice(0, 10).split('-').reverse().join('.');
const money = (v: number) => v.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, '’');

/** Die eingebaute Schrift kennt nur westeuropäische Zeichen: andere Buchstaben ohne Akzent, sonst "?" */
const WIN_ANSI = /[\n\x20-\x7e\xa0-\xff€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]/;
const EXTRA: Record<string, string> = { ł: 'l', Ł: 'L', đ: 'd', Đ: 'D', ı: 'i', '\u202f': ' ', '\u2009': ' ', '\u2011': '-', '−': '-', '\t': ' ' };
export const pdfText = (text: string) =>
  [...text.replace(/\r\n?/g, '\n').normalize('NFC')]
    .map((c) => {
      if (WIN_ANSI.test(c)) return c;
      if (EXTRA[c]) return EXTRA[c];
      const base = c.normalize('NFD').replace(/\p{M}/gu, '');
      return base && [...base].every((b) => WIN_ANSI.test(b)) ? base : /\p{M}|\p{Cf}|\p{Cc}/u.test(c) ? '' : '?';
    })
    .join('');

const addressLines = (a: PdfAddress) => [a.name, a.contact, a.address, [a.zip, a.city].filter(Boolean).join(' '), a.country !== 'CH' ? a.country : ''].filter((l): l is string => Boolean(l?.trim()));

/** "Musterweg 12a" → Strasse und Hausnummer (im QR-Code getrennt) */
function splitStreet(address: string) {
  const m = address.match(/^(.*\D)\s+(\d+\s?[a-zA-Z]?)$/);
  return m ? { address: m[1]!.trim().slice(0, 70), buildingNumber: m[2]!.replace(/\s/g, '') } : { address: address.slice(0, 70) };
}

/** Prüft, ob sich ein Logo einbetten lässt (wirft sonst) */
export function checkLogo(data: Buffer) {
  const doc = new PDFDocument();
  doc.on('data', () => {});
  doc.image(data, 0, 0, { fit: [100, 100] });
  doc.end();
}

export function renderRentalPdf(input: RentalPdfInput): Promise<Buffer> {
  const { kind, settings, customer, items, days } = input;
  const sender = settings.sender;
  const isOffer = kind === 'offer';
  const label = isOffer ? tr('Offerte') : tr('Rechnung');
  const totals = rentalTotals(items, days, input.discountPercent, settings.vatRate);

  const doc = new PDFDocument({
    size: 'A4',
    margin: 0,
    bufferPages: true,
    info: { Title: `${label} ${input.number}`, Author: sender.name, Creator: 'kahal.tools' },
  });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  let y = TOP;
  const font = (bold = false, size = 10, color = '#000000') => doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size).fillColor(color);
  const newPage = () => {
    doc.addPage();
    y = mm(28);
  };
  const space = (height: number) => {
    if (y + height > BOTTOM) newPage();
  };
  const put = (text: string, x: number, top: number, width: number, align: 'left' | 'right' = 'left') => doc.text(pdfText(text), x, top, { width, align, lineGap: 1.5 });
  /** Fliesstext, der über Seiten umbrechen darf */
  const paragraph = (text: string, size = 10) => {
    for (const line of pdfText(text).trim().split('\n')) {
      font(false, size);
      if (!line.trim()) {
        y += size * 0.8;
        continue;
      }
      const height = doc.heightOfString(line, { width: WIDTH, lineGap: 1.5 });
      space(Math.min(height, BOTTOM - mm(28)));
      font(false, size);
      put(line, LEFT, y, WIDTH);
      y += height;
    }
  };
  const rule = (color = RULE) => doc.moveTo(LEFT, y).lineTo(RIGHT, y).lineWidth(0.6).strokeColor(color).stroke();

  // ----- Kopf: Logo bzw. Name links, Empfänger rechts -----
  if (input.logo) doc.image(input.logo, LEFT, mm(12), { fit: [mm(65), mm(24)] });
  let sy = input.logo ? mm(40) : TOP;
  const senderLines = [sender.name, sender.address, [sender.zip, sender.city].filter(Boolean).join(' '), sender.country !== 'CH' ? sender.country : '', sender.phone, sender.email, sender.website.replace(/^https?:\/\/(www\.)?|\/$/g, '')].filter(Boolean);
  senderLines.forEach((line, i) => {
    font(i === 0, i === 0 ? 10 : 9, i === 0 ? '#000000' : GREY);
    put(line, LEFT, sy, mm(85));
    sy = doc.y + 1;
  });
  if (settings.vatNumber) {
    font(false, 9, GREY);
    put(`MWST-Nr. ${settings.vatNumber}`, LEFT, sy, mm(85));
    sy = doc.y;
  }
  let ay = mm(48);
  for (const line of addressLines(customer)) {
    font(false, 10.5);
    put(line, ADDRESS_X, ay, RIGHT - ADDRESS_X);
    ay = doc.y + 1;
  }

  // ----- Titel und Eckdaten -----
  y = Math.max(mm(68), sy + mm(6), ay + mm(6));
  font(true, 16);
  put(`${label} ${input.number}`, LEFT, y, WIDTH);
  y = doc.y + 2;
  font(false, 11, GREY);
  put(input.title, LEFT, y, WIDTH);
  y = doc.y + mm(4);
  const facts: [string, string][] = [
    [tr('Datum'), fmtDay(input.date)],
    [isOffer ? tr('Gültig bis') : tr('Zahlbar bis'), fmtDay(input.dueDate)],
    [tr('Mietdauer'), input.from.getTime() === input.to.getTime() ? fmtDay(input.from) : `${fmtDay(input.from)} – ${fmtDay(input.to)}`],
  ];
  if (items.some((i) => i.perDay)) facts.push([tr('Verrechnet'), tr('{n} {n|Tag|Tage}', { n: days })]);
  const factX = [0, 0.22, 0.44, 0.78].map((f) => LEFT + f * WIDTH);
  facts.forEach(([k, v], i) => {
    font(false, 8.5, GREY);
    put(k, factX[i]!, y, WIDTH * 0.33);
    font(false, 10);
    put(v, factX[i]!, y + 12, WIDTH * 0.33);
  });
  y += mm(14);
  if (input.intro.trim()) {
    paragraph(input.intro);
    y += mm(4);
  }

  // ----- Positionen -----
  const perDay = items.some((i) => i.perDay);
  const cols = { qty: mm(95), price: mm(109), days: mm(133), total: mm(145) };
  const nameWidth = cols.qty - mm(4);
  const tableHead = () => {
    font(true, 9);
    put(tr('Bezeichnung'), LEFT, y, nameWidth);
    put(tr('Anzahl'), LEFT + cols.qty - mm(3), y, mm(15), 'right');
    put(tr('Preis'), LEFT + cols.price, y, mm(22), 'right');
    if (perDay) put(tr('Tage'), LEFT + cols.days, y, mm(11), 'right');
    put(tr('Total CHF'), LEFT + cols.total, y, WIDTH - cols.total, 'right');
    y += 15;
    rule('#000000');
    y += 5;
  };
  space(mm(25));
  tableHead();
  for (const item of items) {
    const name = pdfText(item.name);
    const description = pdfText(item.description ?? '').trim();
    font(false, 10);
    let height = doc.heightOfString(name, { width: nameWidth, lineGap: 1.5 });
    if (description) {
      font(false, 8.5);
      height += doc.heightOfString(description, { width: nameWidth, lineGap: 1.5 });
    }
    if (y + height + 9 > BOTTOM) {
      newPage();
      tableHead();
    }
    font(false, 10);
    put(name, LEFT, y, nameWidth);
    if (description) {
      const below = doc.y;
      font(false, 8.5, GREY);
      put(description, LEFT, below, nameWidth);
    }
    font(false, 10);
    put(String(item.quantity), LEFT + cols.qty - mm(3), y, mm(15), 'right');
    put(money(item.unitPrice), LEFT + cols.price, y, mm(22), 'right');
    if (perDay) put(item.perDay ? String(days) : '–', LEFT + cols.days, y, mm(11), 'right');
    put(money(lineTotal(item, days)), LEFT + cols.total, y, WIDTH - cols.total, 'right');
    y += height + 4;
    rule();
    y += 5;
  }

  // ----- Summen -----
  const sums: [string, string, boolean][] = [];
  if (totals.discount || totals.vat) sums.push([tr('Zwischentotal'), money(totals.subtotal), false]);
  if (totals.discount) sums.push([tr('Rabatt {discountPercent} %', { discountPercent: input.discountPercent }), `–${money(totals.discount)}`, false]);
  if (settings.vatRate > 0) sums.push([`MWST ${settings.vatRate} %`, money(totals.vat), false]);
  sums.push([tr('Total CHF'), money(totals.total), true]);
  space(sums.length * 16 + 8);
  for (const [k, v, bold] of sums) {
    font(bold, bold ? 11 : 10);
    put(k, LEFT + mm(95), y, mm(45));
    put(v, LEFT + cols.total - mm(10), y, WIDTH - cols.total + mm(10), 'right');
    y += 16;
  }
  y += mm(5);

  if (input.terms.trim()) paragraph(input.terms);

  if (isOffer) {
    // Unterschriften: Die Kundin oder der Kunde nimmt die Offerte an
    space(mm(32));
    y += mm(8);
    font(true, 10);
    put(tr('Offerte angenommen'), LEFT, y, WIDTH);
    y += mm(18);
    const half = WIDTH / 2 - mm(6);
    for (const [x, text] of [
      [LEFT, tr('Ort, Datum')],
      [LEFT + WIDTH / 2 + mm(6), tr('Unterschrift {contact}', { contact: customer.contact || customer.name })],
    ] as const) {
      doc.moveTo(x, y).lineTo(x + half, y).lineWidth(0.6).strokeColor('#000000').stroke();
      font(false, 8.5, GREY);
      put(text, x, y + 3, half);
    }
  } else {
    // Zahlteil zuunterst auf der letzten Seite; er braucht die ganze Breite und 105 mm Höhe
    if (y + mm(4) > PAGE.height - QR_HEIGHT) doc.addPage();
    const complete = customer.address && customer.zip && customer.city;
    new SwissQRBill(
      {
        currency: 'CHF',
        amount: totals.total,
        creditor: { account: settings.iban, name: pdfText(sender.name), ...splitStreet(pdfText(sender.address)), zip: sender.zip, city: pdfText(sender.city), country: sender.country },
        ...(complete
          ? { debtor: { name: pdfText(customer.name).slice(0, 70), ...splitStreet(pdfText(customer.address!)), zip: customer.zip!, city: pdfText(customer.city!).slice(0, 35), country: customer.country } }
          : {}),
        // Die Vorschau hat noch keine Nummer und darum eine Platzhalter-Referenz
        reference: paymentReference(settings.iban, input.preview ? '0' : input.number, settings.referencePrefix),
        message: `${label} ${input.number}`,
      },
      { language: currentLanguage() === 'en' ? 'EN' : 'DE' },
    ).attachTo(doc, 0, PAGE.height - QR_HEIGHT);
  }

  // ----- Seitenzahlen und Aufdruck -----
  const { start, count } = doc.bufferedPageRange();
  for (let i = start; i < start + count; i++) {
    doc.switchToPage(i);
    if (count > 1) {
      font(false, 8.5, GREY);
      put(tr('{label} {number} · Seite {text} von {count}', { label, number: input.number, text: i + 1, count }), LEFT, mm(9), WIDTH, 'right');
    }
    if (input.preview) {
      doc.save();
      doc.rotate(-35, { origin: [PAGE.width / 2, PAGE.height / 2] });
      doc.font('Helvetica-Bold').fontSize(88).fillColor('#b9412e').fillOpacity(0.14);
      doc.text('VORSCHAU', 0, PAGE.height / 2 - 44, { width: PAGE.width, align: 'center', lineBreak: false });
      doc.restore();
      doc.fillOpacity(1);
    }
  }
  doc.end();
  return done;
}


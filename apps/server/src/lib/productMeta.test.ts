import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractProductMeta } from './productMeta.js';

test('Produktangaben aus JSON-LD und Brotkrumen', () => {
  const html = `<html><head><title>Shop</title>
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[
 {"@type":"Product","name":"SM58","brand":{"@type":"Brand","name":"Shure"},"mpn":"SM58-LCE","image":["/img/sm58.jpg"],
  "description":"Gesangs&shy;mikrofon <b>dynamisch</b>","offers":{"@type":"Offer","price":"129.00","priceCurrency":"chf"}},
 {"@type":"BreadcrumbList","itemListElement":[
  {"position":2,"name":"Mikrofone","item":"https://x/mic"},{"position":1,"name":"Startseite","item":"https://x/"},{"position":3,"name":"Shure SM58"}]}
]}</script></head></html>`;
  const m = extractProductMeta(html, 'https://shop.example/p/1');
  assert.equal(m.name, 'SM58');
  assert.equal(m.brand, 'Shure');
  assert.equal(m.model, 'SM58-LCE');
  assert.equal(m.imageUrl, 'https://shop.example/img/sm58.jpg');
  assert.equal(m.price, 129);
  assert.equal(m.currency, 'CHF');
  assert.equal(m.category, 'Mikrofone');
  assert.match(m.description!, /dynamisch/);
});

test('Fallback auf Open Graph und Preis-Formate', () => {
  const html = `<meta property="og:title" content="Kabel XLR 10 m"><meta property="og:image" content="https://cdn/x.png">
<meta property="product:price:amount" content="1'299,50"><meta property="product:price:currency" content="CHF">`;
  const m = extractProductMeta(html, 'https://shop.example/');
  assert.equal(m.name, 'Kabel XLR 10 m');
  assert.equal(m.imageUrl, 'https://cdn/x.png');
  assert.equal(m.price, 1299.5);
});

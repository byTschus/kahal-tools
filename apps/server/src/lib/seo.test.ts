import assert from 'node:assert/strict';
import { test } from 'node:test';
import { robotsTxt, sitemapXml, withPageMeta } from './seo.js';

const HTML = '<html><head><title>kahal.tools</title></head><body><div id="root"></div></body></html>';
const APP = 'https://tools.example.ch';

test('Öffentliche Seiten bekommen Titel, Beschreibung und Vorschau-Angaben', () => {
  const html = withPageMeta(HTML, '/login', APP);
  assert.match(html, /<title>Anmelden – kahal\.tools<\/title>/);
  assert.match(html, /<meta name="description" content="[^"]*Gottesdienstplan[^"]*"/);
  assert.match(html, /<link rel="canonical" href="https:\/\/tools\.example\.ch\/login"/);
  assert.match(html, /og:image" content="https:\/\/tools\.example\.ch\/icon-512\.png"/);
  assert.doesNotMatch(html, /noindex/);
});

test('Seiten hinter der Anmeldung und Gemeinde-Logins werden nicht aufgenommen', () => {
  for (const path of ['/material', '/wiki/abc', '/login/feg-gwatt', '/operator']) {
    const html = withPageMeta(HTML, path, APP);
    assert.match(html, /noindex, nofollow/, path);
    assert.doesNotMatch(html, /name="description"/, path);
  }
});

test('Die Startseite nennt den Zweck und den Datenschutz auch ohne JavaScript', () => {
  const html = withPageMeta(HTML, '/', APP);
  assert.match(html, /<noscript><h1>[^<]*Livestream[^<]*<\/h1><p>[^<]*Gratis[^<]*<\/p>.*href="\/datenschutz"/);
  assert.match(withPageMeta(HTML, '/', APP, 'en'), /<noscript>.*Free for churches/);
  assert.doesNotMatch(withPageMeta(HTML, '/material', APP), /noscript/);
  assert.match(robotsTxt(APP), /Allow: \/assets\//);
});

test('robots.txt und Sitemap nennen nur öffentliche Seiten', () => {
  const robots = robotsTxt(APP);
  assert.match(robots, /Sitemap: https:\/\/tools\.example\.ch\/sitemap\.xml/);
  assert.match(robots, /Disallow: \//);
  const sitemap = sitemapXml(APP);
  assert.match(sitemap, /<loc>https:\/\/tools\.example\.ch\/login<\/loc>/);
  assert.doesNotMatch(sitemap, /material|operator|api|ueber/);
});

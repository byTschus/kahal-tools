import { tr } from './i18n.js';
import { safeFetch, safeFetchImage } from './safeFetch.js';

/**
 * Liest Produktangaben (Name, Bild, Beschreibung, Kategorie, Preis, Marke …) aus einer Shop- oder Herstellerseite.
 * Quellen in dieser Reihenfolge: JSON-LD (schema.org Product, BreadcrumbList), Open Graph / Produkt-Meta-Tags, <title>.
 * Viele Shops liefern diese Angaben für Suchmaschinen mit; manche sperren automatische Abrufe – dann bleibt das Formular leer.
 */

export interface ProductMeta {
  name?: string;
  description?: string;
  imageUrl?: string;
  category?: string;
  brand?: string;
  model?: string;
  price?: number;
  currency?: string;
  url: string;
}

const MAX_BYTES = 3 * 1024 * 1024;

async function fetchPage(input: string): Promise<{ html: string; url: string }> {
  const res = await safeFetch(input, {
    what: tr('Die Seite'),
    maxBytes: MAX_BYTES,
    headers: {
      // Viele Shops liefern Bots ohne Browser-Kennung nichts aus
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
      Accept: 'text/html,application/xhtml+xml',
      'Accept-Language': 'de-CH,de;q=0.9,en;q=0.6',
    },
  });
  return { html: res.data.toString('utf8'), url: res.url };
}

export const MAX_IMAGE = 5 * 1024 * 1024;
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'];

/**
 * Lädt ein Produktbild herunter. Bild-CDNs sperren Browser-Abrufe von fremden Seiten oft (Hotlink-/Bot-Schutz),
 * mit neutraler Kennung klappt es meist – deshalb werden Bilder über den Server geladen und beim Artikel gespeichert.
 */
export async function fetchImage(input: string): Promise<{ data: Buffer; contentType: string }> {
  return safeFetchImage(input, { maxBytes: MAX_IMAGE, types: IMAGE_TYPES });
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', auml: 'ä', ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', szlig: 'ß', eacute: 'é', egrave: 'è' };

function decode(s: string) {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n] ?? m);
}

function clean(s: unknown, max = 5000): string | undefined {
  if (typeof s !== 'string') return undefined;
  const text = decode(s.replace(/<[^>]+>/g, ' '))
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim();
  return text ? text.slice(0, max) : undefined;
}

/** Alle <meta property|name|itemprop="…" content="…"> als Map (erster Wert gewinnt) */
function metaTags(html: string) {
  const out = new Map<string, string>();
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const attr = (name: string) => tag.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i'));
    const key = attr('property') ?? attr('name') ?? attr('itemprop');
    const content = attr('content');
    const k = (key?.[2] ?? key?.[3])?.toLowerCase();
    const v = content?.[2] ?? content?.[3];
    if (k && v != null && !out.has(k)) out.set(k, decode(v));
  }
  return out;
}

/** Alle JSON-LD-Objekte (inkl. @graph und Arrays) flach */
function jsonLd(html: string): Record<string, any>[] {
  const out: Record<string, any>[] = [];
  const add = (node: unknown) => {
    if (Array.isArray(node)) node.forEach(add);
    else if (node && typeof node === 'object') {
      out.push(node as Record<string, any>);
      if ((node as any)['@graph']) add((node as any)['@graph']);
    }
  };
  for (const m of html.matchAll(/<script[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      add(JSON.parse(m[1].trim()));
    } catch {
      // ungültiges JSON-LD ignorieren
    }
  }
  return out;
}

const hasType = (o: Record<string, any>, type: string) => [o['@type']].flat().some((t) => typeof t === 'string' && t.toLowerCase() === type.toLowerCase());

function firstImage(img: unknown): string | undefined {
  if (!img) return undefined;
  if (typeof img === 'string') return img;
  if (Array.isArray(img)) return firstImage(img[0]);
  if (typeof img === 'object') return (img as any).url ?? (img as any).contentUrl;
  return undefined;
}

function parsePrice(v: unknown): number | undefined {
  if (typeof v === 'number') return v;
  if (typeof v !== 'string') return undefined;
  // "1'299.00", "1.299,00", "CHF 49.–"
  let s = v.replace(/[^\d.,'’]/g, '').replace(/['’]/g, '');
  if (/,\d{2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/,/g, '');
  const n = parseFloat(s);
  return isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : undefined;
}

export function extractProductMeta(html: string, pageUrl: string): ProductMeta {
  const meta = metaTags(html);
  const ld = jsonLd(html);
  const product = ld.find((o) => hasType(o, 'Product')) ?? ld.find((o) => hasType(o, 'ProductGroup'));
  const crumbs = ld.find((o) => hasType(o, 'BreadcrumbList'));
  const offers = product ? [product.offers].flat().filter(Boolean) : [];
  const offer = offers[0] ?? {};
  const brand = typeof product?.brand === 'string' ? product.brand : product?.brand?.name;

  // Kategorie: Produkt-Kategorie, sonst Brotkrumen ohne Startseite und ohne das Produkt selbst
  let category = clean(Array.isArray(product?.category) ? product.category.at(-1) : product?.category, 190);
  if (category?.includes('>')) category = category.split('>').at(-1)!.trim();
  if (!category && crumbs?.itemListElement) {
    const entries = [crumbs.itemListElement]
      .flat()
      .sort((a: any, b: any) => (a.position ?? 0) - (b.position ?? 0))
      .map((e: any) => ({ name: clean(e.name ?? e.item?.name, 190), linked: Boolean(e.item) }))
      .filter((e): e is { name: string; linked: boolean } => Boolean(e.name));
    // Der letzte Eintrag ohne Link ist meist das Produkt selbst
    if (entries.length > 1 && !entries.at(-1)!.linked) entries.pop();
    const productName = clean(product?.name, 255)?.toLowerCase();
    const parts = entries
      .map((e) => e.name)
      .filter((n) => !(productName && (n.toLowerCase().includes(productName) || productName.includes(n.toLowerCase()))))
      .filter((n) => !/^(home|startseite|start|gesamtsortiment|alle produkte|shop)$/i.test(n));
    category = parts.at(-1);
  }

  const title = clean(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1], 255);
  const resolve = (u?: string) => {
    if (!u) return undefined;
    try {
      return new URL(u, pageUrl).toString();
    } catch {
      return undefined;
    }
  };

  return {
    url: pageUrl,
    name: clean(product?.name, 255) ?? clean(meta.get('og:title'), 255) ?? title,
    description: clean(product?.description) ?? clean(meta.get('og:description')) ?? clean(meta.get('description')),
    imageUrl: resolve(firstImage(product?.image) ?? meta.get('og:image') ?? meta.get('og:image:url') ?? meta.get('twitter:image')),
    category,
    brand: clean(brand, 190) ?? clean(meta.get('product:brand') ?? meta.get('og:brand'), 190),
    model: clean(product?.model?.name ?? product?.model ?? product?.mpn ?? product?.sku, 190),
    price: parsePrice(offer.price ?? offer.lowPrice ?? offer.priceSpecification?.price) ?? parsePrice(meta.get('product:price:amount') ?? meta.get('og:price:amount') ?? meta.get('price')),
    currency: (offer.priceCurrency ?? offer.priceSpecification?.priceCurrency ?? meta.get('product:price:currency') ?? meta.get('og:price:currency') ?? meta.get('pricecurrency'))?.toString().toUpperCase().slice(0, 8),
  };
}

export async function readProductMeta(url: string): Promise<ProductMeta> {
  const page = await fetchPage(url);
  return extractProductMeta(page.html, page.url);
}

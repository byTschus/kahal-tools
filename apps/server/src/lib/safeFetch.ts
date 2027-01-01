import { msg, tr } from './i18n.js';
import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import { Readable } from 'node:stream';
import zlib from 'node:zlib';
import { HttpError } from './http.js';

/**
 * Abruf von Adressen, die Benutzer oder Fremddaten vorgeben (Produktseiten, Bilder, Feeds), mit Schutz vor SSRF:
 * - nur http/https, keine privaten/lokalen/reservierten Ziele (auch nicht über Weiterleitungen)
 * - die Prüfung passiert beim Verbindungsaufbau (eigene DNS-Auflösung), damit DNS-Rebinding nicht hilft
 * - Grössen- und Zeitlimit, auch für komprimierte Antworten (Schutz vor "Zip-Bomben")
 */

/** Private, lokale und reservierte Adressen */
export function isPrivateAddress(ip: string): boolean {
  if (isIP(ip) === 4) {
    const [a, b] = ip.split('.').map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  }
  const v6 = ip.toLowerCase();
  if (v6.startsWith('::ffff:')) return isPrivateAddress(v6.slice(7));
  return v6 === '::1' || v6 === '::' || v6.startsWith('fc') || v6.startsWith('fd') || v6.startsWith('fe8') || v6.startsWith('fe9') || v6.startsWith('fea') || v6.startsWith('feb') || v6.startsWith('ff');
}

const BLOCKED = msg('Diese Adresse ist nicht erlaubt');

/** DNS-Auflösung, die private Ziele ablehnt (wird beim Verbinden verwendet) */
const safeLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, '', 0);
    const list = addresses as LookupAddress[];
    if (!list.length || list.some((a) => isPrivateAddress(a.address))) {
      return callback(Object.assign(new Error(BLOCKED), { code: 'EBLOCKED' }), '', 0);
    }
    if ((options as { all?: boolean }).all) return (callback as unknown as (e: null, a: LookupAddress[]) => void)(null, list);
    callback(null, list[0].address, list[0].family);
  });
};

/**
 * Prüft einen Rechnernamen bzw. eine IP-Adresse (z.B. FTP-Server) und gibt die geprüfte IP zurück.
 * Mit dieser IP verbinden, nicht nochmals mit dem Namen: sonst könnte der Name inzwischen auf ein internes Ziel zeigen (DNS-Rebinding).
 */
export async function resolvePublicHost(host: string): Promise<string> {
  const name = host.trim().replace(/^\[|\]$/g, '');
  if (!name) throw new HttpError(400, tr('Adresse fehlt'));
  if (isIP(name)) {
    if (isPrivateAddress(name)) throw new HttpError(400, tr(BLOCKED));
    return name;
  }
  return new Promise<string>((resolve, reject) =>
    safeLookup(name, {}, (err, address) => (err ? reject(new HttpError(400, (err as { code?: string }).code === 'EBLOCKED' ? tr(BLOCKED) : tr('Die Adresse wurde nicht gefunden'))) : resolve(address as string))),
  );
}

/** Prüft einen Rechnernamen bzw. eine IP-Adresse (z.B. FTP-Server) */
export async function assertPublicHost(host: string) {
  const name = host.trim().replace(/^\[|\]$/g, '');
  if (!name) throw new HttpError(400, tr('Adresse fehlt'));
  if (isIP(name)) {
    if (isPrivateAddress(name)) throw new HttpError(400, tr(BLOCKED));
    return;
  }
  await new Promise<void>((resolve, reject) =>
    safeLookup(name, { all: true }, (err) => (err ? reject(new HttpError(400, (err as { code?: string }).code === 'EBLOCKED' ? tr(BLOCKED) : tr('Die Adresse wurde nicht gefunden'))) : resolve())),
  );
}

export interface SafeResponse {
  data: Buffer;
  url: string;
  contentType: string;
  /** Mehr als maxBytes – abgeschnitten */
  truncated: boolean;
}

function request(url: URL, headers: Record<string, string>, timeoutMs: number, method = 'GET', body?: string) {
  return new Promise<http.IncomingMessage>((resolve, reject) => {
    const mod = url.protocol === 'https:' ? https : http;
    const req = mod.request(url, { method, headers: { 'Accept-Encoding': 'gzip, deflate, br', ...headers }, lookup: safeLookup, timeout: timeoutMs }, resolve);
    req.on('timeout', () => req.destroy(Object.assign(new Error(tr('Zeitüberschreitung')), { code: 'ETIMEDOUT' })));
    req.on('error', reject);
    req.end(body);
  });
}

/** Adresse prüfen: nur http/https, keine Zugangsdaten, keine privaten IP-Adressen (Namen prüft safeLookup beim Verbinden) */
function assertAllowedUrl(url: URL) {
  if (!/^https?:$/.test(url.protocol)) throw new HttpError(400, tr('Nur http- und https-Adressen sind möglich'));
  if (url.username || url.password) throw new HttpError(400, tr('Adressen mit Zugangsdaten sind nicht erlaubt'));
  // IP-Adressen direkt prüfen (ohne DNS-Auflösung wird lookup nicht aufgerufen)
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host) && isPrivateAddress(host)) throw new HttpError(400, tr(BLOCKED));
}

/** Verbindungsfehler in eine verständliche Meldung umwandeln */
function connectionError(err: unknown, what: string) {
  const code = (err as { code?: string }).code;
  if (code === 'EBLOCKED') return new HttpError(400, tr(BLOCKED));
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return new HttpError(400, tr('Die Adresse wurde nicht gefunden'));
  return new HttpError(502, tr('{what} konnte nicht geladen werden ({text})', { what, text: err instanceof Error ? err.message : err }));
}

export interface SafeRequestOptions {
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string;
  maxBytes: number;
  what: string;
  timeoutMs?: number;
}

export interface SafeRawResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  data: Buffer;
  truncated: boolean;
}

/**
 * Einzelner Aufruf (z.B. einer API unter einer vom Benutzer eingegebenen Adresse) mit demselben Schutz wie safeFetch.
 * Weiterleitungen werden bewusst NICHT verfolgt, damit Zugangsdaten nie an einen anderen Server gehen;
 * der Aufrufer wertet den Status selbst aus.
 */
export async function safeRequest(input: string | URL, opts: SafeRequestOptions): Promise<SafeRawResponse> {
  const url = new URL(String(input));
  assertAllowedUrl(url);
  try {
    const headers = { ...opts.headers, ...(opts.body !== undefined ? { 'Content-Length': String(Buffer.byteLength(opts.body)) } : {}) };
    const res = await request(url, headers, opts.timeoutMs ?? 15_000, opts.method, opts.body);
    return { status: res.statusCode ?? 0, headers: res.headers, ...(await readBody(res, opts.maxBytes)) };
  } catch (err) {
    throw connectionError(err, opts.what);
  }
}

/** Antwort (ggf. entpackt) lesen, höchstens maxBytes */
async function readBody(res: http.IncomingMessage, maxBytes: number) {
  const encoding = String(res.headers['content-encoding'] ?? '').toLowerCase();
  const stream: Readable =
    encoding === 'gzip' || encoding === 'x-gzip'
      ? res.pipe(zlib.createGunzip())
      : encoding === 'br'
        ? res.pipe(zlib.createBrotliDecompress())
        : encoding === 'deflate'
          ? res.pipe(zlib.createInflate())
          : res;
  const chunks: Buffer[] = [];
  let size = 0;
  let truncated = false;
  try {
    for await (const chunk of stream) {
      chunks.push(chunk as Buffer);
      size += (chunk as Buffer).length;
      if (size > maxBytes) {
        truncated = true;
        break;
      }
    }
  } finally {
    res.destroy();
    stream.destroy();
  }
  const data = Buffer.concat(chunks);
  return { data: truncated ? data.subarray(0, maxBytes) : data, truncated };
}

export async function safeFetch(input: string | URL, opts: { headers?: Record<string, string>; maxBytes: number; what: string; timeoutMs?: number }): Promise<SafeResponse> {
  let url: URL;
  try {
    url = new URL(String(input).trim());
  } catch {
    throw new HttpError(400, tr('Ungültige Adresse'));
  }
  for (let hop = 0; hop < 5; hop++) {
    assertAllowedUrl(url);
    let res: http.IncomingMessage;
    try {
      res = await request(url, opts.headers ?? {}, opts.timeoutMs ?? 15_000);
    } catch (err) {
      throw connectionError(err, opts.what);
    }
    const status = res.statusCode ?? 0;
    if (status >= 300 && status < 400 && res.headers.location) {
      res.resume();
      url = new URL(res.headers.location, url);
      continue;
    }
    if (status < 200 || status >= 300) {
      res.resume();
      throw new HttpError(502, tr('{what} antwortet mit Fehler {status}{text}', { what: opts.what, status, text: status === 403 ? ` ${tr('(automatische Abrufe gesperrt)')}` : '' }));
    }
    const body = await readBody(res, opts.maxBytes);
    return { ...body, url: url.toString(), contentType: String(res.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase() };
  }
  throw new HttpError(502, tr('Zu viele Weiterleitungen'));
}

/** Bild laden (nur Rasterformate, kein SVG) */
export async function safeFetchImage(input: string, opts: { maxBytes: number; types?: string[] }) {
  const types = opts.types ?? ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'];
  const res = await safeFetch(input, {
    what: tr('Das Bild'),
    maxBytes: opts.maxBytes,
    headers: { 'User-Agent': 'kahal.tools/1.0 (+https://kahal.tools)', Accept: 'image/webp,image/png,image/jpeg,image/*;q=0.8' },
  });
  if (!types.includes(res.contentType)) throw new HttpError(400, tr('Die Adresse liefert kein unterstütztes Bild'));
  if (res.truncated) throw new HttpError(400, tr('Das Bild ist grösser als {value} MB', { value: Math.round(opts.maxBytes / 1024 / 1024) }));
  return { data: res.data, contentType: res.contentType };
}

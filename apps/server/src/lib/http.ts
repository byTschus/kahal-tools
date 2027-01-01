import { tr } from './i18n.js';
import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';

/**
 * Fehlermeldung für den Browser: Datenbank- und Programmfehler können interne Details enthalten (Tabellen, Pfade)
 * und werden nicht weitergegeben. Meldungen von Diensten (FTP, YouTube …) bleiben, damit man den Fehler versteht.
 */
/** Fehlermeldung für Benutzer: interne Fehler (Datenbank, Programmfehler) ohne Details, damit keine Pfade oder Abfragen sichtbar werden */
export function publicMessage(err: unknown) {
  if (!(err instanceof Error)) return tr('Unbekannter Fehler');
  const internal = err.constructor.name.startsWith('PrismaClient') || err instanceof TypeError || err instanceof ReferenceError || err instanceof RangeError || err instanceof SyntaxError;
  return internal ? tr('Interner Fehler. Bitte später erneut versuchen oder den Betreiber informieren.') : err.message;
}

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message);
  }
}

export const notFound = (what = tr('Eintrag')) => new HttpError(404, tr('{what} nicht gefunden', { what }));

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message, code: err.code });
    return;
  }
  if ((err as { type?: string })?.type === 'entity.too.large') {
    res.status(413).json({ error: tr('Die Datei ist zu gross') });
    return;
  }
  // Eindeutigkeit verletzt (z.B. Plan bereits einem anderen Eintrag zugeordnet)
  if ((err as { code?: string })?.code === 'P2002') {
    const target = String((err as { meta?: { target?: unknown } }).meta?.target ?? '');
    res.status(409).json({ error: /planId/.test(target) ? tr('Dieser Plan ist bereits einem anderen Eintrag zugeordnet') : tr('Dieser Eintrag existiert bereits') });
    return;
  }
  if (err instanceof ZodError) {
    res.status(400).json({ error: tr('Ungültige Eingabe'), details: err.issues.map((i) => ({ ...i, message: tr(i.message) })) });
    return;
  }
  console.error(err);
  res.status(500).json({ error: publicMessage(err) });
}

/** Fetch-Hilfsfunktion für externe JSON-APIs mit verständlichen Fehlermeldungen. */
export async function fetchJson<T = any>(url: string, init: RequestInit & { service?: string } = {}): Promise<T> {
  const res = await fetch(url, init);
  const text = await res.text();
  let body: any = undefined;
  try {
    body = text ? JSON.parse(text) : undefined;
  } catch {
    body = text;
  }
  if (!res.ok) {
    const detail =
      body?.error?.message ??
      body?.errors?.[0]?.detail ??
      body?.errors?.[0]?.title ??
      body?.error_description ??
      (typeof body?.error === 'string' ? body.error : undefined) ??
      res.statusText;
    const err = new HttpError(res.status === 401 ? 401 : 502, `${init.service ?? 'API'}: ${detail}`, 'upstream');
    (err as any).upstreamStatus = res.status;
    throw err;
  }
  return body as T;
}

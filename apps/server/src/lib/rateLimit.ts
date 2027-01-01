import { msg, tr } from './i18n.js';
import type { NextFunction, Request, Response } from 'express';
import { HttpError } from './http.js';

/**
 * Einfaches Ratenlimit im Speicher (gleitendes Fenster pro Schlüssel, z.B. IP-Adresse).
 * Reicht für eine Instanz; bei mehreren Instanzen gilt das Limit pro Instanz.
 */
export function createLimiter(opts: { max: number; windowMs: number }) {
  const hits = new Map<string, number[]>();
  let lastCleanup = Date.now();

  /** true = Limit überschritten (zählt den Versuch mit) */
  return function hit(key: string): boolean {
    const now = Date.now();
    if (now - lastCleanup > opts.windowMs) {
      for (const [k, list] of hits) if (!list.some((t) => now - t < opts.windowMs)) hits.delete(k);
      lastCleanup = now;
    }
    const list = (hits.get(key) ?? []).filter((t) => now - t < opts.windowMs);
    if (list.length >= opts.max) {
      hits.set(key, list);
      return true;
    }
    list.push(now);
    hits.set(key, list);
    return false;
  };
}

/** Middleware: pro IP-Adresse (oder eigenem Schlüssel) höchstens max Anfragen pro Zeitfenster */
export function rateLimit(opts: { max: number; windowMs: number; key?: (req: Request) => string; message?: string }) {
  const hit = createLimiter(opts);
  return (req: Request, res: Response, next: NextFunction) => {
    const key = opts.key?.(req) ?? req.ip ?? 'unknown';
    if (hit(key)) {
      res.setHeader('Retry-After', String(Math.ceil(opts.windowMs / 1000)));
      throw new HttpError(429, tr(opts.message ?? msg('Zu viele Anfragen. Bitte kurz warten und erneut versuchen.')));
    }
    next();
  };
}

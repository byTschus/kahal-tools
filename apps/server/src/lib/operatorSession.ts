import { tr } from './i18n.js';
import type { NextFunction, Request, Response } from 'express';
import { createHash } from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { randomToken } from './crypto.js';
import { HttpError } from './http.js';

/**
 * Anmeldung des Betreibers: völlig getrennt von den Konten der Gemeinden (eigenes Cookie, eigener Zweck im Token).
 * Wer Betreiber ist, steht nur in der .env (OPERATOR_EMAIL). Anmeldung über einen einmal gültigen Link per E-Mail.
 */
const COOKIE = 'kt_operator';
const PURPOSE = 'operator-session';
const SESSION_HOURS = 12;
export const LINK_MINUTES = 15;
const secret = new TextEncoder().encode(config.sessionSecret);

declare global {
  namespace Express {
    interface Request {
      operatorEmail?: string;
    }
  }
}

export const isOperatorEmail = (email: string) => config.operatorEmails.includes(email.trim().toLowerCase());

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

/** Neuer Anmelde-Link. Der Schlüssel steht hinter #, damit er nicht in Server-Protokollen landet. */
export async function createOperatorLink(email: string, now = new Date()) {
  const token = randomToken(32);
  await prisma.operatorLoginToken.deleteMany({ where: { expiresAt: { lte: now } } });
  await prisma.operatorLoginToken.create({
    data: { tokenHash: hash(token), email: email.trim().toLowerCase(), expiresAt: new Date(now.getTime() + LINK_MINUTES * 60_000) },
  });
  return `${config.appUrl}/operator#token=${token}`;
}

/** Löst einen Link ein (genau einmal) und liefert die Adresse des Betreibers */
export async function redeemOperatorToken(token: string, now = new Date()): Promise<string | null> {
  const tokenHash = hash(token);
  const row = await prisma.operatorLoginToken.findUnique({ where: { tokenHash } });
  const { count } = await prisma.operatorLoginToken.deleteMany({ where: { tokenHash, expiresAt: { gt: now } } });
  return row && count && isOperatorEmail(row.email) ? row.email : null;
}

const cookieOptions = { httpOnly: true, sameSite: 'strict' as const, secure: config.appUrl.startsWith('https://'), path: '/api/operator' };

export async function setOperatorSession(res: Response, email: string) {
  const token = await new SignJWT({ purpose: PURPOSE, email })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_HOURS}h`)
    .sign(secret);
  res.cookie(COOKIE, token, { ...cookieOptions, maxAge: SESSION_HOURS * 3600_000 });
}

export function clearOperatorSession(res: Response) {
  res.clearCookie(COOKIE, cookieOptions);
}

export async function readOperatorSession(req: Request): Promise<string | null> {
  const token = req.cookies?.[COOKIE];
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret);
    // Aus der .env entfernt = sofort kein Zugang mehr
    return payload.purpose === PURPOSE && typeof payload.email === 'string' && isOperatorEmail(payload.email) ? payload.email : null;
  } catch {
    return null;
  }
}

export async function requireOperator(req: Request, _res: Response, next: NextFunction) {
  const email = await readOperatorSession(req);
  if (!email) throw new HttpError(401, tr('Nicht als Betreiber angemeldet'), 'unauthenticated');
  req.operatorEmail = email;
  next();
}

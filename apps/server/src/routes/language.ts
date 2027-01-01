import { Router, type Response } from 'express';
import { z } from 'zod';
import { requireAdmin, tid } from '../auth/middleware.js';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { currentLanguage, isLanguage, LANGUAGES, type Language } from '../lib/i18n.js';
import { enterDemo } from '../services/demo.js';
import { isDemo } from '../services/tenantState.js';
import { chosenLanguage, detectedTenantLanguage, detectGuestLanguage, LANGUAGE_COOKIE, tenantLanguage } from '../services/language.js';

/** Sprache der Oberfläche: auch ohne Anmeldung (Anmeldeseite, Betreiber) */
export const languageRouter = Router();

function setLanguageCookie(res: Response, language: Language | null) {
  const options = { httpOnly: true, sameSite: 'lax' as const, secure: config.appUrl.startsWith('https://'), path: '/' };
  if (language) res.cookie(LANGUAGE_COOKIE, language, { ...options, maxAge: 365 * 86400_000 });
  else res.clearCookie(LANGUAGE_COOKIE, options);
}

const choice = z.object({ language: z.enum(LANGUAGES).nullable() });

languageRouter.get('/api/language', (req, res) => {
  const user = req.user;
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    language: currentLanguage(),
    /** Ausdrücklich gewählt, null = automatisch */
    choice: user && !isDemo(user.tenant) ? (isLanguage(user.language) ? user.language : null) : chosenLanguage(req),
    automatic: user && !isDemo(user.tenant) ? tenantLanguage(user.tenant) : detectGuestLanguage(req.ip, req.headers['accept-language']),
  });
});

/** Angemeldet gilt die Wahl für die Person (auf allen Geräten), sonst für diesen Browser */
languageRouter.put('/api/language', async (req, res) => {
  const { language } = choice.parse(req.body);
  // In der Demo gibt es pro Sprache eine eigene Gemeinde mit Beispieldaten
  if (isDemo(req.user?.tenant)) {
    setLanguageCookie(res, language);
    await enterDemo(res, language ?? detectGuestLanguage(req.ip, req.headers['accept-language']));
    return void res.json({ ok: true });
  }
  if (req.user) await prisma.user.update({ where: { id: req.user.id }, data: { language } });
  // Auf „automatisch“ zurück: auch eine frühere Wahl ohne Anmeldung vergessen
  if (!req.user || !language) setLanguageCookie(res, language);
  res.json({ ok: true });
});

languageRouter.get('/api/tenant/language', requireAdmin, (req, res) => {
  const { tenant } = req.user!;
  res.json({ choice: isLanguage(tenant.language) ? tenant.language : null, automatic: detectedTenantLanguage(tenant) });
});

languageRouter.put('/api/tenant/language', requireAdmin, async (req, res) => {
  const { language } = choice.parse(req.body);
  await prisma.tenant.update({ where: { id: tid(req) }, data: { language } });
  res.json({ ok: true });
});

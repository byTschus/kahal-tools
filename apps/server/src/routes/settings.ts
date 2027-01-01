import { Router, type NextFunction, type Request, type Response } from 'express';
import { requireUser, tid } from '../auth/middleware.js';
import { tr } from '../lib/i18n.js';
import { HttpError } from '../lib/http.js';
import { can, type ToolKey } from '../permissions.js';
import { syncFeed } from '../services/podcasts.js';
import { getSettings, isSettingsKey, saveSettings, type SettingsKey } from '../settings.js';

export const settingsRouter = Router();

/** planning-Einstellungen: nur Admins; Tool-Einstellungen: Recht "settings" des Tools */
function checkAccess(req: Request, key: SettingsKey, write: boolean) {
  if (key === 'planning') {
    if (write && !req.user!.isAdmin) throw new HttpError(403, tr('Nur für Administratoren'));
    return;
  }
  if (!can(req.perms!, key as ToolKey, write ? 'settings' : 'view')) throw new HttpError(403, tr('Keine Berechtigung'));
}

function settingsKey(req: Request, _res: Response, next: NextFunction) {
  if (!isSettingsKey(String(req.params.tool))) throw new HttpError(404, tr('Unbekanntes Tool'));
  next();
}

/**
 * Automatiken (Livestream, Podcast): Das Planungstool wird im Namen einer Person gelesen. Beim Einschalten (oder mit
 * auto.takeOver) übernimmt die speichernde Person; sonst bleibt die bisherige. Der Client kann userId nicht setzen.
 */
async function withAutoUser(req: Request, key: 'livestream' | 'podcast') {
  const body = (req.body ?? {}) as { auto?: { enabled?: boolean; takeOver?: boolean; userId?: string } };
  const prev = (await getSettings(tid(req), key)).auto;
  if (!body.auto) return { ...body, auto: prev };
  const { takeOver, ...auto } = body.auto;
  let userId = prev.userId;
  if (auto.enabled && (!prev.enabled || !prev.userId || takeOver)) {
    if (!can(req.perms!, key, 'create'))
      throw new HttpError(403, tr('Zum Einschalten der Automatik braucht es das Recht, {what} zu erstellen', { what: key === 'podcast' ? tr('Podcasts') : tr('Livestreams') }));
    if (!req.user!.planningAuth) throw new HttpError(400, tr('Bitte zuerst neu beim Planungstool anmelden'));
    userId = req.user!.id;
  }
  return { ...body, auto: { ...auto, userId } };
}

settingsRouter.get('/api/settings/:tool', requireUser, settingsKey, async (req, res) => {
  const key = String(req.params.tool) as SettingsKey;
  checkAccess(req, key, false);
  res.json(await getSettings(tid(req), key));
});

settingsRouter.put('/api/settings/:tool', requireUser, settingsKey, async (req, res) => {
  const key = String(req.params.tool) as SettingsKey;
  checkAccess(req, key, true);
  let body = key === 'livestream' || key === 'podcast' ? await withAutoUser(req, key) : req.body;
  // Den Link der Meldeseite vergibt nur der Server
  if (key === 'material') body = { ...body, reportToken: (await getSettings(tid(req), 'material')).reportToken };
  const saved = await saveSettings(tid(req), key, body);
  // Feed-Angaben geändert: feed.xml beim nächsten Worker-Lauf aktualisieren
  if (key === 'podcast') await syncFeed(tid(req));
  res.json(saved);
});

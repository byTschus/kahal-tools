import { tr } from '../lib/i18n.js';
import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin, tid } from '../auth/middleware.js';
import { HttpError } from '../lib/http.js';
import { getIntegration } from '../services/integrations.js';
import { getLifecycleSettings } from '../services/operatorSettings.js';
import { deleteTenant, restoreTenant } from '../services/tenantLifecycle.js';

/** Die eigene Gemeinde löschen und wiederherstellen (Administratoren der Gemeinde) */
export const tenantRouter = Router();

/** Was vor dem Löschen angezeigt wird: Frist und was ausserhalb von kahal.tools liegen bleibt */
tenantRouter.get('/api/tenant/deletion-info', requireAdmin, async (req, res) => {
  const [{ restoreDays }, streaming, host] = await Promise.all([getLifecycleSettings(), getIntegration(tid(req), 'streaming'), getIntegration(tid(req), 'podcastHost')]);
  res.json({ restoreDays, streaming: Boolean(streaming), podcastHost: Boolean(host) });
});

tenantRouter.post('/api/tenant/delete', requireAdmin, async (req, res) => {
  const { name } = z.object({ name: z.string() }).parse(req.body);
  if (name.trim() !== req.user!.tenant.name.trim()) throw new HttpError(400, tr('Der eingegebene Name stimmt nicht überein'));
  const result = await deleteTenant(tid(req), req.user!.name);
  if (!result) throw new HttpError(409, tr('Die Gemeinde ist bereits gelöscht'));
  res.json({ purgeAt: result.purgeAt });
});

/** Ohne requireAdmin: Das lässt bei einer gelöschten Gemeinde niemanden durch */
tenantRouter.post('/api/tenant/restore', async (req, res) => {
  const user = req.user;
  if (!user) throw new HttpError(401, tr('Nicht angemeldet'), 'unauthenticated');
  if (!user.isAdmin || user.status !== 'active') throw new HttpError(403, tr('Nur ein Administrator kann die Gemeinde wiederherstellen'));
  if (user.tenant.suspendedAt) throw new HttpError(403, tr('Die Gemeinde ist vom Betreiber gesperrt und kann nur von ihm wiederhergestellt werden'));
  if (!(await restoreTenant(user.tenantId))) throw new HttpError(409, tr('Die Frist zum Wiederherstellen ist abgelaufen'));
  res.json({ ok: true });
});

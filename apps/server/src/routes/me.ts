import { msg, tr } from '../lib/i18n.js';
import { Router } from 'express';
import { HttpError } from '../lib/http.js';
import { findPlanningProvider } from '../providers/planning/index.js';
import { isDemo, isLive, tenantStatus } from '../services/tenantState.js';
import { ACTIONS, TOOLS } from '../permissions.js';

export const meRouter = Router();

meRouter.get('/api/me', (req, res) => {
  const user = req.user;
  if (!user) throw new HttpError(401, tr('Nicht angemeldet'), 'unauthenticated');
  const provider = findPlanningProvider(user.tenant.planningProvider);
  const live = isLive(user.tenant);
  res.json({
    user: { id: user.id, name: user.name, email: user.email, avatarUrl: user.avatarUrl, isAdmin: user.isAdmin, status: user.status },
    tenant: {
      id: user.tenant.id,
      name: user.tenant.name,
      slug: user.tenant.slug,
      provider: user.tenant.planningProvider,
      providerLabel: provider?.label ?? user.tenant.planningProvider,
      /** Wie die Quellen der Pläne dort heissen ("Service Types", "Kalender") */
      sourceLabel: tr(provider?.sourceLabel ?? msg('Quellen')),
      timeZone: user.tenant.timeZone,
      /** Öffentliche Demo: alles ansehen, nichts speichern */
      demo: isDemo(user.tenant),
      /** Gesetzt, wenn die Gemeinde gelöscht oder gesperrt ist: Dann sieht man nur noch das */
      blocked: live
        ? null
        : {
            status: tenantStatus(user.tenant),
            deletedAt: user.tenant.deletedAt,
            deletedBy: user.tenant.deletedBy,
            purgeAt: user.tenant.purgeAt,
            reason: user.tenant.suspendReason,
            suspended: Boolean(user.tenant.suspendedAt),
            canRestore: tenantStatus(user.tenant) === 'deleted' && !user.tenant.suspendedAt && user.isAdmin && user.status === 'active',
          },
    },
    permissions: user.status === 'active' && live ? req.perms : {},
    tools: TOOLS.map((t) => ({ ...t, label: tr(t.label) })),
    actions: ACTIONS.map((a) => ({ ...a, label: tr(a.label) })),
  });
});

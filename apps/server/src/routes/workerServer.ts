import { Router } from 'express';
import { requirePerm, tid } from '../auth/middleware.js';
import { prisma } from '../db.js';
import { isDemo } from '../services/tenantState.js';
import { workerServerStatus } from '../services/workerServer.js';

/**
 * Status des gemeinsamen Worker-Servers für die Gemeinden, nur zum Lesen. Starten und stoppen kann ihn nur der
 * Betreiber (/api/operator/worker-server); sonst läuft er automatisch, sobald ein Podcast wartet.
 * Bewusst ohne Name der Instanz und ohne Fehlermeldungen von OpenStack: Das geht nur den Betreiber etwas an.
 */
export const workerServerRouter = Router();

export type WorkerServerPhase = 'running' | 'starting' | 'stopping' | 'stopped' | 'unknown';

export function phaseOf(server: { status: string; taskState: string | null } | null): WorkerServerPhase {
  if (!server) return 'unknown';
  if (server.taskState === 'powering-on' || server.taskState === 'unshelving' || server.status === 'BUILD') return 'starting';
  if (server.taskState === 'powering-off' || server.taskState?.startsWith('shelving')) return 'stopping';
  if (server.status === 'ACTIVE') return 'running';
  if (server.status === 'SHUTOFF' || server.status.startsWith('SHELVED')) return 'stopped';
  return 'unknown';
}

workerServerRouter.get('/api/worker-server', requirePerm('podcast', 'settings'), async (req, res) => {
  // Die Demo ist öffentlich: nichts über den echten Server zeigen
  const s = isDemo(req.user!.tenant) ? null : await workerServerStatus();
  if (!s?.enabled) {
    res.json({ enabled: false });
    return;
  }
  // Eigene Podcasts, die auf den Worker warten (Aufträge anderer Gemeinden bleiben unsichtbar)
  const waiting = await prisma.job.count({ where: { tenantId: tid(req), status: { in: ['queued', 'processing'] }, type: { not: 'podcast.feed' } } });
  res.json({ enabled: true, phase: phaseOf(s.server), autoStart: s.autoStart, autoStop: s.autoStop, idleMinutes: s.idleMinutes, waiting });
});

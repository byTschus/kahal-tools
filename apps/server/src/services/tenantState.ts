import type { Tenant } from '@prisma/client';
import { prisma } from '../db.js';

/** Zustand einer Gemeinde: gesperrt oder zum Löschen vorgemerkt heisst, dass nichts mehr läuft und niemand mehr Daten sieht. */

/** Prisma-Bedingung für Gemeinden in Betrieb. Alles, was ohne Anmeldung läuft (Zeitplan, Worker, öffentliche Seiten), filtert damit. */
export const LIVE_TENANT = { deletedAt: null, suspendedAt: null, purgeStartedAt: null } as const;

type StateFields = Pick<Tenant, 'deletedAt' | 'suspendedAt' | 'purgeStartedAt' | 'inactivityWarnedAt'>;

export const isLive = (t: Pick<StateFields, 'deletedAt' | 'suspendedAt' | 'purgeStartedAt'>) => !t.deletedAt && !t.suspendedAt && !t.purgeStartedAt;

export type TenantStatus = 'active' | 'warned' | 'suspended' | 'deleted' | 'purging';

export function tenantStatus(t: StateFields): TenantStatus {
  if (t.purgeStartedAt) return 'purging';
  if (t.deletedAt) return 'deleted';
  if (t.suspendedAt) return 'suspended';
  return t.inactivityWarnedAt ? 'warned' : 'active';
}

/** Frisch aus der Datenbank (für länger laufende Automatiken) */
export async function isTenantLive(tenantId: string) {
  return (await prisma.tenant.count({ where: { id: tenantId, ...LIVE_TENANT } })) > 0;
}

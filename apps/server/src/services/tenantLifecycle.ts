import { currentLanguage, tr, withLanguage } from '../lib/i18n.js';
import { userLanguage } from './language.js';
import type { Prisma, Tenant } from '@prisma/client';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { formatDate } from '../lib/template.js';
import { parkJobs } from './jobs.js';
import { sendMail } from './mail.js';
import { composeMail, firstNameOf } from './mailTemplates.js';
import { getLifecycleSettings } from './operatorSettings.js';
import { AUTOMATED_TENANT, isLive, LIVE_TENANT } from './tenantState.js';
import { manageWorkerServer } from './workerServer.js';

/**
 * Lebenszyklus einer Gemeinde: sperren, löschen, wiederherstellen, Warnung bei Inaktivität, endgültig löschen.
 *
 * Endgültig gelöscht wird nur in zwei Fällen:
 * - jemand hat die Gemeinde gelöscht und purgeAt ist erreicht, oder
 * - eine Warnung wurde verschickt (inactivityWarnedAt), seither war niemand da und inactivityPurgeAt ist erreicht.
 * Beide Daten werden beim Löschen bzw. Warnen festgelegt und stehen in der E-Mail; spätere Änderungen der Fristen ändern sie nicht.
 */

const HOUR = 3600_000;

export const addDays = (date: Date, days: number) => new Date(date.getTime() + days * 24 * HOUR);

/** Kalendermonate zurück; den 31. gibt es nicht überall, dann gilt der letzte Tag des Monats */
export function monthsBefore(date: Date, months: number) {
  const d = new Date(date);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - months);
  d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
  return d;
}

const NO_WARNING = { inactivityWarnedAt: null, inactivityPurgeAt: null, inactivityTriedAt: null, inactivityError: null } as const;

/** Benutzung festhalten (höchstens stündlich); eine Warnung wegen Inaktivität ist damit hinfällig */
export async function touchTenant(tenant: Tenant, now = new Date()) {
  if (!isLive(tenant)) return;
  if (!tenant.inactivityWarnedAt && now.getTime() - tenant.lastActiveAt.getTime() < HOUR) return;
  await prisma.tenant.updateMany({ where: { id: tenant.id, ...LIVE_TENANT }, data: { lastActiveAt: now, ...NO_WARNING } });
}

export type SendMail = typeof sendMail;
const longDate = (date: Date, timeZone: string) => formatDate(date, currentLanguage() === 'en' ? 'd MMMM yyyy' : 'd. MMMM yyyy', timeZone, currentLanguage());
const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** E-Mail an alle aktiven Administratoren. Gilt als verschickt, wenn sie bei mindestens einer Person angenommen wurde. */
async function mailAdmins(tenant: Tenant, key: 'inactivityWarning' | 'tenantDeleted', vars: () => Record<string, string>, send: SendMail): Promise<{ sent: number; error: string | null }> {
  const admins = await prisma.user.findMany({ where: { tenantId: tenant.id, isAdmin: true, status: 'active' }, select: { name: true, email: true, language: true } });
  const withMail = admins.filter((a) => a.email?.includes('@'));
  if (!withMail.length) return { sent: 0, error: tr('Kein aktiver Administrator mit E-Mail-Adresse') };
  let sent = 0;
  let error: string | null = null;
  for (const a of withMail) {
    try {
      const mail = await withLanguage(userLanguage(a, tenant), () => composeMail(key, { gemeinde: tenant.name, vorname: firstNameOf(a.name), ...vars() }, `${config.appUrl}/login/${tenant.slug}`));
      await send({ to: a.email!, ...mail });
      sent++;
    } catch (err) {
      error = messageOf(err);
      console.warn(`[gemeinden] ${tenant.id}: E-Mail "${key}" fehlgeschlagen:`, error);
    }
  }
  return { sent, error };
}

// ----- Löschen, wiederherstellen, sperren -----

/** Gemeinde zum Löschen vormerken. Liefert null, wenn sie schon gelöscht ist. */
export async function deleteTenant(tenantId: string, by: string, opts: { now?: Date; send?: SendMail } = {}) {
  const now = opts.now ?? new Date();
  const { restoreDays } = await getLifecycleSettings();
  const purgeAt = addDays(now, restoreDays);
  const { count } = await prisma.tenant.updateMany({
    where: { id: tenantId, deletedAt: null, purgeStartedAt: null },
    data: { deletedAt: now, deletedBy: by.slice(0, 190), purgeAt, ...NO_WARNING },
  });
  if (!count) return null;
  console.log(`[gemeinden] ${tenantId}: gelöscht, wiederherstellbar bis ${purgeAt.toISOString()}`);
  await parkJobs(tenantId);
  const tenant = await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId } });
  const mail = await mailAdmins(tenant, 'tenantDeleted', () => ({ person: by, loeschdatum: longDate(purgeAt, tenant.timeZone), tage: String(restoreDays) }), opts.send ?? sendMail);
  return { purgeAt, mail };
}

/** Wiederherstellen, solange die Frist läuft. false = zu spät oder gar nicht gelöscht */
export async function restoreTenant(tenantId: string, now = new Date()) {
  const { count } = await prisma.tenant.updateMany({
    where: { id: tenantId, deletedAt: { not: null }, purgeStartedAt: null, purgeAt: { gt: now } },
    data: { deletedAt: null, deletedBy: null, purgeAt: null, lastActiveAt: now, ...NO_WARNING },
  });
  if (!count) return false;
  console.log(`[gemeinden] ${tenantId}: wiederhergestellt`);
  void manageWorkerServer();
  return true;
}

export async function suspendTenant(tenantId: string, reason: string | null, now = new Date()) {
  const { count } = await prisma.tenant.updateMany({ where: { id: tenantId, purgeStartedAt: null }, data: { suspendedAt: now, suspendReason: reason, ...NO_WARNING } });
  if (count) await parkJobs(tenantId);
  return count > 0;
}

/** Sperre aufheben. Während der Sperre konnte niemand arbeiten, die Inaktivität zählt deshalb neu. */
export async function unsuspendTenant(tenantId: string, now = new Date()) {
  const { count } = await prisma.tenant.updateMany({ where: { id: tenantId, purgeStartedAt: null }, data: { suspendedAt: null, suspendReason: null, lastActiveAt: now } });
  if (count) void manageWorkerServer();
  return count > 0;
}

// ----- Inaktive Gemeinden warnen -----

async function warnInactive(now: Date, send: SendMail) {
  const { inactiveMonths, warnDays } = await getLifecycleSettings();
  const tenants = await prisma.tenant.findMany({
    where: {
      ...AUTOMATED_TENANT,
      inactivityWarnedAt: null,
      lastActiveAt: { lt: monthsBefore(now, inactiveMonths) },
      // Nach einem Fehler täglich erneut versuchen
      OR: [{ inactivityTriedAt: null }, { inactivityTriedAt: { lte: addDays(now, -1) } }],
    },
  });
  for (const tenant of tenants) {
    const purgeAt = addDays(now, warnDays);
    const { sent, error } = await mailAdmins(
      tenant,
      'inactivityWarning',
      () => ({ inaktivSeit: longDate(tenant.lastActiveAt, tenant.timeZone), loeschdatum: longDate(purgeAt, tenant.timeZone), tage: String(warnDays) }),
      send,
    );
    // Nur wenn inzwischen niemand da war. Die Frist beginnt erst mit einer verschickten Warnung.
    await prisma.tenant.updateMany({
      where: { id: tenant.id, ...LIVE_TENANT, lastActiveAt: tenant.lastActiveAt },
      data: sent
        ? { inactivityWarnedAt: now, inactivityPurgeAt: purgeAt, inactivityTriedAt: now, inactivityError: null }
        : { inactivityTriedAt: now, inactivityError: (error ?? tr('Unbekannter Fehler')).slice(0, 500) },
    });
    console.log(`[gemeinden] ${tenant.id}: inaktiv, Warnung ${sent ? `verschickt, Löschung ab ${purgeAt.toISOString()}` : `nicht verschickt (${error})`}`);
  }
}

// ----- Endgültig löschen -----

const dueForPurge = (now: Date): Prisma.TenantWhereInput => ({
  purgeStartedAt: null,
  OR: [
    { deletedAt: { not: null }, purgeAt: { lte: now } },
    { deletedAt: null, suspendedAt: null, inactivityWarnedAt: { not: null }, inactivityPurgeAt: { lte: now }, lastActiveAt: { lt: prisma.tenant.fields.inactivityWarnedAt } },
  ],
});

async function purgeDue(now: Date) {
  // In einem Schritt markieren: Wer im letzten Moment wiederherstellt oder sich anmeldet, gewinnt oder verliert eindeutig
  await prisma.tenant.updateMany({ where: dueForPurge(now), data: { purgeStartedAt: now } });
  // Auch abgebrochene Löschungen fortsetzen
  for (const { id } of await prisma.tenant.findMany({ where: { purgeStartedAt: { not: null } }, select: { id: true } })) {
    try {
      await purgeTenantData(id);
      console.log(`[gemeinden] ${id}: endgültig gelöscht`);
    } catch (err) {
      console.error(`[gemeinden] ${id}: endgültiges Löschen fehlgeschlagen, wird wiederholt:`, messageOf(err));
    }
  }
}

/** In kleinen Portionen löschen, damit die Datenbank nicht an einer riesigen Transaktion mit Dateien hängt */
async function inBatches(next: () => Promise<{ id: string }[]>, remove: (ids: string[]) => Promise<unknown>) {
  for (let rows = await next(); rows.length; rows = await next()) await remove(rows.map((r) => r.id));
}

/**
 * Löscht alle Daten einer Gemeinde. Nur für Gemeinden mit purgeStartedAt.
 * Die meisten Tabellen fallen mit dem Tenant weg (onDelete: Cascade). Vorher von Hand: grosse Dateien und Tabellen,
 * die sich mit Restrict schützen (Wiki-Bereich mit Seiten, Passwort-Kategorie mit Einträgen).
 * tenantLifecycle.test.ts prüft, dass keine Tabelle vergessen geht, auch keine später hinzugefügte.
 */
async function purgeTenantData(tenantId: string) {
  const where = { tenantId };
  const page = { where, select: { id: true }, take: 20 } as const;
  await inBatches(() => prisma.wikiFile.findMany(page), (ids) => prisma.wikiFile.deleteMany({ where: { id: { in: ids } } }));
  await inBatches(() => prisma.articleFile.findMany(page), (ids) => prisma.articleFile.deleteMany({ where: { id: { in: ids } } }));
  await inBatches(() => prisma.defectReportFile.findMany(page), (ids) => prisma.defectReportFile.deleteMany({ where: { id: { in: ids } } }));
  await inBatches(() => prisma.rentalDocument.findMany(page), (ids) => prisma.rentalDocument.deleteMany({ where: { id: { in: ids } } }));
  await inBatches(() => prisma.wikiPage.findMany(page), (ids) => prisma.wikiPage.deleteMany({ where: { id: { in: ids } } }));
  await prisma.wikiSpace.deleteMany({ where });
  await prisma.passwordEntry.deleteMany({ where });
  await prisma.passwordCategory.deleteMany({ where });
  await prisma.tenant.deleteMany({ where: { id: tenantId, purgeStartedAt: { not: null } } });
}

let busy = false;

/** Vom Zeitplan aufgerufen. now und send sind für Tests austauschbar. */
export async function processLifecycle(opts: { now?: Date; send?: SendMail } = {}) {
  if (busy) return;
  busy = true;
  try {
    const now = opts.now ?? new Date();
    await purgeDue(now);
    await warnInactive(now, opts.send ?? sendMail);
  } finally {
    busy = false;
  }
}

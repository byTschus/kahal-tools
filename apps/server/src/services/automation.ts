import { msg, tr, withLanguage } from '../lib/i18n.js';
import type { Prisma } from '@prisma/client';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { can, effectivePermissions } from '../permissions.js';
import { mailEnabled, sendMail } from './mail.js';
import { LANGUAGE_FIELDS, userLanguage } from './language.js';
import { isLive } from './tenantState.js';
import { composeMail, firstNameOf } from './mailTemplates.js';

/** Gemeinsames für die Automatiken (Livestreams aus Plänen, Podcasts aus Livestreams) */

export type AutoTool = 'livestream' | 'podcast';

const LABEL: Record<AutoTool, { plural: string; page: string }> = {
  livestream: { plural: msg('Livestream(s)'), page: 'livestream' },
  podcast: { plural: msg('Podcast(s)'), page: 'podcast' },
};

export interface AutoLogEntry {
  /** Plan-ID (Livestreams) bzw. Video-ID (Podcasts) */
  planId: string;
  title: string;
  startsAt: string | null;
  action: 'created' | 'skipped' | 'failed' | 'planned';
  reason?: string;
  streamTitle?: string;
  scheduledStart?: string | null;
  url?: string;
}

export interface AutoRunResult {
  created: number;
  skipped: number;
  error?: string;
  log: AutoLogEntry[];
}

/** Die Person, in deren Namen die Automatik läuft (oder ein Fehlertext) */
export async function responsibleUser(tenantId: string, userId: string, tool: 'livestream' | 'podcast') {
  if (!userId) return { error: tr('Keine verantwortliche Person hinterlegt. Bitte die Automatik in den Einstellungen neu speichern.') } as const;
  const user = await prisma.user.findFirst({ where: { id: userId, tenantId }, include: { tenant: true, groups: { include: { group: true } } } });
  if (user && !isLive(user.tenant)) return { error: tr('Die Gemeinde ist gesperrt oder gelöscht') } as const;
  if (!user || user.status !== 'active') return { error: tr('Die verantwortliche Person ist nicht mehr aktiv. Bitte die Automatik neu speichern.') } as const;
  if (!can(effectivePermissions(user), tool, 'create'))
    return { error: tr('{name} darf keine {text} mehr erstellen. Bitte die Automatik neu speichern.', { name: user.name, text: tool === 'podcast' ? tr('Podcasts') : tr('Livestreams') }) } as const;
  return { user } as const;
}

export function failedMessage(tool: AutoTool, count: number) {
  return tr('{count} {plural} konnten nicht erstellt werden', { count, plural: tr(LABEL[tool].plural) });
}

/** Lauf im Verlauf speichern */
export async function saveRun(tenantId: string, tool: AutoTool, manual: boolean, startedAt: Date, result: AutoRunResult) {
  await prisma.automationRun.create({
    data: {
      tenantId,
      tool,
      manual,
      startedAt,
      finishedAt: new Date(),
      created: result.created,
      skipped: result.skipped,
      error: result.error ?? null,
      log: result.log as unknown as Prisma.InputJsonValue,
    },
  });
}

/**
 * Fehler per E-Mail an die verantwortliche Person melden (falls SMTP eingerichtet).
 * Derselbe Fehler wird nur einmal gemeldet, solange er beim vorherigen Lauf schon bestand.
 */
export async function notifyError(tenantId: string, tool: AutoTool, result: AutoRunResult, to: { name: string; email: string | null; language: string | null } | null) {
  if (!to?.email || !mailEnabled() || !result.error) return;
  const previous = await prisma.automationRun.findMany({ where: { tenantId, tool, manual: false }, orderBy: { startedAt: 'desc' }, take: 2, select: { error: true } });
  if (previous[1]?.error === result.error) return;
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true, ...LANGUAGE_FIELDS } });
  const language = tenant ? userLanguage(to, tenant) : 'de';
  const details = () => [
    ...result.log.filter((e) => e.action === 'failed').map((e) => `- ${e.title}: ${e.reason}`),
    ...(result.created ? ['', tr('{created} {plural} wurden trotzdem erstellt.', { created: result.created, plural: tr(LABEL[tool].plural) })] : []),
  ].join('\n');
  try {
    const mail = await withLanguage(language, () =>
      composeMail(
        'automationError',
        { vorname: firstNameOf(to.name), gemeinde: tenant?.name ?? '', was: tool === 'podcast' ? tr('Podcasts') : tr('Livestreams'), fehler: result.error!, details: details() },
        `${config.appUrl}/settings/${LABEL[tool].page}`,
      ),
    );
    await sendMail({ to: to.email, ...mail });
  } catch (err) {
    console.warn(`[auto-${tool}] ${tenantId}: E-Mail fehlgeschlagen:`, err instanceof Error ? err.message : err);
  }
}

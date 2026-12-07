import type { Prisma } from '@prisma/client';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { can, effectivePermissions } from '../permissions.js';
import { mailEnabled, sendMail } from './mail.js';

/** Gemeinsames für die Automatiken (Livestreams aus Plänen, Podcasts aus Livestreams) */

export type AutoTool = 'livestream' | 'podcast';

const LABEL: Record<AutoTool, { plural: string; page: string }> = {
  livestream: { plural: 'Livestream(s)', page: 'livestream' },
  podcast: { plural: 'Podcast(s)', page: 'podcast' },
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
  if (!userId) return { error: 'Keine verantwortliche Person hinterlegt. Bitte die Automatik in den Einstellungen neu speichern.' } as const;
  const user = await prisma.user.findFirst({ where: { id: userId, tenantId }, include: { tenant: true, groups: { include: { group: true } } } });
  if (!user || user.status !== 'active') return { error: 'Die verantwortliche Person ist nicht mehr aktiv. Bitte die Automatik neu speichern.' } as const;
  if (!can(effectivePermissions(user), tool, 'create'))
    return { error: `${user.name} darf keine ${tool === 'podcast' ? 'Podcasts' : 'Livestreams'} mehr erstellen. Bitte die Automatik neu speichern.` } as const;
  return { user } as const;
}

export function failedMessage(tool: AutoTool, count: number) {
  return `${count} ${LABEL[tool].plural} konnten nicht erstellt werden`;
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
export async function notifyError(tenantId: string, tool: AutoTool, result: AutoRunResult, to: { name: string; email: string | null } | null) {
  if (!to?.email || !mailEnabled() || !result.error) return;
  const previous = await prisma.automationRun.findMany({ where: { tenantId, tool, manual: false }, orderBy: { startedAt: 'desc' }, take: 2, select: { error: true } });
  if (previous[1]?.error === result.error) return;
  const label = LABEL[tool].plural;
  const lines = [
    `Hallo ${to.name}`,
    '',
    `Beim automatischen Erstellen der ${tool === 'podcast' ? 'Podcasts' : 'Livestreams'} in kahal.tools ist ein Fehler aufgetreten:`,
    '',
    result.error,
    ...result.log.filter((e) => e.action === 'failed').map((e) => `- ${e.title}: ${e.reason}`),
    '',
    result.created ? `${result.created} ${label} wurden trotzdem erstellt.` : '',
    `Details: ${config.appUrl}/settings/${LABEL[tool].page}`,
  ].filter((l, i, a) => l !== '' || a[i - 1] !== '');
  const text = lines.join('\n');
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  try {
    await sendMail({
      to: to.email,
      subject: `kahal.tools: Fehler beim automatischen Erstellen der ${tool === 'podcast' ? 'Podcasts' : 'Livestreams'}`,
      text,
      html: `<pre style="font-family:inherit">${esc(text)}</pre>`,
    });
  } catch (err) {
    console.warn(`[auto-${tool}] ${tenantId}: E-Mail fehlgeschlagen:`, err instanceof Error ? err.message : err);
  }
}

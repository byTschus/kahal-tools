import type { Prisma } from '@prisma/client';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { HttpError } from '../lib/http.js';
import { formatDate, render } from '../lib/template.js';
import { can, effectivePermissions } from '../permissions.js';
import type { PlanningEventDetail } from '../providers/planning/types.js';
import { getSettings, type Settings } from '../settings.js';
import { requireStreaming } from './integrations.js';
import { buildStreamDraft, createStream } from './livestreams.js';
import { mailEnabled, sendMail } from './mail.js';
import { linkedEntries } from './planLinks.js';
import { planningClientFor } from './planning.js';

/**
 * Livestreams automatisch aus den kommenden Plänen erstellen.
 * Täglich zur eingestellten Uhrzeit (Zeitzone der Gemeinde) werden die Pläne der nächsten Tage geladen;
 * für jeden Plan ohne Livestream, der die Bedingung erfüllt, wird ein Stream nach den Vorlagen erstellt.
 * Das Planungstool wird im Namen der Person gelesen, die die Automatik eingeschaltet hat.
 */

const TOOL = 'livestream';
const MAX_THUMBNAIL = 2 * 1024 * 1024;

export interface AutoLogEntry {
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

type AutoSettings = Settings<'livestream'>['auto'];

/** Prüft die Bedingung der Automatik für einen Plan; liefert den Grund, falls nicht erfüllt */
export function conditionFails(event: PlanningEventDetail, auto: AutoSettings, timeZone: string): string | null {
  const c = auto.condition;
  if (c.mode === 'item') {
    const needle = c.itemTitle.trim().toLowerCase();
    if (!needle) return null;
    return event.items.some((i) => i.title.toLowerCase().includes(needle)) ? null : `Kein Item „${c.itemTitle.trim()}“ im Plan`;
  }
  if (c.mode === 'variable') {
    if (!c.template.trim()) return null;
    const raw = render(c.template, event.variables, { timeZone }).trim();
    const actual = raw.toLowerCase();
    const expected = c.value.trim().toLowerCase();
    const ok = c.operator === 'notEmpty' ? actual !== '' : c.operator === 'contains' ? actual.includes(expected) : actual === expected;
    if (ok) return null;
    const shown = raw ? `„${raw.slice(0, 60)}“` : 'leer';
    return c.operator === 'notEmpty' ? `${c.template.trim()} ist leer` : `${c.template.trim()} ist ${shown}`;
  }
  return null;
}

/** Lädt das Thumbnail aus der Vorlage und setzt es, falls das Format passt (ohne Zuschneiden) */
async function setThumbnailFromUrl(client: Awaited<ReturnType<typeof requireStreaming>>['client'], videoId: string, url: string): Promise<string | undefined> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    const type = (res.headers.get('content-type') ?? '').split(';')[0].trim();
    if (!res.ok) return 'Thumbnail konnte nicht geladen werden';
    if (type !== 'image/jpeg' && type !== 'image/png') return 'Thumbnail nicht gesetzt (nur JPEG/PNG möglich)';
    const data = Buffer.from(await res.arrayBuffer());
    if (data.length > MAX_THUMBNAIL) return 'Thumbnail nicht gesetzt (Bild grösser als 2 MB)';
    await client.setThumbnail(videoId, data, type);
    return undefined;
  } catch (err) {
    return `Thumbnail nicht gesetzt: ${err instanceof Error ? err.message : err}`;
  }
}

/** Die Person, in deren Namen die Automatik läuft (oder ein Fehlertext) */
async function responsibleUser(tenantId: string, userId: string) {
  if (!userId) return { error: 'Keine verantwortliche Person hinterlegt. Bitte die Automatik in den Einstellungen neu speichern.' } as const;
  const user = await prisma.user.findFirst({ where: { id: userId, tenantId }, include: { tenant: true, groups: { include: { group: true } } } });
  if (!user || user.status !== 'active') return { error: 'Die verantwortliche Person ist nicht mehr aktiv. Bitte die Automatik neu speichern.' } as const;
  if (!can(effectivePermissions(user), 'livestream', 'create'))
    return { error: `${user.name} darf keine Livestreams mehr erstellen. Bitte die Automatik neu speichern.` } as const;
  return { user } as const;
}

/**
 * Ein Lauf der Automatik. dryRun = nur anzeigen, was erstellt würde (wird nicht im Verlauf gespeichert).
 */
export async function runAutoLivestreams(tenantId: string, opts: { dryRun?: boolean; manual?: boolean } = {}): Promise<AutoRunResult> {
  if (opts.dryRun) return runOnce(tenantId, opts);
  if (running.has(tenantId)) throw new HttpError(409, 'Die Automatik läuft gerade, bitte kurz warten');
  running.add(tenantId);
  try {
    return await runOnce(tenantId, opts);
  } finally {
    running.delete(tenantId);
  }
}

const running = new Set<string>();

async function runOnce(tenantId: string, opts: { dryRun?: boolean; manual?: boolean }): Promise<AutoRunResult> {
  const settings = await getSettings(tenantId, 'livestream');
  const auto = settings.auto;
  const run = opts.dryRun ? null : await prisma.automationRun.create({ data: { tenantId, tool: TOOL, manual: Boolean(opts.manual) } });
  const result: AutoRunResult = { created: 0, skipped: 0, log: [] };
  let responsible: { name: string; email: string | null } | null = null;

  try {
    const who = await responsibleUser(tenantId, auto.userId);
    if ('error' in who) throw new Error(who.error);
    const user = who.user;
    responsible = { name: user.name, email: user.email };
    const timeZone = user.tenant.timeZone;
    const streaming = await requireStreaming(tenantId);
    const planning = await planningClientFor(user);

    const now = new Date();
    const sourceIds = auto.sourceIds.length ? auto.sourceIds : (await getSettings(tenantId, 'planning')).sourceIds;
    const events = await planning.listEvents({ from: now, to: new Date(now.getTime() + auto.daysAhead * 86_400_000), sourceIds, limit: 200 });

    const ids = events.map((e) => e.id);
    const linked = await linkedEntries('livestream', tenantId, ids);
    const done = new Set(
      (await prisma.autoCreatedPlan.findMany({ where: { tenantId, tool: TOOL, planId: { in: ids } }, select: { planId: true } })).map((r) => r.planId),
    );

    for (const summary of events) {
      const entry: AutoLogEntry = { planId: summary.id, title: summary.title, startsAt: summary.startsAt, action: 'skipped' };
      result.log.push(entry);
      const link = linked.get(summary.id);
      if (link) {
        entry.reason = `Hat schon einen Livestream („${link.title}“)`;
        continue;
      }
      if (done.has(summary.id)) {
        entry.reason = 'Wurde schon einmal automatisch erstellt (danach gelöscht)';
        continue;
      }
      try {
        const event = await planning.getEvent(summary.id);
        const fails = conditionFails(event, auto, timeZone);
        if (fails) {
          entry.reason = fails;
          continue;
        }
        const draft = buildStreamDraft(event, settings, timeZone);
        entry.streamTitle = draft.title;
        entry.scheduledStart = draft.scheduledStart;
        if (!draft.scheduledStart) {
          entry.reason = 'Keine Startzeit im Plan';
          continue;
        }
        if (new Date(draft.scheduledStart).getTime() < Date.now()) {
          entry.reason = 'Startzeit liegt in der Vergangenheit';
          continue;
        }
        if (!draft.title) {
          entry.reason = 'Titel aus der Vorlage ist leer';
          continue;
        }
        if (opts.dryRun) {
          entry.action = 'planned';
          continue;
        }
        const { broadcast, client, warning } = await createStream(
          tenantId,
          {
            eventId: event.id,
            eventTitle: event.title,
            title: draft.title.slice(0, 100),
            description: draft.description.slice(0, 5000),
            scheduledStart: draft.scheduledStart,
            privacy: draft.privacy,
            playlistId: draft.playlistId,
          },
          user.id,
        );
        await prisma.autoCreatedPlan.upsert({
          where: { tenantId_tool_planId: { tenantId, tool: TOOL, planId: event.id } },
          create: { tenantId, tool: TOOL, planId: event.id, externalId: broadcast.id },
          update: { externalId: broadcast.id },
        });
        const thumbWarning = draft.thumbnailUrl ? await setThumbnailFromUrl(client, broadcast.id, draft.thumbnailUrl) : undefined;
        entry.action = 'created';
        entry.url = broadcast.url;
        entry.reason = [warning, thumbWarning].filter(Boolean).join(' · ') || undefined;
      } catch (err) {
        entry.action = 'failed';
        entry.reason = err instanceof Error ? err.message : String(err);
      }
    }
  } catch (err) {
    result.error = err instanceof Error ? err.message : String(err);
  }

  result.created = result.log.filter((e) => e.action === 'created').length;
  result.skipped = result.log.filter((e) => e.action === 'skipped').length;
  const failed = result.log.filter((e) => e.action === 'failed');
  if (!result.error && failed.length) result.error = `${failed.length} Livestream(s) konnten nicht erstellt werden`;

  if (run) {
    await prisma.automationRun.update({
      where: { id: run.id },
      data: {
        finishedAt: new Date(),
        created: result.created,
        skipped: result.skipped,
        error: result.error ?? null,
        log: result.log as unknown as Prisma.InputJsonValue,
      },
    });
    if (result.error && !opts.manual) await notifyError(tenantId, result, responsible);
  }
  return result;
}

/** Fehler per E-Mail an die verantwortliche Person melden (falls SMTP eingerichtet) */
async function notifyError(tenantId: string, result: AutoRunResult, to: { name: string; email: string | null } | null) {
  if (!to?.email || !mailEnabled()) return;
  const lines = [
    `Hallo ${to.name}`,
    '',
    'Beim automatischen Erstellen der Livestreams in kahal.tools ist ein Fehler aufgetreten:',
    '',
    result.error ?? '',
    ...result.log.filter((e) => e.action === 'failed').map((e) => `- ${e.title}: ${e.reason}`),
    '',
    result.created ? `${result.created} Livestream(s) wurden trotzdem erstellt.` : '',
    `Details: ${config.appUrl}/settings/livestream`,
  ].filter((l, i, a) => l !== '' || a[i - 1] !== '');
  const text = lines.join('\n');
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  try {
    await sendMail({ to: to.email, subject: 'kahal.tools: Fehler beim automatischen Erstellen der Livestreams', text, html: `<pre style="font-family:inherit">${esc(text)}</pre>` });
  } catch (err) {
    console.warn(`[auto-livestreams] ${tenantId}: E-Mail fehlgeschlagen:`, err instanceof Error ? err.message : err);
  }
}

/** Vom Scheduler aufgerufen: alle Gemeinden, deren tägliche Zeit erreicht ist und die heute noch nicht gelaufen sind */
export async function dueAutoLivestreams() {
  const rows = await prisma.toolSetting.findMany({ where: { tool: 'livestream' }, include: { tenant: { select: { timeZone: true } } } });
  const now = new Date();
  for (const row of rows) {
    const auto = (row.data as { auto?: { enabled?: boolean; time?: string } } | null)?.auto;
    if (!auto?.enabled || running.has(row.tenantId)) continue;
    const tz = row.tenant.timeZone;
    if (formatDate(now, 'HH:mm', tz) < (auto.time ?? '08:00')) continue;
    const today = formatDate(now, 'yyyy-MM-dd', tz);
    const last = await prisma.automationRun.findFirst({
      where: { tenantId: row.tenantId, tool: TOOL, manual: false },
      orderBy: { startedAt: 'desc' },
      select: { startedAt: true },
    });
    if (last && formatDate(last.startedAt, 'yyyy-MM-dd', tz) === today) continue;
    const r = await runAutoLivestreams(row.tenantId);
    console.log(`[auto-livestreams] ${row.tenantId}: ${r.created} erstellt, ${r.skipped} übersprungen${r.error ? ` – ${r.error}` : ''}`);
  }
}

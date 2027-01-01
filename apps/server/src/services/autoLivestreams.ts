import { tr, withLanguage } from '../lib/i18n.js';
import { LANGUAGE_FIELDS, tenantLanguage } from './language.js';
import type { Prisma } from '@prisma/client';
import { prisma } from '../db.js';
import { HttpError } from '../lib/http.js';
import { safeFetchImage } from '../lib/safeFetch.js';
import { formatDate, render } from '../lib/template.js';
import type { PlanningEventDetail } from '../providers/planning/types.js';
import { getSettings, type Settings } from '../settings.js';
import { requireStreaming } from './integrations.js';
import { buildStreamDraft, createStream } from './livestreams.js';
import { failedMessage, notifyError, responsibleUser, type AutoLogEntry, type AutoRunResult } from './automation.js';
import { linkedEntries } from './planLinks.js';
import { planningClientFor } from './planning.js';
import { AUTOMATED_TENANT, isTenantLive } from './tenantState.js';

/**
 * Livestreams automatisch aus den kommenden Plänen erstellen.
 * Täglich zur eingestellten Uhrzeit (Zeitzone der Gemeinde) werden die Pläne der nächsten Tage geladen;
 * für jeden Plan ohne Livestream, der die Bedingung erfüllt, wird ein Stream nach den Vorlagen erstellt.
 * Das Planungstool wird im Namen der Person gelesen, die die Automatik eingeschaltet hat.
 */

const TOOL = 'livestream';
const MAX_THUMBNAIL = 2 * 1024 * 1024;

type AutoSettings = Settings<'livestream'>['auto'];

/** Prüft die Bedingung der Automatik für einen Plan; liefert den Grund, falls nicht erfüllt */
export function conditionFails(event: PlanningEventDetail, auto: AutoSettings, timeZone: string): string | null {
  const c = auto.condition;
  if (c.mode === 'item') {
    const needle = c.itemTitle.trim().toLowerCase();
    if (!needle) return null;
    return event.items.some((i) => i.title.toLowerCase().includes(needle)) ? null : tr('Kein Item „{value}“ im Plan', { value: c.itemTitle.trim() });
  }
  if (c.mode === 'variable') {
    if (!c.template.trim()) return null;
    const raw = render(c.template, event.variables, { timeZone }).trim();
    const actual = raw.toLowerCase();
    const expected = c.value.trim().toLowerCase();
    const ok = c.operator === 'notEmpty' ? actual !== '' : c.operator === 'contains' ? actual.includes(expected) : actual === expected;
    if (ok) return null;
    const shown = raw ? tr('„{text}“', { text: raw.slice(0, 60) }) : tr('leer');
    return c.operator === 'notEmpty' ? tr('{value} ist leer', { value: c.template.trim() }) : tr('{value} ist {shown}', { value: c.template.trim(), shown });
  }
  return null;
}

/** Lädt das Thumbnail aus der Vorlage und setzt es, falls das Format passt (ohne Zuschneiden) */
async function setThumbnailFromUrl(client: Awaited<ReturnType<typeof requireStreaming>>['client'], videoId: string, url: string): Promise<string | undefined> {
  try {
    // Die Adresse stammt aus dem Plan: geschützt laden (keine internen Adressen, Grössenlimit)
    const img = await safeFetchImage(url, { maxBytes: 20 * 1024 * 1024, types: ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'] });
    if (img.contentType !== 'image/jpeg' && img.contentType !== 'image/png') return tr('Thumbnail nicht gesetzt (nur JPEG/PNG möglich)');
    if (img.data.length > MAX_THUMBNAIL) return tr('Thumbnail nicht gesetzt (Bild grösser als 2 MB)');
    await client.setThumbnail(videoId, img.data, img.contentType);
    return undefined;
  } catch (err) {
    return tr('Thumbnail nicht gesetzt: {text}', { text: err instanceof Error ? err.message : err });
  }
}

/**
 * Ein Lauf der Automatik. dryRun = nur anzeigen, was erstellt würde (wird nicht im Verlauf gespeichert).
 */
export async function runAutoLivestreams(tenantId: string, opts: { dryRun?: boolean; manual?: boolean } = {}): Promise<AutoRunResult> {
  if (opts.dryRun) return runOnce(tenantId, opts);
  if (running.has(tenantId)) throw new HttpError(409, tr('Die Automatik läuft gerade, bitte kurz warten'));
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
  let responsible: { name: string; email: string | null; language: string | null } | null = null;

  try {
    const who = await responsibleUser(tenantId, auto.userId, 'livestream');
    if ('error' in who) throw new Error(who.error);
    const user = who.user;
    responsible = { name: user.name, email: user.email, language: user.language };
    const timeZone = user.tenant.timeZone;
    await requireStreaming(tenantId);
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
        entry.reason = tr('Hat schon einen Livestream („{title}“)', { title: link.title });
        continue;
      }
      if (done.has(summary.id)) {
        entry.reason = tr('Wurde schon einmal automatisch erstellt (danach gelöscht)');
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
          entry.reason = tr('Keine Startzeit im Plan');
          continue;
        }
        if (new Date(draft.scheduledStart).getTime() < Date.now()) {
          entry.reason = tr('Startzeit liegt in der Vergangenheit');
          continue;
        }
        if (!draft.title) {
          entry.reason = tr('Titel aus der Vorlage ist leer');
          continue;
        }
        if (opts.dryRun) {
          entry.action = 'planned';
          continue;
        }
        // Während des Laufs gesperrt oder gelöscht: nichts mehr anlegen
        if (!(await isTenantLive(tenantId))) {
          result.log.pop();
          break;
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
  if (!result.error && failed.length) result.error = failedMessage('livestream', failed.length);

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
    if (result.error && !opts.manual) await notifyError(tenantId, 'livestream', result, responsible);
  }
  return result;
}

/** Vom Scheduler aufgerufen: alle Gemeinden, deren tägliche Zeit erreicht ist und die heute noch nicht gelaufen sind */
export async function dueAutoLivestreams() {
  const rows = await prisma.toolSetting.findMany({ where: { tool: 'livestream', tenant: AUTOMATED_TENANT }, include: { tenant: { select: LANGUAGE_FIELDS } } });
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
    const r = await withLanguage(tenantLanguage(row.tenant), () => runAutoLivestreams(row.tenantId));
    console.log(`[auto-livestreams] ${row.tenantId}: ${r.created} erstellt, ${r.skipped} übersprungen${r.error ? ` – ${r.error}` : ''}`);
  }
}

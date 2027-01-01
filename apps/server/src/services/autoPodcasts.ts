import { tr, withLanguage } from '../lib/i18n.js';
import { LANGUAGE_FIELDS, tenantLanguage } from './language.js';
import { prisma } from '../db.js';
import { HttpError } from '../lib/http.js';
import type { PlanningEventDetail } from '../providers/planning/types.js';
import type { Broadcast } from '../providers/streaming/types.js';
import { getSettings } from '../settings.js';
import { AUTOMATED_TENANT, isTenantLive } from './tenantState.js';
import { failedMessage, notifyError, responsibleUser, saveRun, type AutoLogEntry, type AutoRunResult } from './automation.js';
import { requirePodcastHost, requireStreaming } from './integrations.js';
import { linkedEntries } from './planLinks.js';
import { matchPlans } from './planMatch.js';
import { planningClientFor } from './planning.js';
import { buildPodcastDraft, createPodcast, streamPlan } from './podcastCreate.js';
import { findTriggerText, fmtTime, isTrimmed } from '../lib/podcastTrigger.js';

/**
 * Podcasts automatisch aus vergangenen Livestreams erstellen, sobald ein Auslöser zutrifft:
 * - das Video wurde auf YouTube geschnitten (Videolänge deutlich kürzer als der Stream),
 * - das Video wurde einer bestimmten Playlist hinzugefügt,
 * - in der Videobeschreibung steht ein bestimmter Text (optional mit Zeiten "12:30-55:10").
 * Der Scheduler prüft alle 30 Minuten; Läufe ohne neue Episode werden nicht im Verlauf gespeichert.
 */

const TOOL = 'podcast';
const CHECK_INTERVAL_MS = 30 * 60_000;


/** Ausschnitt anhand eines Plan-Items (Startzeit des Items relativ zum Streamstart) */
function itemRange(event: PlanningEventDetail, b: Broadcast, itemTitle: string, durationSec: number): [number, number] | null {
  const needle = itemTitle.trim().toLowerCase();
  const item = needle ? event.items.find((i) => i.title.toLowerCase().includes(needle) && i.startsAt) : undefined;
  if (!item?.startsAt || !b.actualStart) return null;
  const start = Math.round((new Date(item.startsAt).getTime() - new Date(b.actualStart).getTime()) / 1000);
  const end = item.lengthSec ? start + item.lengthSec : durationSec;
  return [Math.max(0, start), Math.min(durationSec, end)];
}

export async function runAutoPodcasts(tenantId: string, opts: { dryRun?: boolean; manual?: boolean } = {}): Promise<AutoRunResult> {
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
  const startedAt = new Date();
  const settings = await getSettings(tenantId, 'podcast');
  const auto = settings.auto;
  const result: AutoRunResult = { created: 0, skipped: 0, log: [] };
  let responsible: { name: string; email: string | null; language: string | null } | null = null;

  try {
    if (!auto.onTrimmed && !auto.playlistId && !auto.triggerText.trim()) throw new Error(tr('Kein Auslöser eingestellt'));
    const who = await responsibleUser(tenantId, auto.userId, 'podcast');
    if ('error' in who) throw new Error(who.error);
    const user = who.user;
    responsible = { name: user.name, email: user.email, language: user.language };
    const timeZone = user.tenant.timeZone;
    await requirePodcastHost(tenantId);
    const { client, provider } = await requireStreaming(tenantId);

    // Vergangene Livestreams der letzten Tage, die noch keinen Podcast haben
    const minEnd = Date.now() - auto.maxAgeDays * 86_400_000;
    const { items } = await client.listBroadcasts('completed');
    const recent = items.filter((b) => b.actualEnd && new Date(b.actualEnd).getTime() >= minEnd);
    const ids = recent.map((b) => b.id);
    const [existing, done] = await Promise.all([
      prisma.podcast.findMany({ where: { tenantId, sourceVideoId: { in: ids } }, select: { sourceVideoId: true } }),
      prisma.autoCreatedPlan.findMany({ where: { tenantId, tool: TOOL, planId: { in: ids } }, select: { planId: true } }),
    ]);
    const hasPodcast = new Set(existing.map((p) => p.sourceVideoId));
    const wasCreated = new Set(done.map((d) => d.planId));
    const open = recent.filter((b) => !hasPodcast.has(b.id) && !wasCreated.has(b.id));
    for (const b of recent.filter((b) => wasCreated.has(b.id) && !hasPodcast.has(b.id))) {
      result.log.push({ planId: b.id, title: b.title, startsAt: b.actualStart, url: b.url, action: 'skipped', reason: tr('Wurde schon einmal automatisch erstellt (danach gelöscht)') });
    }

    const stats = await client.getStats(open.map((b) => b.id));
    let planning: Awaited<ReturnType<typeof planningClientFor>> | null = null;

    for (const b of open) {
      const entry: AutoLogEntry = { planId: b.id, title: b.title, startsAt: b.actualStart, url: b.url, action: 'skipped' };
      result.log.push(entry);
      try {
        const durationSec = stats[b.id]?.durationSec;
        if (!durationSec) {
          entry.reason = tr('Video wird noch verarbeitet');
          continue;
        }

        // Auslöser prüfen (der Playlist-Abruf kostet YouTube-Kontingent, deshalb zuletzt)
        const trimmed = auto.onTrimmed && isTrimmed(b, durationSec);
        const text = auto.triggerText.trim() ? findTriggerText(b.description, auto.triggerText) : { found: false };
        const inPlaylist = !trimmed && !text.found && auto.playlistId ? await client.isInPlaylist(b.id, auto.playlistId) : false;
        const trigger = trimmed ? tr('auf YouTube geschnitten') : text.found ? tr('„{value}“ in der Beschreibung', { value: auto.triggerText.trim() }) : inPlaylist ? tr('in der Playlist') : null;
        if (!trigger) {
          entry.reason = tr('Kein Auslöser erfüllt');
          continue;
        }

        // Plan: vom Livestream, sonst anhand der Startzeit suchen
        let plan = await streamPlan(tenantId, provider.key, b.id);
        if (!plan) {
          const match = await matchPlans(user, 'podcast', [{ key: b.id, date: new Date(b.actualStart ?? b.scheduledStart ?? b.actualEnd!), hasTime: true, title: b.title }]);
          const m = match.matches.get(b.id);
          if (m) plan = { planId: m.planId, planTitle: m.title };
          else {
            entry.reason = match.error ?? (match.ambiguous.has(b.id) ? tr('Mehrere passende Pläne, bitte von Hand erstellen') : tr('Kein passender Plan gefunden'));
            continue;
          }
        }
        const taken = (await linkedEntries('podcast', tenantId, [plan.planId])).get(plan.planId);
        if (taken) {
          entry.reason = tr('Der Plan hat schon einen Podcast („{title}“)', { title: taken.title });
          continue;
        }
        planning ??= await planningClientFor(user);
        const event = await planning.getEvent(plan.planId);

        // Ausschnitt
        let range: [number, number];
        let cutLabel: string;
        if (trimmed) {
          range = [0, durationSec];
          cutLabel = tr('ganzes geschnittenes Video');
        } else if (text.range) {
          range = [text.range[0], Math.min(durationSec, text.range[1])];
          cutLabel = tr('Zeiten aus der Beschreibung');
        } else if (auto.cut === 'item') {
          const r = itemRange(event, b, auto.itemTitle, durationSec);
          if (!r) {
            entry.reason = tr('Item „{value}“ nicht im Plan gefunden', { value: auto.itemTitle.trim() });
            continue;
          }
          range = r;
          cutLabel = tr('Item „{value}“', { value: auto.itemTitle.trim() });
        } else {
          range = [0, durationSec];
          cutLabel = tr('ganzes Video');
        }
        if (range[1] - range[0] < 10) {
          entry.reason = tr('Ausschnitt zu kurz ({fmtTime}–{fmtTime2})', { fmtTime: fmtTime(range[0]), fmtTime2: fmtTime(range[1]) });
          continue;
        }

        const draft = buildPodcastDraft(b, event, settings, timeZone);
        entry.streamTitle = draft.title;
        entry.reason = tr('Auslöser: {trigger} · {cutLabel} {fmtTime}–{fmtTime2}', { trigger, cutLabel, fmtTime: fmtTime(range[0]), fmtTime2: fmtTime(range[1]) });
        if (opts.dryRun) {
          entry.action = 'planned';
          continue;
        }
        // Während des Laufs gesperrt oder gelöscht: nichts mehr anlegen
        if (!(await isTenantLive(tenantId))) {
          result.log.pop();
          break;
        }
        await createPodcast(
          tenantId,
          {
            provider: provider.key,
            videoId: b.id,
            eventId: plan.planId,
            eventTitle: plan.planTitle ?? event.title,
            title: draft.title,
            speaker: draft.speaker,
            scripture: draft.scripture,
            description: draft.description,
            imageUrl: draft.imageUrl,
            startSec: range[0],
            endSec: range[1],
          },
          user.id,
        );
        await prisma.autoCreatedPlan.upsert({
          where: { tenantId_tool_planId: { tenantId, tool: TOOL, planId: b.id } },
          create: { tenantId, tool: TOOL, planId: b.id, externalId: b.id },
          update: {},
        });
        entry.action = 'created';
      } catch (err) {
        entry.action = 'failed';
        entry.reason = err instanceof Error ? err.message : String(err);
      }
    }
  } catch (err) {
    result.error = err instanceof Error ? err.message : String(err);
  } finally {
    result.created = result.log.filter((e) => e.action === 'created').length;
    result.skipped = result.log.filter((e) => e.action === 'skipped').length;
    const failed = result.log.filter((e) => e.action === 'failed').length;
    if (!result.error && failed) result.error = failedMessage('podcast', failed);
  }

  // Nur Läufe mit Ergebnis im Verlauf speichern (der Scheduler prüft alle 30 Minuten)
  if (!opts.dryRun && (opts.manual || result.created || result.error)) {
    await saveRun(tenantId, 'podcast', Boolean(opts.manual), startedAt, result);
    if (result.error && !opts.manual) await notifyError(tenantId, 'podcast', result, responsible);
  }
  return result;
}

const lastCheck = new Map<string, number>();

/** Vom Scheduler aufgerufen: alle Gemeinden mit eingeschalteter Automatik höchstens alle 30 Minuten prüfen */
export async function dueAutoPodcasts() {
  const rows = await prisma.toolSetting.findMany({ where: { tool: 'podcast', tenant: AUTOMATED_TENANT }, select: { tenantId: true, data: true, tenant: { select: LANGUAGE_FIELDS } } });
  for (const row of rows) {
    const auto = (row.data as { auto?: { enabled?: boolean } } | null)?.auto;
    if (!auto?.enabled || running.has(row.tenantId)) continue;
    if (Date.now() - (lastCheck.get(row.tenantId) ?? 0) < CHECK_INTERVAL_MS) continue;
    lastCheck.set(row.tenantId, Date.now());
    const r = await withLanguage(tenantLanguage(row.tenant), () => runAutoPodcasts(row.tenantId));
    if (r.created || r.error) console.log(`[auto-podcasts] ${row.tenantId}: ${r.created} erstellt${r.error ? ` – ${r.error}` : ''}`);
  }
}

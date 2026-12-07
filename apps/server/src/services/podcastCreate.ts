import { prisma } from '../db.js';
import { render } from '../lib/template.js';
import type { PlanningEventDetail } from '../providers/planning/types.js';
import type { Broadcast } from '../providers/streaming/types.js';
import type { Settings } from '../settings.js';
import { enqueueJob } from './jobs.js';
import { assertPlanFree } from './planLinks.js';
import { nextFileBase, PODCAST_JOB } from './podcasts.js';

/** Plan des Livestreams, aus dem eine Episode geschnitten wird (Livestreams aus kahal.tools haben immer einen) */
export async function streamPlan(tenantId: string, provider: string | null, videoId: string | null) {
  if (!provider || !videoId) return null;
  const stream = await prisma.livestream.findFirst({ where: { tenantId, provider, externalId: videoId }, select: { planId: true, planTitle: true } });
  return stream?.planId ? { planId: stream.planId, planTitle: stream.planTitle } : null;
}

/** Vorschlag für Titel, Sprecher, Beschreibung und Bild aus dem Plan, dem Video und den Vorlagen */
export function buildPodcastDraft(
  broadcast: Pick<Broadcast, 'title' | 'description' | 'actualStart' | 'scheduledStart'>,
  event: PlanningEventDetail | null,
  settings: Settings<'podcast'>,
  timeZone: string,
  freitext = '',
) {
  const date = broadcast.actualStart ?? broadcast.scheduledStart;
  const vars = {
    ...(event?.variables ?? { event: { title: broadcast.title, date } }),
    video: { title: broadcast.title, description: broadcast.description, date },
    freitext,
  };
  const opts = { timeZone };
  const planImageUrl = render(settings.imageTemplate, vars, opts).trim();
  return {
    title: render(settings.titleTemplate, vars, opts).trim() || broadcast.title,
    speaker: render(settings.speakerTemplate, vars, opts).trim(),
    scripture: render(settings.scriptureTemplate, vars, opts).trim(),
    description: render(settings.descriptionTemplate, vars, opts).trim(),
    /** Zur Auswahl beim Erstellen: Bild aus dem Plan (Vorlage) oder Bild des Podcast-Kanals */
    planImageUrl,
    channelImageUrl: settings.feed.imageUrl,
    defaultImage: settings.defaultImage,
    // Vorauswahl gemäss Einstellung, sonst das andere Bild
    imageUrl: (settings.defaultImage === 'channel' ? settings.feed.imageUrl || planImageUrl : planImageUrl || settings.feed.imageUrl) ?? '',
  };
}

export interface NewPodcast {
  provider: string;
  videoId: string;
  eventId: string;
  eventTitle?: string | null;
  title: string;
  speaker: string;
  scripture: string;
  description: string;
  imageUrl: string;
  startSec: number;
  endSec: number;
}

/** Legt die Episode an und reiht sie beim Worker ein. Der Plan des Livestreams hat Vorrang. */
export async function createPodcast(tenantId: string, body: NewPodcast, createdById: string | null) {
  const fixed = await streamPlan(tenantId, body.provider, body.videoId);
  const planId = fixed?.planId ?? body.eventId;
  const planTitle = fixed ? (fixed.planTitle ?? body.eventTitle ?? null) : (body.eventTitle ?? null);
  await assertPlanFree('podcast', tenantId, planId);
  const podcast = await prisma.podcast.create({
    data: {
      tenantId,
      sourceProvider: body.provider,
      sourceVideoId: body.videoId,
      planId,
      planTitle,
      title: body.title.slice(0, 255),
      speaker: body.speaker.slice(0, 190) || null,
      scripture: body.scripture.slice(0, 190) || null,
      description: body.description || null,
      imageUrl: body.imageUrl || null,
      startSec: body.startSec,
      endSec: body.endSec,
      fileName: `${await nextFileBase(tenantId)}.mp3`,
      status: 'queued',
      createdById,
    },
  });
  await enqueueJob(tenantId, PODCAST_JOB, podcast.id);
  return podcast;
}

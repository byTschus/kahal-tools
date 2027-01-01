import { tr } from '../lib/i18n.js';
import { prisma } from '../db.js';
import { render } from '../lib/template.js';
import type { PlanningEventDetail } from '../providers/planning/types.js';
import { getSettings, type Settings } from '../settings.js';
import { requireStreaming } from './integrations.js';
import { resolveStartTime } from './planning.js';

type StreamingClient = Awaited<ReturnType<typeof requireStreaming>>['client'];

/** Vorschlag für einen neuen Livestream aus einem Plan und den Livestream-Einstellungen */
export function buildStreamDraft(event: PlanningEventDetail, settings: Settings<'livestream'>, timeZone: string, freitext = '') {
  const vars = { ...event.variables, freitext };
  const opts = { timeZone };
  const start = resolveStartTime(event, settings);
  return {
    title: render(settings.titleTemplate, vars, opts).trim(),
    description: render(settings.descriptionTemplate, vars, opts).trim(),
    scheduledStart: start.startsAt,
    startSource: start.source,
    privacy: settings.privacy,
    playlistId: settings.playlistId || null,
    thumbnailUrl: render(settings.thumbnailTemplate, vars, opts).trim() || null,
  };
}

/** Fügt den Stream einer Playlist hinzu; ein Fehler verhindert das Speichern nicht, sondern wird gemeldet */
export async function addToPlaylist(client: StreamingClient, videoId: string, playlistId?: string | null) {
  if (!playlistId) return undefined;
  try {
    await client.addToPlaylist(videoId, playlistId);
    return undefined;
  } catch (err) {
    return tr('Der Stream konnte nicht zur Playlist hinzugefügt werden: {text}', { text: err instanceof Error ? err.message : err });
  }
}

export interface NewStream {
  eventId: string;
  eventTitle?: string | null;
  title: string;
  description: string;
  scheduledStart: string;
  privacy: 'public' | 'unlisted' | 'private';
  playlistId?: string | null;
}

/** Erstellt den Stream auf der Plattform, speichert die Plan-Verknüpfung und fügt ihn der Playlist hinzu */
export async function createStream(tenantId: string, body: NewStream, createdById: string | null) {
  const settings = await getSettings(tenantId, 'livestream');
  const { client, provider } = await requireStreaming(tenantId);
  const broadcast = await client.createBroadcast({
    title: body.title,
    description: body.description,
    scheduledStart: new Date(body.scheduledStart).toISOString(),
    privacy: body.privacy,
    streamKeyId: settings.streamKeyId || undefined,
    autoStart: settings.autoStart,
    autoStop: settings.autoStop,
  });
  await prisma.livestream.create({
    data: {
      tenantId,
      provider: provider.key,
      externalId: broadcast.id,
      planId: body.eventId,
      planTitle: body.eventTitle ?? null,
      title: broadcast.title,
      scheduledStart: broadcast.scheduledStart ? new Date(broadcast.scheduledStart) : null,
      status: broadcast.status,
      createdById,
    },
  });
  const warning = await addToPlaylist(client, broadcast.id, body.playlistId);
  return { broadcast, client, warning };
}


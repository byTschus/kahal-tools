import { currentLanguage, type Language } from '../../lib/i18n.js';
import { DEMO, demoReadOnly, demoService, type DemoService } from '../planning/demo.js';
import type { Broadcast, StreamingClient, StreamingProvider, VideoStats } from './types.js';

/** YouTube-Kanal der öffentlichen Demo: erfundene Streams passend zu den Gottesdiensten, ohne Verbindung zu Google */
const PAST = 12;
const MINUTE = 60_000;

/** Kennung beginnt mit "demo-": Die Oberfläche zeigt dafür ein Bild statt des YouTube-Players */
export const demoVideoId = (s: DemoService) => s.planId;

/** Zuschauer schwanken pro Woche ein wenig, aber immer gleich */
export const demoViewers = (s: DemoService) => 34 + ((Math.floor(s.date.getTime() / 86400_000 / 7) * 13) % 27);

function broadcast(s: DemoService, offset: number, language: Language): Broadcast {
  const start = new Date(s.date.getTime() - 5 * MINUTE);
  return {
    id: demoVideoId(s),
    title: `${s.title} | ${s.series}`,
    description: language === 'en' ? `Sermon: ${s.speaker}\n${s.scripture}` : `Predigt: ${s.speaker}\n${s.scripture}`,
    scheduledStart: start.toISOString(),
    actualStart: offset < 0 ? start.toISOString() : null,
    actualEnd: offset < 0 ? new Date(start.getTime() + 75 * MINUTE).toISOString() : null,
    status: offset < 0 ? 'completed' : 'upcoming',
    privacy: 'public',
    thumbnailUrl: s.artwork,
    url: 'https://www.youtube.com/',
  };
}

const readOnly = async (): Promise<never> => {
  throw demoReadOnly();
};

class DemoStreamingClient implements StreamingClient {
  private all() {
    const language = currentLanguage();
    return Array.from({ length: PAST + 1 }, (_, i) => broadcast(demoService(-i, language), -i, language));
  }

  async getAccount() {
    return { id: 'demo', name: 'Demo' };
  }
  async listStreamKeys() {
    return [{ id: 'demo-key', name: 'OBS' }];
  }
  async listPlaylists() {
    return [{ id: 'demo-playlist', name: currentLanguage() === 'en' ? 'Services' : 'Gottesdienste' }];
  }
  async isInPlaylist() {
    return true;
  }
  async listBroadcasts(status: 'upcoming' | 'active' | 'completed' | 'all') {
    return { items: this.all().filter((b) => status === 'all' || b.status === status) };
  }
  async getBroadcast(id: string) {
    return this.all().find((b) => b.id === id) ?? null;
  }
  async getStats(ids: string[]) {
    const stats: Record<string, VideoStats> = {};
    for (let i = 1; i <= PAST; i++) {
      const s = demoService(-i, 'de');
      if (ids.includes(demoVideoId(s))) stats[demoVideoId(s)] = { viewCount: demoViewers(s) * 3, status: 'completed', durationSec: 75 * 60 };
    }
    return stats;
  }
  createPlaylist = readOnly;
  addToPlaylist = readOnly;
  setThumbnail = readOnly;
  createBroadcast = readOnly;
  updateBroadcast = readOnly;
  deleteBroadcast = readOnly;
}

export const demoStreamingProvider: StreamingProvider = {
  key: DEMO,
  label: 'YouTube',
  getAuthorizeUrl: () => '/demo',
  exchangeCode: readOnly,
  createClient: () => new DemoStreamingClient(),
  videoUrl: () => 'https://www.youtube.com/',
};

import type { Broadcast } from '../providers/streaming/types.js';

/** Auslöser der Podcast-Automatik (ohne Abhängigkeiten, damit testbar) */

/** So viel kürzer muss das Video als der Stream sein, damit es als geschnitten gilt */
const TRIM_TOLERANCE_SEC = 120;

/** "1:02:03" / "12:30" -> Sekunden */
function parseTime(text: string): number | null {
  const parts = text.split(':').map(Number);
  if (parts.some((n) => isNaN(n)) || parts.length < 2 || parts.length > 3) return null;
  return parts.reduce((sum, n) => sum * 60 + n, 0);
}

export function fmtTime(sec: number) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  const pad = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/**
 * Sucht den Auslöser-Text in der Beschreibung. Folgen direkt darauf zwei Zeiten (z.B. "#podcast 12:30-55:10"),
 * werden sie als Ausschnitt zurückgegeben.
 */
export function findTriggerText(description: string, trigger: string): { found: boolean; range?: [number, number] } {
  const needle = trigger.trim().toLowerCase();
  if (!needle) return { found: false };
  const idx = description.toLowerCase().indexOf(needle);
  if (idx < 0) return { found: false };
  const rest = description.slice(idx + needle.length);
  const m = rest.match(/^[\s:]*(\d{1,2}(?::\d{1,2}){1,2})\s*(?:-|–|—|bis)\s*(\d{1,2}(?::\d{1,2}){1,2})/i);
  if (!m) return { found: true };
  const start = parseTime(m[1]);
  const end = parseTime(m[2]);
  return start != null && end != null && end > start ? { found: true, range: [start, end] } : { found: true };
}

/** Wurde das Video nach dem Stream auf YouTube gekürzt? */
export function isTrimmed(b: Pick<Broadcast, 'actualStart' | 'actualEnd'>, durationSec: number | undefined) {
  if (!b.actualStart || !b.actualEnd || !durationSec) return false;
  const streamSec = (new Date(b.actualEnd).getTime() - new Date(b.actualStart).getTime()) / 1000;
  return streamSec > 0 && durationSec < streamSec - TRIM_TOLERANCE_SEC;
}


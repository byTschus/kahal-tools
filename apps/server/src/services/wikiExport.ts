import { Zip, ZipDeflate, ZipPassThrough } from 'fflate';
import { tr } from '../lib/i18n.js';

/** Wiki als Ordner mit Markdown-Dateien: Bereich/Seite.md, Unterseiten in Bereich/Seite/, Bilder und Anhänge im Ordner „Dateien“ daneben */

interface ExportPage {
  id: string;
  spaceId: string;
  parentId: string | null;
  title: string;
  content: string;
  editedAt: Date;
  files: { id: string; fileName: string; createdAt: Date }[];
}

export type ExportEntry = { path: string; date: Date } & ({ text: string } | { fileId: string });

/** Name, der unter Windows, macOS und Linux gültig ist */
export function safeName(name: string) {
  const clean = (s: string) => s.replace(/[. ]+$/, '').trim();
  let out = clean(name.normalize('NFC').replace(/[\\/:*?"<>|\p{Cc}]/gu, '_').trim().replace(/^\.+/, ''));
  // Lange Pfade lassen sich unter Windows nicht entpacken; die Dateiendung bleibt
  const ext = /\.[A-Za-z0-9]{1,8}$/.exec(out)?.[0] ?? '';
  const chars = [...out];
  if (chars.length > 60) out = clean(chars.slice(0, 60 - ext.length).join('')) + ext;
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(out)) out = `_${out}`;
  return out || '_';
}

/** Vergibt jeden Namen pro Ordner nur einmal (Gross-/Kleinschreibung zählt nicht) */
function nameGiver() {
  const used = new Set<string>();
  return (dir: string, name: string, ext = '') => {
    for (let i = 1; ; i++) {
      const candidate = i === 1 ? name : `${name} (${i})`;
      const key = `${dir}/${candidate}${ext}`.toLowerCase();
      if (used.has(key)) continue;
      used.add(key);
      return candidate;
    }
  };
}

/** Verweis von einer Datei auf eine andere, für Markdown kodiert */
function relativeLink(from: string, to: string) {
  const a = from.split('/').slice(0, -1);
  const b = to.split('/');
  let same = 0;
  while (same < a.length && same < b.length - 1 && a[same] === b[same]) same++;
  const encode = (s: string) => encodeURIComponent(s).replace(/[()]/g, (c) => (c === '(' ? '%28' : '%29'));
  return [...a.slice(same).map(() => '..'), ...b.slice(same).map(encode)].join('/');
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function wikiExportEntries(spaces: { id: string; name: string }[], pages: ExportPage[], appUrl: string): ExportEntry[] {
  const unique = nameGiver();
  const pathOf = new Map<string, string>();
  const ids = new Set(pages.map((p) => p.id));
  const filesDir = tr('Dateien');
  const placed: { page: ExportPage; path: string }[] = [];

  const place = (page: ExportPage, dir: string) => {
    if (pathOf.has(page.id)) return;
    const base = `${dir}/${unique(dir, safeName(page.title))}`;
    const path = `${base}.md`;
    pathOf.set(page.id, path);
    placed.push({ page, path });
    for (const child of pages) if (child.parentId === page.id) place(child, base);
  };
  for (const space of spaces) {
    const dir = unique('', safeName(space.name));
    unique(dir, filesDir);
    const own = pages.filter((p) => p.spaceId === space.id);
    for (const page of own) if (!page.parentId || !ids.has(page.parentId)) place(page, dir);
    // Sollte es nicht geben (Kreis im Seitenbaum), aber keine Seite darf still fehlen
    for (const page of own) place(page, dir);
    for (const page of own) {
      for (const file of page.files) {
        // Frühere Fassungen von Zeichnungen zeigt auch das Wiki nicht an
        if (file.fileName.endsWith('.excalidraw.png') && !page.content.includes(file.id)) continue;
        const name = safeName(file.fileName);
        const ext = /\.[^.]+$/.exec(name)?.[0] ?? '';
        const folder = `${dir}/${filesDir}`;
        pathOf.set(file.id, `${folder}/${unique(folder, name.slice(0, name.length - ext.length), ext)}${ext}`);
      }
    }
  }

  const link = new RegExp(`(\\]\\(\\s*<?)(?:${escapeRegExp(appUrl)})?/(?:api/wiki/files|wiki)/([\\w-]+)(?:\\?[^)\\s#>]*)?(?=[)\\s#>])`, 'g');
  return placed.flatMap(({ page, path }): ExportEntry[] => {
    const content = page.content.replace(link, (all, before: string, id: string) => {
      const target = pathOf.get(id);
      return target ? `${before}${relativeLink(path, target)}` : all;
    });
    const files = page.files.filter((f) => pathOf.has(f.id));
    const attachments = files.filter((f) => !page.content.includes(f.id));
    const list = attachments.map((f) => `- [${f.fileName.replace(/[[\]\\]/g, '\\$&')}](${relativeLink(path, pathOf.get(f.id)!)})`);
    const text = [`# ${page.title}`, content.trim(), ...(list.length ? [`## ${tr('Anhänge')}`, list.join('\n')] : [])].filter(Boolean).join('\n\n');
    return [{ path, date: page.editedAt, text: `${text}\n` }, ...files.map((f) => ({ path: pathOf.get(f.id)!, date: f.createdAt, fileId: f.id }))];
  });
}

/** ZIP stückweise erzeugen; Dateien werden erst geladen, wenn sie an der Reihe sind */
export async function* zipEntries(entries: ExportEntry[], loadFile: (id: string) => Promise<Uint8Array | null>): AsyncGenerator<Uint8Array> {
  let chunks: Uint8Array[] = [];
  let failed: Error | null = null;
  const zip = new Zip((err, data) => {
    if (err) failed = err;
    else chunks.push(data);
  });
  const take = () => {
    if (failed) throw failed;
    const out = chunks;
    chunks = [];
    return out;
  };
  for (const entry of entries) {
    const data = 'text' in entry ? new TextEncoder().encode(entry.text) : await loadFile(entry.fileId);
    // Inzwischen gelöscht
    if (!data) continue;
    // Bilder und PDF sind schon komprimiert
    const file = 'text' in entry ? new ZipDeflate(entry.path) : new ZipPassThrough(entry.path);
    file.mtime = entry.date;
    zip.add(file);
    file.push(data, true);
    yield* take();
  }
  zip.end();
  yield* take();
}

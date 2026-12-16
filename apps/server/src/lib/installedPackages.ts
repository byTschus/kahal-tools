import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Welche Libraries auf diesem Server wirklich installiert sind. Grundlage ist node_modules/.package-lock.json: Diese
 * Datei schreibt npm nach jeder Installation, sie zeigt also auch ein vergessenes "npm ci" nach einem git pull.
 */

export type Area = 'server' | 'web' | 'dev';

export interface LockEntry {
  version?: string;
  name?: string;
  link?: boolean;
  dev?: boolean;
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
}

interface Manifest {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

/** Direkt verwendete Library */
export interface DirectPackage {
  name: string;
  version: string;
  area: Area;
}

export interface Installed {
  direct: DirectPackage[];
  /** Alle installierten Pakete, auch indirekte: Name → Version → welche direkten Libraries sie mitbringen */
  all: Map<string, Map<string, { via: string[]; dev: boolean }>>;
  node: string;
  /** Ändert sich, sobald sich irgendeine Version ändert */
  fingerprint: string;
}

const nameOf = (path: string, entry: LockEntry) => entry.name ?? path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length);

/** Sucht ein Paket wie Node.js: zuerst im eigenen node_modules, dann Ordner für Ordner nach oben */
function resolve(packages: Record<string, LockEntry>, from: string, name: string): string | null {
  for (let dir = from; ; dir = dir.includes('/') ? dir.slice(0, dir.lastIndexOf('/')) : '') {
    const path = `${dir ? `${dir}/` : ''}node_modules/${name}`;
    if (packages[path] && !packages[path].link) return path;
    if (!dir) return null;
  }
}

const AREA_RANK: Record<Area, number> = { server: 0, web: 1, dev: 2 };

/** manifests: package.json pro Ordner ('' = Wurzel). Der Worker läuft auf einem eigenen Server und fehlt deshalb bewusst. */
export function analyzeInstalled(packages: Record<string, LockEntry>, manifests: Record<string, Manifest>, node: string): Installed {
  const direct = new Map<string, DirectPackage>();
  const reachedBy = new Map<string, Set<string>>();
  const directNames = new Set(Object.values(manifests).flatMap((m) => Object.keys({ ...m.dependencies, ...m.devDependencies })));

  const add = (folder: string, names: Record<string, string> | undefined, area: Area) => {
    for (const name of Object.keys(names ?? {})) {
      const start = resolve(packages, folder, name);
      const version = start && packages[start].version;
      if (!start || !version) continue;
      const key = `${name}@${version}`;
      const known = direct.get(key);
      if (!known || AREA_RANK[area] < AREA_RANK[known.area]) direct.set(key, { name, version, area });
      // Alles, was diese Library mitbringt
      const todo = [start];
      const seen = new Set<string>();
      for (let path = todo.pop(); path; path = todo.pop()) {
        if (seen.has(path)) continue;
        seen.add(path);
        reachedBy.set(path, (reachedBy.get(path) ?? new Set()).add(name));
        const e = packages[path];
        // Verweist ein Paket nur auf eine andere direkte Library (z.B. @prisma/client auf prisma), bringt es sie nicht mit
        const peers = Object.keys(e.peerDependencies ?? {}).filter((p) => !directNames.has(p));
        for (const dep of [...Object.keys({ ...e.dependencies, ...e.optionalDependencies }), ...peers]) {
          const next = resolve(packages, path, dep);
          if (next) todo.push(next);
        }
      }
    }
  };
  for (const [folder, m] of Object.entries(manifests)) {
    add(folder, m.dependencies, folder === 'apps/web' ? 'web' : 'server');
    add(folder, m.devDependencies, 'dev');
  }

  const all: Installed['all'] = new Map();
  for (const [path, entry] of Object.entries(packages)) {
    if (!path.includes('node_modules/') || entry.link || !entry.version) continue;
    const name = nameOf(path, entry);
    const versions = all.get(name) ?? new Map<string, { via: string[]; dev: boolean }>();
    const known = versions.get(entry.version);
    versions.set(entry.version, {
      via: [...new Set([...(known?.via ?? []), ...(reachedBy.get(path) ?? [])])].sort(),
      dev: (known?.dev ?? true) && Boolean(entry.dev),
    });
    all.set(name, versions);
  }

  const list = [...all].flatMap(([name, versions]) => [...versions.keys()].map((v) => `${name}@${v}`)).sort();
  return {
    direct: [...direct.values()].sort((a, b) => AREA_RANK[a.area] - AREA_RANK[b.area] || a.name.localeCompare(b.name)),
    all,
    node,
    fingerprint: createHash('sha256').update([node, ...list].join('\n')).digest('hex'),
  };
}

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const readJson = async (path: string) => JSON.parse(await readFile(join(ROOT, path), 'utf8'));

export async function readInstalled(): Promise<Installed> {
  const [lock, root, server, web] = await Promise.all([
    readJson('node_modules/.package-lock.json'),
    readJson('package.json'),
    readJson('apps/server/package.json'),
    readJson('apps/web/package.json'),
  ]);
  return analyzeInstalled(lock.packages, { '': root, 'apps/server': server, 'apps/web': web }, process.version);
}

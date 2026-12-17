import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { IngressRule } from '../providers/cloud/openstack.js';
import { readOperatorSetting, writeOperatorSetting } from './operatorSettings.js';

/**
 * Sicherheitsberichte der Podcast-Worker. Der Worker schickt sie beim Start und alle 6 Stunden (POST /api/worker/report).
 * Weil der Worker-Server oft gestoppt ist, wird immer der letzte Bericht mit Zeitpunkt gezeigt; gestartet wird dafür nie.
 * Ausgewertet wird zusammen mit den Libraries des Servers (services/libraries.ts).
 */

const text = (max = 200) => z.string().max(max).nullable();
const date = z.string().max(40).nullable();

const lockEntry = z
  .object({
    version: z.string().max(100).optional(),
    name: z.string().max(214).optional(),
    link: z.boolean().optional(),
    dev: z.boolean().optional(),
    dependencies: z.record(z.string().max(214), z.string().max(200)).optional(),
    optionalDependencies: z.record(z.string().max(214), z.string().max(200)).optional(),
    peerDependencies: z.record(z.string().max(214), z.string().max(200)).optional(),
  })
  .strip();

export const workerReportSchema = z.object({
  workerId: z.string().trim().min(1).max(100),
  image: z.object({ builtAt: date, alpine: text(40), node: z.string().max(40), ffmpeg: text(), ytdlp: text(60) }),
  npm: z.object({
    packages: z.record(z.string().max(500), lockEntry).refine((p) => Object.keys(p).length <= 3000, 'Zu viele Pakete'),
    dependencies: z.record(z.string().max(214), z.string().max(200)),
  }),
  ports: z.array(z.string().max(20)).max(200),
  /** null: Ordner der Instanz nicht freigegeben (docker-compose.yml) */
  host: z
    .object({
      os: text(),
      kernel: text(100),
      newestKernel: text(100),
      updates: z.object({ total: z.number().int().min(0), security: z.number().int().min(0) }).nullable(),
      updatesCheckedAt: date,
      autoUpgrades: z.boolean().nullable(),
      lastAptUpdateAt: date,
      lastAutoUpgradeAt: date,
    })
    .nullable(),
});

export type WorkerReport = z.infer<typeof workerReportSchema> & { receivedAt: string };

const KEY = 'workerReports';
const KEEP_DAYS = 90;
const MAX_WORKERS = 10;

export async function workerReports(): Promise<WorkerReport[]> {
  return ((await readOperatorSetting(KEY)) as WorkerReport[] | undefined) ?? [];
}

/** Was eine neue Prüfung auslöst: andere Versionen (nicht jeder Bericht) */
export const workerFingerprint = (reports: WorkerReport[]) =>
  createHash('sha256')
    .update(JSON.stringify(reports.map((r) => [r.workerId, r.image, Object.entries(r.npm.packages).map(([k, v]) => `${k}@${v.version}`)])))
    .digest('hex');

/** Speichert einen Bericht. Liefert true, wenn sich dabei Versionen geändert haben. */
export async function saveWorkerReport(input: unknown, now = new Date()) {
  const report: WorkerReport = { ...workerReportSchema.parse(input), receivedAt: now.toISOString() };
  const before = await workerReports();
  const others = before.filter((r) => r.workerId !== report.workerId && now.getTime() - Date.parse(r.receivedAt) < KEEP_DAYS * 86_400_000);
  const after = [report, ...others].slice(0, MAX_WORKERS).sort((a, b) => a.workerId.localeCompare(b.workerId));
  await writeOperatorSetting(KEY, after);
  return workerFingerprint(before) !== workerFingerprint(after);
}

export interface AlpineBranch {
  rel_branch: string;
  eol_date?: string;
  repos?: { name: string; eol_date?: string }[];
  releases?: { version: string }[];
}

/**
 * Wie lange die Alpine-Version des Images noch Sicherheitsupdates bekommt. ffmpeg und Python stammen aus "community",
 * das früher endet als "main": Das kürzere Datum zählt.
 */
export function alpineSupport(installed: string | null, branches: AlpineBranch[]) {
  if (!installed) return null;
  const branch = branches.find((b) => b.rel_branch === `v${installed.split('.').slice(0, 2).join('.')}`);
  if (!branch) return null;
  const dates = [branch.eol_date, ...(branch.repos ?? []).map((r) => r.eol_date)].filter((d): d is string => Boolean(d));
  return { until: dates.sort()[0] ?? null, latestPatch: branch.releases?.[0]?.version ?? null };
}

/** Firewall-Regeln, die mehr öffnen als SSH: Der Worker braucht keine eingehenden Verbindungen */
export const riskyRules = (rules: IngressRule[]) => rules.filter((r) => r.open && !(r.protocol === 'tcp' && r.ports === '22'));

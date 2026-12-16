import { z } from 'zod';
import { prisma } from '../db.js';

/** Fristen für das Löschen von Gemeinden, vom Betreiber einstellbar (gelten für alle Gemeinden) */
export const lifecycleSchema = z.object({
  /** So lange kann eine gelöschte Gemeinde wiederhergestellt werden */
  restoreDays: z.number().int().min(1).max(365),
  /** Ohne Benutzung seit so vielen Monaten gilt eine Gemeinde als inaktiv */
  inactiveMonths: z.number().int().min(1).max(60),
  /** Zeit zwischen Warnung und Löschung einer inaktiven Gemeinde */
  warnDays: z.number().int().min(7).max(365),
});
export type LifecycleSettings = z.infer<typeof lifecycleSchema>;

export const LIFECYCLE_DEFAULTS: LifecycleSettings = { restoreDays: 30, inactiveMonths: 3, warnDays: 30 };

export async function readOperatorSetting(key: string): Promise<unknown> {
  return (await prisma.operatorSetting.findUnique({ where: { key } }))?.data;
}

export async function writeOperatorSetting(key: string, data: object) {
  await prisma.operatorSetting.upsert({ where: { key }, create: { key, data }, update: { data } });
}

export async function getLifecycleSettings(): Promise<LifecycleSettings> {
  const parsed = lifecycleSchema.safeParse({ ...LIFECYCLE_DEFAULTS, ...((await readOperatorSetting('lifecycle')) as object | undefined) });
  return parsed.success ? parsed.data : LIFECYCLE_DEFAULTS;
}

export async function saveLifecycleSettings(input: unknown) {
  const data = lifecycleSchema.parse(input);
  await writeOperatorSetting('lifecycle', data);
  return data;
}

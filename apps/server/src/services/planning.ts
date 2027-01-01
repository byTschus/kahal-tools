import { tr } from '../lib/i18n.js';
import type { User } from '@prisma/client';
import { prisma } from '../db.js';
import { decryptJson, encryptJson } from '../lib/crypto.js';
import { HttpError } from '../lib/http.js';
import { appForClientId } from './oauthApps.js';
import { getPlanningProvider, type PlanningClient, type PlanningEventDetail, type PlanningProvider, type PlanningTokens } from '../providers/planning/index.js';

/**
 * Liefert einen API-Client für das Planungstool im Namen des Benutzers.
 * Tokens werden bei Bedarf automatisch erneuert und gespeichert.
 */
export async function planningClientFor(user: User & { tenant: { planningProvider: string } }): Promise<PlanningClient> {
  const provider = getPlanningProvider(user.tenant.planningProvider);
  let tokens = decryptJson<PlanningTokens>(user.planningAuth);
  if (!tokens) throw new HttpError(401, tr('Bitte neu anmelden, um auf das Planungstool zuzugreifen'), 'reauth');
  if (isExpired(tokens)) tokens = await renewTokens(user, provider);
  return provider.createClient(tokens, () => storedTokens(user.id));
}

const isExpired = (tokens: PlanningTokens) => Boolean(tokens.expiresAt && tokens.expiresAt < Date.now() + 30_000);

async function storedTokens(userId: string) {
  const row = await prisma.user.findUnique({ where: { id: userId }, select: { planningAuth: true } });
  return decryptJson<PlanningTokens>(row?.planningAuth);
}

const renewing = new Map<string, Promise<PlanningTokens>>();

/**
 * Tokens erneuern, pro Person nur einmal gleichzeitig: Das Refresh-Token gilt nur für eine Erneuerung,
 * eine Seite löst aber oft mehrere Abfragen zugleich aus.
 */
function renewTokens(user: Pick<User, 'id' | 'tenantId'>, provider: PlanningProvider): Promise<PlanningTokens> {
  const pending = renewing.get(user.id);
  if (pending) return pending;
  const run = (async () => {
    const tokens = await storedTokens(user.id);
    if (!tokens) throw new HttpError(401, tr('Bitte neu anmelden, um auf das Planungstool zuzugreifen'), 'reauth');
    if (!isExpired(tokens)) return tokens;
    const app = provider.requiresApp ? await appForClientId(user.tenantId, provider.key, tokens.clientId) : null;
    const renewed = await provider.refresh(tokens, app);
    await prisma.user.update({ where: { id: user.id }, data: { planningAuth: encryptJson(renewed) } });
    return renewed;
  })().finally(() => renewing.delete(user.id));
  renewing.set(user.id, run);
  return run;
}

export interface StartTimeSettings {
  startItemTitle: string;
  startOffsetMinutes: number;
}

/** Ermittelt die Startzeit aus dem Plan anhand des konfigurierten Items. */
export function resolveStartTime(event: PlanningEventDetail, settings: StartTimeSettings): { startsAt: string | null; source: string } {
  const needle = settings.startItemTitle.trim().toLowerCase();
  const item = needle ? event.items.find((i) => i.title.toLowerCase().includes(needle) && i.startsAt) : undefined;
  const base = item?.startsAt ?? event.startsAt;
  if (!base) return { startsAt: null, source: tr('Keine Zeit im Plan gefunden') };
  const date = new Date(new Date(base).getTime() + settings.startOffsetMinutes * 60_000);
  return {
    startsAt: date.toISOString(),
    source: item ? tr('Item "{title}"', { title: item.title }) : needle ? tr('Gottesdienstbeginn (Item "{startItemTitle}" nicht gefunden)', { startItemTitle: settings.startItemTitle }) : tr('Gottesdienstbeginn'),
  };
}

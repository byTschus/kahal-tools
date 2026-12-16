import type { Tenant } from '@prisma/client';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { decryptJson, encryptJson } from '../lib/crypto.js';
import type { OAuthAppCreds, PlanningProvider } from '../providers/planning/types.js';

export type { OAuthAppCreds };

/**
 * OAuth-App-Zugangsdaten (Client ID + Secret) für Planungstools und Streaming-Plattformen.
 *
 * Planning Center und Google: eine App pro Anbieter für alle Gemeinden, hinterlegt in der Server-.env
 * (PCO_CLIENT_ID/SECRET, GOOGLE_CLIENT_ID/SECRET). Früher konnten Gemeinden eigene Apps eintragen;
 * diese liegen noch in der Tabelle OAuthApp und dienen nur noch zum Erneuern bestehender Tokens,
 * bis sich die Benutzer neu anmelden bzw. YouTube neu verbunden wird.
 *
 * ChurchTools: Jede Gemeinde hat ihre eigene Instanz und legt dort ihren eigenen OAuth-Client an. Diese
 * Zugangsdaten liegen verschlüsselt pro Gemeinde in der Tabelle OAuthApp.
 */

export const OAUTH_REDIRECT_PATHS: Record<string, string> = {
  pco: '/auth/pco/callback',
  youtube: '/api/integrations/streaming/youtube/callback',
};

export function redirectUriFor(provider: string) {
  return `${config.appUrl}${OAUTH_REDIRECT_PATHS[provider] ?? `/auth/${provider}/callback`}`;
}

export function globalApp(provider: string): OAuthAppCreds | null {
  const env = provider === 'pco' ? config.pco : provider === 'youtube' ? config.google : null;
  return env?.clientId && env.clientSecret ? { clientId: env.clientId, clientSecret: env.clientSecret } : null;
}

/** In der Datenbank gespeicherte App einer Gemeinde (ChurchTools bzw. Altbestand) */
async function storedApp(tenantId: string, provider: string): Promise<OAuthAppCreds | null> {
  const row = await prisma.oAuthApp.findUnique({ where: { tenantId_provider: { tenantId, provider } } });
  if (!row) return null;
  return { clientId: row.clientId, clientSecret: decryptJson<string>(row.clientSecret) ?? '' };
}

/** Zugangsdaten für einen neuen OAuth-Vorgang */
export function resolveApp(provider: string): OAuthAppCreds | null {
  return globalApp(provider);
}

/** Zugangsdaten für die Anmeldung in einer Gemeinde: eigene App der Gemeinde (ChurchTools) oder die gemeinsame */
export async function planningAppFor(provider: PlanningProvider, tenant: Pick<Tenant, 'id' | 'externalOrgId'> | null): Promise<OAuthAppCreds | null> {
  if (!provider.requiresApp) return null;
  if (!provider.appPerTenant) return globalApp(provider.key);
  const app = tenant ? await storedApp(tenant.id, provider.key) : null;
  return app && tenant ? { ...app, baseUrl: `https://${tenant.externalOrgId}` } : null;
}

export async function saveTenantApp(tenantId: string, provider: string, app: OAuthAppCreds) {
  const data = { clientId: app.clientId, clientSecret: encryptJson(app.clientSecret) };
  await prisma.oAuthApp.upsert({ where: { tenantId_provider: { tenantId, provider } }, create: { tenantId, provider, ...data }, update: data });
}

/**
 * Zugangsdaten zu einem bestehenden Token (für Token-Erneuerung): Es muss genau die App sein,
 * die das Token ausgestellt hat.
 */
export async function appForClientId(tenantId: string, provider: string, clientId: string | undefined): Promise<OAuthAppCreds | null> {
  const global = globalApp(provider);
  if (!clientId || global?.clientId === clientId) return global ?? (await storedApp(tenantId, provider));
  const stored = await storedApp(tenantId, provider);
  return stored?.clientId === clientId ? stored : null;
}

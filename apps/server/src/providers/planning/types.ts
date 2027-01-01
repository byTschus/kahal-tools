/**
 * Schnittstelle für Planungstools (Planning Center, ChurchTools, später z.B. Elvanto ...).
 * Ein neues Planungstool implementiert PlanningProvider + PlanningClient und wird in ./index.ts registriert.
 */

export interface PlanningTokens {
  accessToken: string;
  refreshToken?: string;
  /** Ablaufzeitpunkt (ms seit Epoch) */
  expiresAt?: number;
  /** Client ID der OAuth-App, die das Token ausgestellt hat (für die Erneuerung) */
  clientId?: string;
  /** Adresse des Planungstools, wenn jede Gemeinde ihre eigene hat (ChurchTools) */
  baseUrl?: string;
}

/** Client ID + Secret einer OAuth-App (pro Gemeinde oder global aus der .env) */
export interface OAuthAppCreds {
  clientId: string;
  clientSecret: string;
  /** Adresse des Planungstools, wenn jede Gemeinde ihre eigene hat (ChurchTools) */
  baseUrl?: string;
}

export interface PlanningIdentity {
  /** name fehlt, wenn das Konto die Organisation nicht lesen darf (dann nur die ID bekannt) */
  org: { externalId: string; name?: string; timeZone?: string; country?: string; avatarUrl?: string };
  person: { externalId: string; name: string; email?: string; avatarUrl?: string };
}

export interface PlanningPerson {
  externalId: string;
  name: string;
  email?: string;
  avatarUrl?: string;
}

/** Name und Adresse einer Person oder der Gemeinde, soweit das Planungstool sie kennt (für Offerten und Rechnungen) */
export interface PlanningContact {
  name: string;
  email?: string;
  phone?: string;
  /** Strasse und Hausnummer */
  address?: string;
  zip?: string;
  city?: string;
  /** Ländercode, z.B. CH */
  country?: string;
  website?: string;
  logoUrl?: string;
}

/** z.B. ein "Service Type" in Planning Center oder ein Kalender in ChurchTools */
export interface PlanningEventSource {
  id: string;
  name: string;
}

export interface PlanningEventSummary {
  /** Opake, provider-spezifische ID (bei PCO "serviceTypeId:planId", bei ChurchTools die Event-ID) */
  id: string;
  title: string;
  subtitle?: string;
  sourceName?: string;
  startsAt: string | null;
  url?: string;
}

export interface PlanningItem {
  title: string;
  description?: string;
  /** Berechnete Startzeit (ISO), falls bestimmbar */
  startsAt: string | null;
  lengthSec: number;
}

export interface PlanningEventDetail extends PlanningEventSummary {
  items: PlanningItem[];
  /** Alle Felder als verschachteltes Objekt für die Template-Engine */
  variables: Record<string, unknown>;
}

export interface PlanningClient {
  getIdentity(): Promise<PlanningIdentity>;
  listEventSources(): Promise<PlanningEventSource[]>;
  listEvents(opts: { from?: Date; to?: Date; sourceIds?: string[]; order?: 'asc' | 'desc'; limit?: number }): Promise<PlanningEventSummary[]>;
  getEvent(id: string): Promise<PlanningEventDetail>;
  searchPeople(query: string): Promise<PlanningPerson[]>;
  /** Adresse und Telefonnummer einer Person */
  getPersonContact(id: string): Promise<PlanningContact>;
  /** Angaben zur Gemeinde; die Adresse fehlt, wenn das Planungstool keine kennt */
  getOrgContact(): Promise<PlanningContact>;
}

export interface PlanningProvider {
  key: string;
  label: string;
  /** Bezeichnung der Quellen in der Oberfläche, z.B. "Service Types" oder "Kalender" */
  sourceLabel: string;
  /** false = braucht keine OAuth-App (z.B. Demo-Provider) */
  requiresApp: boolean;
  /** true = jede Gemeinde hat eine eigene OAuth-App (Tabelle OAuthApp) statt einer gemeinsamen in der .env */
  appPerTenant?: boolean;
  /** codeChallenge / codeVerifier: PKCE (S256); Provider ohne PKCE ignorieren sie */
  getAuthorizeUrl(state: string, redirectUri: string, app: OAuthAppCreds | null, codeChallenge?: string): string;
  exchangeCode(code: string, redirectUri: string, app: OAuthAppCreds | null, codeVerifier?: string): Promise<PlanningTokens>;
  refresh(tokens: PlanningTokens, app: OAuthAppCreds | null): Promise<PlanningTokens>;
  /** latestTokens: zuletzt gespeicherte Tokens, falls ein anderer Aufruf sie inzwischen erneuert hat */
  createClient(tokens: PlanningTokens, latestTokens?: () => Promise<PlanningTokens | null>): PlanningClient;
}

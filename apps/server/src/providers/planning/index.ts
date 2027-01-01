import { tr } from '../../lib/i18n.js';
import { config } from '../../config.js';
import { globalApp } from '../../services/oauthApps.js';
import { HttpError } from '../../lib/http.js';
import { churchtoolsProvider } from './churchtools.js';
import { DEMO, demoProvider } from './demo.js';
import { mockProvider } from './mock.js';
import { pcoProvider } from './pco.js';
import type { PlanningProvider } from './types.js';

export * from './types.js';

/** Registrierte Planungstools. Neues Tool: Provider implementieren und hier ergänzen. */
const providers: PlanningProvider[] = [pcoProvider, churchtoolsProvider, demoProvider, ...(config.enableMockPlanning ? [mockProvider] : [])];

export function listPlanningProviders() {
  // Die Demo ist keine Anmeldung, sie hat ihren eigenen Knopf auf der Startseite
  return providers.filter((p) => p.key !== DEMO).map((p) => ({
    key: p.key,
    label: p.label,
    requiresApp: p.requiresApp,
    /** Jede Gemeinde hat eigene Zugangsdaten: zuerst Adresse angeben bzw. einrichten */
    appPerTenant: Boolean(p.appPerTenant),
    globalApp: !p.requiresApp || Boolean(globalApp(p.key)),
  }));
}

export const findPlanningProvider = (key: string) => providers.find((p) => p.key === key);

export function getPlanningProvider(key: string): PlanningProvider {
  const provider = findPlanningProvider(key);
  if (!provider) throw new HttpError(400, tr('Planungstool "{key}" ist nicht verfügbar', { key }));
  return provider;
}

import { msg } from './lib/i18n.js';
/**
 * Rechte-System: Jedes Tool hat Aktionen. Ein Benutzer erhält Rechte direkt und/oder über Gruppen.
 * Admins haben immer alle Rechte und dürfen Benutzer/Gruppen verwalten.
 *
 * Neues Tool? -> Hier in TOOLS eintragen.
 */
export const ACTIONS = [
  { key: 'view', label: msg('Ansehen') },
  { key: 'create', label: msg('Erstellen') },
  { key: 'edit', label: msg('Bearbeiten') },
  { key: 'delete', label: msg('Löschen') },
  { key: 'settings', label: msg('Einstellungen') },
  /** Material: E-Mail bei Defektmeldungen. Vermietung: E-Mail, wenn Material definitiv vermietet wird */
  { key: 'notify', label: msg('Meldungen erhalten') },
] as const;

export type ActionKey = (typeof ACTIONS)[number]['key'];

const BASIC: ActionKey[] = ['view', 'create', 'edit', 'delete', 'settings'];

/** Tools mit den Aktionen, die es bei ihnen gibt */
export const TOOLS = [
  { key: 'livestream', label: msg('Livestream'), actions: BASIC },
  { key: 'podcast', label: msg('Podcast'), actions: BASIC },
  { key: 'visitors', label: msg('Besucherzähler'), actions: BASIC },
  { key: 'material', label: msg('Material'), actions: [...BASIC, 'notify'] as ActionKey[] },
  /** Teil des Material-Tools, aber mit eigenen Rechten: hier liegen Adressen von Kunden und Rechnungen */
  { key: 'rental', label: msg('Vermietung'), actions: [...BASIC, 'notify'] as ActionKey[] },
  { key: 'wiki', label: msg('Wiki'), actions: BASIC },
  { key: 'passwords', label: msg('Passwörter'), actions: BASIC },
] as const;

export type ToolKey = (typeof TOOLS)[number]['key'];

const toolActions = new Map<string, Set<string>>(TOOLS.map((t) => [t.key, new Set(t.actions)]));
export type PermissionMap = Partial<Record<ToolKey, ActionKey[]>>;


/** Bereinigt eine beliebige Eingabe zu einer gültigen PermissionMap. */
export function sanitizePermissions(input: unknown): PermissionMap {
  const out: PermissionMap = {};
  if (!input || typeof input !== 'object') return out;
  for (const [tool, actions] of Object.entries(input as Record<string, unknown>)) {
    const allowed = toolActions.get(tool);
    if (!allowed || !Array.isArray(actions)) continue;
    const valid = [...new Set(actions.filter((a): a is ActionKey => typeof a === 'string' && allowed.has(a)))];
    // Wer etwas darf, darf das Tool auch ansehen
    if (valid.length && !valid.includes('view')) valid.unshift('view');
    if (valid.length) out[tool as ToolKey] = valid;
  }
  return out;
}

export function mergePermissions(...maps: PermissionMap[]): PermissionMap {
  const out: PermissionMap = {};
  for (const map of maps) {
    for (const [tool, actions] of Object.entries(map) as [ToolKey, ActionKey[]][]) {
      out[tool] = [...new Set([...(out[tool] ?? []), ...actions])];
    }
  }
  return out;
}

export function allPermissions(): PermissionMap {
  return Object.fromEntries(TOOLS.map((t) => [t.key, [...t.actions]])) as PermissionMap;
}

export function effectivePermissions(user: {
  isAdmin: boolean;
  permissions: unknown;
  groups?: { group: { permissions: unknown } }[];
}): PermissionMap {
  if (user.isAdmin) return allPermissions();
  return mergePermissions(
    sanitizePermissions(user.permissions),
    ...(user.groups ?? []).map((g) => sanitizePermissions(g.group.permissions)),
  );
}

/** Rechte ohne den Admin-Status (z.B. für "Meldungen erhalten": Admins nur, wenn ausdrücklich vergeben) */
export function explicitPermissions(user: { permissions: unknown; groups?: { group: { permissions: unknown } }[] }): PermissionMap {
  return mergePermissions(sanitizePermissions(user.permissions), ...(user.groups ?? []).map((g) => sanitizePermissions(g.group.permissions)));
}

export function can(perms: PermissionMap, tool: ToolKey, action: ActionKey) {
  return perms[tool]?.includes(action) ?? false;
}

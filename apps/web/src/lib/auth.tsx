import { createContext, useContext, type ReactNode } from 'react';
import { api } from './api';
import type { ActionKey, Me, ToolKey } from './types';

const MeContext = createContext<{ me: Me; reload: () => void } | null>(null);

export function MeProvider({ me, reload, children }: { me: Me; reload: () => void; children: ReactNode }) {
  return <MeContext.Provider value={{ me, reload }}>{children}</MeContext.Provider>;
}

export function useMe() {
  const ctx = useContext(MeContext);
  if (!ctx) throw new Error('useMe außerhalb von MeProvider');
  return ctx;
}

/** Abmelden. Die Anmeldeseite danach bietet die bisherige und eine andere Gemeinde an. */
export async function logoutFrom({ slug, demo }: Pick<Me['tenant'], 'slug' | 'demo'>) {
  await api.post('/auth/logout');
  window.location.href = demo ? '/' : `/login/${slug}?logout=1`;
}

/** Prüft ein Recht des angemeldeten Benutzers */
export function useCan() {
  const { me } = useMe();
  return (tool: ToolKey, action: ActionKey) => Boolean(me.permissions[tool]?.includes(action));
}

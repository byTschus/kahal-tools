import { tr } from './i18n';
import { useEffect } from 'react';

/** Offene Formulare mit nicht gespeicherten Änderungen (seit sie neben der Liste stehen, kann man jederzeit wegklicken) */
const open = new Set<symbol>();

export function useUnsaved(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const key = Symbol();
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    open.add(key);
    window.addEventListener('beforeunload', warn);
    return () => {
      open.delete(key);
      window.removeEventListener('beforeunload', warn);
    };
  }, [dirty]);
}

/** Vor dem Wechsel zu einem anderen Eintrag oder einer anderen Seite fragen */
export const confirmLeave = () => !open.size || window.confirm(tr('Es gibt nicht gespeicherte Änderungen. Trotzdem weiter?'));

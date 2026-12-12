import { useCallback, useState } from 'react';

/** Ansichts-Einstellung, die in diesem Browser gespeichert bleibt (z.B. gewählte Spalten) */
export function usePref<T>(key: string, initial: T) {
  const storageKey = `kahal.${key}`;
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      return raw ? (JSON.parse(raw) as T) : initial;
    } catch {
      return initial;
    }
  });
  const set = useCallback(
    (next: T) => {
      setValue(next);
      try {
        localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        // Speicher gesperrt oder voll: gilt dann nur bis zum Neuladen
      }
    },
    [storageKey],
  );
  return [value, set] as const;
}

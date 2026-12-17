import { useSyncExternalStore } from 'react';

/** Ab dieser Fensterbreite haben Liste und Details nebeneinander Platz */
export const DOCK_WIDTH = 1360;

export function useWide(min = DOCK_WIDTH) {
  const query = `(min-width: ${min}px)`;
  return useSyncExternalStore(
    (notify) => {
      const media = window.matchMedia(query);
      media.addEventListener('change', notify);
      return () => media.removeEventListener('change', notify);
    },
    () => window.matchMedia(query).matches,
  );
}

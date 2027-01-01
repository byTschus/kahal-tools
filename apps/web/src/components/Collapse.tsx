import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

/** Etwas länger als der Übergang von .collapse in styles.css */
const DURATION = 220;

/** Klappt den Inhalt weich auf und zu. Zugeklappt ist er nicht auf der Seite (auch nicht für die Tastatur). */
export function Collapse({ open, children }: { open: boolean; children: ReactNode }) {
  const [shown, setShown] = useState(open);
  const [moving, setMoving] = useState(false);
  const last = useRef(open);

  useLayoutEffect(() => {
    if (last.current === open) return;
    last.current = open;
    setShown(true);
    setMoving(true);
  }, [open]);
  useLayoutEffect(() => {
    if (!moving) return;
    const timer = setTimeout(() => {
      setMoving(false);
      setShown(open);
    }, DURATION);
    return () => clearTimeout(timer);
  }, [moving, open]);

  // Nur während der Bewegung abschneiden, damit Vorschlagslisten und Fokusrahmen sonst überstehen dürfen
  return (
    <div className={`collapse ${open ? 'open' : ''} ${moving ? 'moving' : ''}`}>
      <div inert={!open}>{(open || shown) && children}</div>
    </div>
  );
}

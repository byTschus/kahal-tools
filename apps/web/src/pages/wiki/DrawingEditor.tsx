import { tr } from '../../lib/i18n';
import { Excalidraw, exportToBlob, getSceneVersion, loadFromBlob } from '@excalidraw/excalidraw';
import '@excalidraw/excalidraw/index.css';
import type { ExcalidrawImperativeAPI, ExcalidrawInitialDataState } from '@excalidraw/excalidraw/types';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Alert, Button, Spinner } from '../../components/ui';

/**
 * Zeicheneditor über die ganze Seite. Gespeichert wird ein PNG, das die Zeichnung selbst mit enthält:
 * überall als Bild sichtbar und trotzdem wieder bearbeitbar.
 */
export default function DrawingEditor({ source, onSave, onClose }: { source: string | null; onSave: (image: Blob) => Promise<boolean>; onClose: () => void }) {
  const [initial, setInitial] = useState<ExcalidrawInitialDataState | null>(source ? null : {});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const excalidraw = useRef<ExcalidrawImperativeAPI | null>(null);
  const savedVersion = useRef<number | null>(null);
  const dark = window.matchMedia('(prefers-color-scheme: dark)').matches;

  useEffect(() => {
    if (!source) return;
    let current = true;
    fetch(source)
      .then((r) => {
        if (!r.ok) throw new Error(tr('Die Zeichnung konnte nicht geladen werden'));
        return r.blob();
      })
      .then((blob) => loadFromBlob(blob, null, null))
      .then(
        (scene) => {
          if (!current) return;
          savedVersion.current = getSceneVersion(scene.elements);
          setInitial({ elements: scene.elements, files: scene.files, scrollToContent: true });
        },
        () => current && setError(tr('Dieses Bild enthält keine bearbeitbare Zeichnung.')),
      );
    return () => {
      current = false;
    };
  }, [source]);

  useEffect(() => {
    // Die Seite dahinter sperren: kein Scrollen, und Tastenkürzel sollen nicht im Text landen
    const page = document.getElementById('root');
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    if (page) page.inert = true;
    return () => {
      document.body.style.overflow = before;
      if (page) page.inert = false;
    };
  }, []);

  const elements = () => excalidraw.current?.getSceneElements() ?? [];
  const close = () => {
    const changed = elements().length > 0 && getSceneVersion(elements()) !== savedVersion.current;
    if (!changed || window.confirm(tr('Die Zeichnung ist nicht gespeichert. Trotzdem schliessen?'))) onClose();
  };
  const save = async () => {
    const api = excalidraw.current;
    if (!api) return;
    if (!elements().length) return setError(tr('Die Zeichnung ist noch leer.'));
    setBusy(true);
    setError(null);
    try {
      const image = await exportToBlob({
        elements: elements(),
        files: api.getFiles(),
        appState: { exportEmbedScene: true, exportBackground: true, exportWithDarkMode: false, viewBackgroundColor: '#ffffff' },
        mimeType: 'image/png',
        exportPadding: 16,
        // Doppelte Auflösung für scharfe Schrift, bei sehr grossen Zeichnungen weniger
        getDimensions: (width: number, height: number) => {
          const scale = Math.min(2, 8000 / Math.max(width, height));
          return { width: width * scale, height: height * scale, scale };
        },
      });
      if (await onSave(image)) onClose();
      else setError(tr('Die Zeichnung konnte nicht gespeichert werden. Bitte nochmals versuchen.'));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div className="drawing-dialog" role="dialog" aria-modal="true" aria-label={tr('Zeichnung')}>
      <div className="drawing-head">
        <h2>{tr('Zeichnung')}</h2>
        <div className="row">
          <Button onClick={close}>{tr('Abbrechen')}</Button>
          <Button variant="primary" busy={busy} disabled={busy || !initial} onClick={() => void save()}>
            {tr('Zeichnung übernehmen')}
          </Button>
        </div>
      </div>
      <Alert>{error}</Alert>
      <div className="drawing-canvas">
        {initial ? (
          <Excalidraw
            langCode="de-DE"
            autoFocus
            handleKeyboardGlobally
            theme={dark ? 'dark' : 'light'}
            initialData={initial}
            excalidrawAPI={(api) => void (excalidraw.current = api)}
            UIOptions={{ canvasActions: { export: false, saveToActiveFile: false, toggleTheme: false } }}
          />
        ) : (
          !error && <Spinner />
        )}
      </div>
    </div>,
    document.body,
  );
}

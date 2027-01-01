import { tr } from '../../lib/i18n';
import { ImagePlus, Package, Trash2, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '../../components/ui';
import { shrinkImage } from '../../lib/image';
import { imageSrc } from './shared';

/** Bild eines Artikels oder einer Baugruppe: ansehen, hochladen (auch per Drag & Drop), entfernen */
export function ImagePicker({
  url,
  file,
  icon: Icon = Package,
  editable,
  busy,
  onBusy,
  onFile,
  onRemove,
}: {
  /** Gespeichertes Bild oder Link */
  url: string | null;
  /** Neu gewähltes Bild; wird mit dem Formular gespeichert */
  file: Blob | null;
  icon?: LucideIcon;
  editable: boolean;
  /** Das Bild wird gerade verkleinert; solange nicht speichern */
  busy: boolean;
  onBusy: (busy: boolean) => void;
  onFile: (file: Blob) => void;
  onRemove: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);

  useEffect(() => {
    if (!file) return setPreview(null);
    const objectUrl = URL.createObjectURL(file);
    setPreview(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);

  const choose = async (source: File | undefined) => {
    if (!source) return;
    onBusy(true);
    setError(null);
    try {
      onFile(await shrinkImage(source));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      onBusy(false);
    }
  };

  const src = file ? preview : imageSrc(url);
  const content = src ? <img src={src} alt="" /> : <Icon size={32} />;
  if (!editable) return src ? <div className="article-image">{content}</div> : null;
  return (
    <div className="image-picker">
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const chosen = e.target.files?.[0];
          e.target.value = '';
          void choose(chosen);
        }}
      />
      <button
        type="button"
        className={`article-image ${src ? '' : 'empty'} ${over ? 'over' : ''}`}
        aria-label={src ? tr('Bild ersetzen') : tr('Bild hochladen')}
        disabled={busy}
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          void choose(e.dataTransfer.files[0]);
        }}
      >
        {content}
      </button>
      <div className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>
        <Button size="small" variant="ghost" icon={ImagePlus} busy={busy} onClick={() => input.current?.click()}>
          {src ? tr('Ersetzen') : tr('Bild')}
        </Button>
        {src && <Button size="small" variant="ghost" icon={Trash2} title={tr('Bild entfernen')} aria-label={tr('Bild entfernen')} onClick={onRemove} />}
      </div>
      {error && <small className="danger-text">{error}</small>}
    </div>
  );
}

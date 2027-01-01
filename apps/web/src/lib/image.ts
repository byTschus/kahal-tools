import { tr } from './i18n';
/**
 * Bereitet ein Bild als YouTube-Thumbnail vor: 1280×720 (16:9, mittig zugeschnitten), JPEG, max. 2 MB.
 * Fremde Bild-URLs werden über den Server geladen, damit das Canvas sie lesen darf.
 */
const WIDTH = 1280;
const HEIGHT = 720;
const MAX_BYTES = 2 * 1024 * 1024;

/** Bilder von hier (z.B. in der Demo) braucht der Server nicht zu holen */
export const proxiedImageUrl = (url: string) => url.startsWith(`${window.location.origin}/`) ? url : `/api/livestreams/image?url=${encodeURIComponent(url)}`;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(tr('Das Bild konnte nicht geladen werden')));
    img.src = src;
  });
}

export async function toThumbnail(source: Blob | string): Promise<Blob> {
  const src = typeof source === 'string' ? proxiedImageUrl(source) : URL.createObjectURL(source);
  try {
    const img = await loadImage(src);
    const canvas = document.createElement('canvas');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const ctx = canvas.getContext('2d')!;
    const scale = Math.max(WIDTH / img.naturalWidth, HEIGHT / img.naturalHeight);
    const w = img.naturalWidth * scale;
    const h = img.naturalHeight * scale;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.drawImage(img, (WIDTH - w) / 2, (HEIGHT - h) / 2, w, h);
    for (const quality of [0.9, 0.8, 0.7, 0.6]) {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
      if (blob && blob.size <= MAX_BYTES) return blob;
    }
    throw new Error(tr('Das Bild ist zu gross'));
  } finally {
    if (typeof source !== 'string') URL.revokeObjectURL(src);
  }
}

/** Eigenes Foto für die Ablage verkleinern: höchstens 1200 px, JPEG auf Weiss (entfernt auch Standortdaten des Fotos) */
export async function shrinkImage(file: Blob, max = 1200): Promise<Blob> {
  const src = URL.createObjectURL(file);
  try {
    const img = await loadImage(src).catch(() => {
      throw new Error(tr('Dieses Bildformat kann der Browser nicht lesen. Bitte JPG oder PNG verwenden.'));
    });
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    if (!blob) throw new Error(tr('Das Bild konnte nicht verarbeitet werden'));
    return blob;
  } finally {
    URL.revokeObjectURL(src);
  }
}

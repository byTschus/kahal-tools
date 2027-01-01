import { tr } from './i18n.js';
import busboy from 'busboy';
import type { Request } from 'express';
import { HttpError } from './http.js';

export interface UploadedFile {
  fileName: string;
  mimeType: string;
  data: Buffer;
}

/**
 * Bildtyp anhand der ersten Bytes (der Angabe des Browsers wird nicht vertraut).
 * Erlaubt: JPEG, PNG, WebP, HEIC/HEIF (iPhone).
 */
export function detectImageType(data: Buffer): string | null {
  if (data.length < 12) return null;
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg';
  if (data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (data.toString('ascii', 4, 8) === 'ftyp') {
    const brand = data.toString('ascii', 8, 12);
    if (['heic', 'heix', 'hevc', 'heim', 'heis', 'mif1', 'msf1'].includes(brand)) return 'image/heic';
  }
  return null;
}

/**
 * Liest ein multipart/form-data-Formular. Textfelder und Dateien sind begrenzt;
 * zu grosse oder zu viele Dateien ergeben eine verständliche Fehlermeldung (error).
 */
export function parseMultipart(req: Request, limits: { maxFiles: number; maxFileSize: number; maxFields?: number }) {
  return new Promise<{ fields: Record<string, string>; files: UploadedFile[]; error: string | null }>((resolve, reject) => {
    let bb: busboy.Busboy;
    try {
      bb = busboy({
        headers: req.headers,
        limits: { files: limits.maxFiles, fileSize: limits.maxFileSize, fields: limits.maxFields ?? 20, fieldSize: 20_000, parts: (limits.maxFields ?? 20) + limits.maxFiles },
      });
    } catch {
      return reject(new HttpError(400, tr('Ungültiges Formular')));
    }
    const fields: Record<string, string> = {};
    const files: UploadedFile[] = [];
    let error: string | null = null;

    bb.on('field', (name, value) => {
      fields[name] = value;
    });
    bb.on('file', (_name, stream, info) => {
      const chunks: Buffer[] = [];
      stream.on('data', (c: Buffer) => chunks.push(c));
      stream.on('limit', () => {
        error ??= tr('Ein Foto ist grösser als {value} MB.', { value: Math.round(limits.maxFileSize / 1024 / 1024) });
      });
      stream.on('end', () => {
        const data = Buffer.concat(chunks);
        // Leeres Dateifeld (nichts ausgewählt) ignorieren
        if (!data.length) return;
        files.push({ fileName: (info.filename || tr('Foto')).replace(/[\\/\r\n"]/g, '_').slice(0, 200), mimeType: info.mimeType, data });
      });
    });
    bb.on('filesLimit', () => {
      error ??= tr('Höchstens {maxFiles} Fotos.', { maxFiles: limits.maxFiles });
    });
    bb.on('error', () => reject(new HttpError(400, tr('Das Formular konnte nicht gelesen werden'))));
    // Felder trotz Fehler zurückgeben, damit das Formular nicht neu ausgefüllt werden muss
    bb.on('close', () => resolve({ fields, files: error ? [] : files, error }));
    req.pipe(bb);
  });
}

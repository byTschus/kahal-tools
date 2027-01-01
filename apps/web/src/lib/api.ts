import { useCallback, useEffect, useRef, useState } from 'react';
import { getLanguage } from './i18n';

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown, file?: { data: Blob; type: string }): Promise<T> {
  const res = await fetch(path, {
    method,
    credentials: 'same-origin',
    // Meldungen des Servers in der Sprache der geöffneten Seite
    headers: { 'X-Language': getLanguage(), ...(file ? { 'Content-Type': file.type } : body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: file ? file.data : body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : undefined;
  if (!res.ok) {
    let message = data?.error ?? res.statusText;
    if (data?.details?.length) message += ': ' + data.details.map((d: any) => (d.path?.length ? `${d.path.join('.')}: ${d.message}` : d.message)).join(', ');
    throw new ApiError(res.status, message, data?.code);
  }
  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body ?? {}),
  put: <T>(path: string, body?: unknown) => request<T>('PUT', path, body ?? {}),
  patch: <T>(path: string, body?: unknown) => request<T>('PATCH', path, body ?? {}),
  del: <T>(path: string) => request<T>('DELETE', path),
  /** Datei als Rohdaten hochladen (PUT) */
  upload: <T>(path: string, data: Blob, type = data.type || 'application/octet-stream') => request<T>('PUT', path, undefined, { data, type }),
};

/** Lädt Daten von der API. `path = null` lädt nichts. */
export function useApi<T>(path: string | null) {
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(Boolean(path));
  const seq = useRef(0);

  const load = useCallback(async () => {
    if (!path) return;
    const id = ++seq.current;
    setLoading(true);
    setError(null);
    try {
      const result = await api.get<T>(path);
      if (id === seq.current) setData(result);
    } catch (err) {
      if (id === seq.current) setError(err as ApiError);
    } finally {
      if (id === seq.current) setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    void load();
  }, [load]);

  return { data, error, loading, reload: load, setData };
}

/** Führt eine Aktion aus und merkt sich Lade-/Fehlerstatus. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    setBusy(true);
    setError(null);
    try {
      return await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return undefined;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, setError, run };
}

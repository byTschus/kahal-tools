import { tr } from '../../lib/i18n.js';
import { HttpError } from '../../lib/http.js';
import { ftpProvider } from './ftp.js';
import type { PodcastHostProvider } from './types.js';

export * from './types.js';

const providers: PodcastHostProvider[] = [ftpProvider];

export function listPodcastHosts() {
  return providers.map((p) => ({ key: p.key, label: p.label, fields: p.fields.map((f) => ({
      ...f,
      label: tr(f.label),
      ...(f.help ? { help: tr(f.help) } : {}),
      ...(f.options ? { options: f.options.map((o) => ({ ...o, label: tr(o.label) })) } : {}),
    })),
  }));
}

export function getPodcastHost(key: string): PodcastHostProvider {
  const provider = providers.find((p) => p.key === key);
  if (!provider) throw new HttpError(400, tr('Podcast-Hosting "{key}" ist nicht verfügbar', { key }));
  return provider;
}

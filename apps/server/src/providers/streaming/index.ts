import { tr } from '../../lib/i18n.js';
import { HttpError } from '../../lib/http.js';
import { globalApp } from '../../services/oauthApps.js';
import type { StreamingProvider } from './types.js';
import { config } from '../../config.js';
import { DEMO } from '../planning/demo.js';
import { demoStreamingProvider } from './demo.js';
import { youtubeProvider } from './youtube.js';

export * from './types.js';

const providers: StreamingProvider[] = [youtubeProvider, demoStreamingProvider];

export function listStreamingProviders() {
  return providers.filter((p) => p.key !== DEMO).map((p) => ({ key: p.key, label: p.label, globalApp: Boolean(globalApp(p.key)), verified: config.googleVerified }));
}

export function getStreamingProvider(key: string): StreamingProvider {
  const provider = providers.find((p) => p.key === key);
  if (!provider) throw new HttpError(400, tr('Streaming-Plattform "{key}" ist nicht verfügbar', { key }));
  return provider;
}

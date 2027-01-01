import { msg, tr } from '../../lib/i18n.js';
import { Client } from 'basic-ftp';
import { randomBytes } from 'node:crypto';
import { isIP } from 'node:net';
import { config as appConfig } from '../../config.js';
import { resolvePublicHost } from '../../lib/safeFetch.js';
import type { HostConfig, PodcastHostProvider } from './types.js';

async function connect(config: HostConfig, secrets: HostConfig) {
  const client = new Client(30_000);
  const name = String(config.host ?? '').trim();
  // Im Betrieb nur öffentliche Server, und zwar genau die geprüfte Adresse (lokal ist z.B. FTP im Docker erlaubt)
  const host = appConfig.isProduction ? await resolvePublicHost(name) : name;
  await client.access({
    host,
    port: Number(config.port || 21),
    user: config.user,
    password: secrets.password,
    secure: config.secure === 'implicit' ? 'implicit' : config.secure === 'explicit',
    // Das Zertifikat gilt für den Namen, nicht für die IP
    secureOptions: { rejectUnauthorized: config.allowSelfSigned !== true, ...(isIP(name) ? {} : { servername: name }) },
  });
  if (config.directory) await client.ensureDir(config.directory);
  return client;
}

export const ftpProvider: PodcastHostProvider = {
  key: 'ftp',
  label: 'FTP-Server',
  fields: [
    { key: 'host', label: msg('Server'), type: 'text', required: true, placeholder: 'ftp.example.ch' },
    { key: 'port', label: msg('Port'), type: 'number', default: 21 },
    {
      key: 'secure',
      label: msg('Verschlüsselung'),
      type: 'select',
      default: 'explicit',
      options: [
        { value: 'explicit', label: msg('FTPS (explizit, empfohlen)') },
        { value: 'implicit', label: msg('FTPS (implizit, Port 990)') },
        { value: 'none', label: msg('Keine (unsicher)') },
      ],
    },
    { key: 'allowSelfSigned', label: msg('Selbstsignierte Zertifikate erlauben'), type: 'checkbox', default: false },
    { key: 'user', label: msg('Benutzername'), type: 'text', required: true },
    { key: 'password', label: msg('Passwort'), type: 'password', secret: true, required: true },
    { key: 'directory', label: msg('Verzeichnis'), type: 'text', placeholder: '/podcast', help: msg('Ordner auf dem FTP-Server, in den die MP3-Dateien hochgeladen werden') },
    {
      key: 'publicBaseUrl',
      label: msg('Öffentliche URL des Verzeichnisses'),
      type: 'text',
      required: true,
      placeholder: 'https://www.gemeinde.ch/podcast',
      help: msg('Unter dieser Adresse sind die hochgeladenen Dateien im Internet erreichbar'),
    },
  ],

  /**
   * Prüft nur über die Steuerverbindung (Port 21): Anmeldung, Verzeichnis und Schreibrechte
   * (Testordner anlegen und wieder löschen). Eine Datenverbindung (passive Ports) wird bewusst nicht
   * geöffnet – das Webhosting von kahal.tools lässt sie oft nicht zu, der Worker schon.
   */
  async test(config, secrets) {
    const client = await connect(config, secrets);
    try {
      const dir = await client.pwd();
      const probe = `.kahal-test-${randomBytes(4).toString('hex')}`;
      try {
        await client.send(`MKD ${probe}`);
        await client.send(`RMD ${probe}`);
      } catch (err) {
        throw new Error(tr('Anmeldung ok, aber keine Schreibrechte im Verzeichnis {dir}: {text}', { dir, text: err instanceof Error ? err.message : err }));
      }
      return tr('Anmeldung und Schreibrechte ok (Verzeichnis {dir}). Die eigentliche Dateiübertragung macht der Worker.', { dir });
    } finally {
      client.close();
    }
  },

  /** Löschen braucht nur die Steuerverbindung (DELE) und funktioniert deshalb auch vom Webhosting aus */
  async deleteFile(config, secrets, fileName) {
    const client = await connect(config, secrets);
    try {
      await client.remove(fileName, true);
    } finally {
      client.close();
    }
  },

  publicUrl(config, fileName) {
    return `${String(config.publicBaseUrl ?? '').replace(/\/$/, '')}/${encodeURIComponent(fileName)}`;
  },
};

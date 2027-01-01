import { createStoredTranslator, msg } from '../lib/i18n.js';

/**
 * Texte, die auf Deutsch in der Datenbank stehen, weil sie ohne Person im Hintergrund entstehen
 * (Meldungen des Podcast-Workers, Ergebnisse der Sicherheitsprüfung). Übersetzt werden sie beim Anzeigen.
 * Ändert sich einer dieser Texte im Worker oder in libraries.ts, muss er auch hier geändert werden.
 */
export const storedText = createStoredTranslator([
  // Podcast-Worker (apps/worker)
  msg('{error} – neuer Versuch folgt'),
  msg('Worker antwortet nicht mehr (Timeout)'),
  msg('Worker wurde neu gestartet'),
  msg('Episode hat kein Quellvideo'),
  msg('yt-dlp hat keine Audiodatei erzeugt'),
  msg('Die von YouTube geladene Audiodatei ist leer. Ist das Video schon vollständig verarbeitet (bei Livestreams einige Minuten nach Ende warten)?'),
  msg('Der Startpunkt ({start}) liegt hinter dem Ende des Videos ({end})'),
  msg('Die erstellte MP3-Datei enthält kein Audio. Bitte Start- und Endzeit prüfen.'),
  msg('Podcast-Hosting "{type}" wird vom Worker nicht unterstützt'),
  msg('Unbekannter Auftragstyp {type}'),
  msg('{cmd} konnte nicht gestartet werden: {error}'),
  msg('{cmd} beendet mit {code}:\n{output}'),
  // Sicherheitsprüfung (libraries.ts)
  msg('{title}: Image neu bauen'),
  msg('Sicherheitsupdate {version} ist verfügbar'),
  msg('Bekommt seit {date} keine Sicherheitsupdates mehr'),
  msg('Automatische Sicherheitsupdates sind ausgeschaltet'),
  msg('{n} Sicherheitsupdates sind nicht installiert'),
  msg('Betriebssystem'),
  msg('Firewall des Worker-Servers'),
  msg('Gruppe „{group}“ öffnet {protocol} {ports} für das ganze Internet. Der Worker braucht keine eingehenden Verbindungen.'),
  msg('alle Protokolle'),
  msg('auf allen Ports'),
  msg('Port {ports}'),
  msg('Zu viele Pakete'),
]);

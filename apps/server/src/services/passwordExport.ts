/** Passwörter als CSV im Aufbau von Bitwarden, den auch andere Passwortmanager einlesen */

export interface PasswordExportRow {
  category: string | null;
  title: string;
  url: string | null;
  username: string | null;
  password: string;
  notes: string;
}

const HEADER = ['folder', 'favorite', 'type', 'name', 'notes', 'fields', 'reprompt', 'login_uri', 'login_username', 'login_password', 'login_totp'];

/**
 * Die Werte bleiben unverändert: Der übliche Schutz vor Excel-Formeln (Apostroph davor) würde Passwörter verfälschen.
 * Ohne BOM, damit jeder Passwortmanager die erste Spalte erkennt.
 */
export function passwordsToCsv(rows: PasswordExportRow[]) {
  const quote = (v: string) => (/[",\r\n]|^\s|\s$/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const lines = rows.map((r) => [r.category ?? '', '', 'login', r.title, r.notes, '', '0', r.url ?? '', r.username ?? '', r.password, ''].map(quote).join(','));
  return `${[HEADER.join(','), ...lines].join('\r\n')}\r\n`;
}

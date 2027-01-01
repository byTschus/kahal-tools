import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { createConnection } from 'node:net';
import { fileURLToPath } from 'node:url';

/**
 * Umgebung für Tests mit Datenbank. Muss als erster Import stehen, weil config.ts und db.ts die Werte beim Laden lesen.
 * Läuft immer in einer eigenen Datenbank (Name endet auf _test), nie in der Entwicklungs-Datenbank: Die Tests löschen
 * Gemeinden mit verschobener Uhrzeit. Standard ist der Datenbank-Container aus docker-compose.yml.
 */
const target = new URL(process.env.TEST_DATABASE_URL ?? 'mysql://kahal:kahal@localhost:3306/kahal_test');
// Testdateien laufen gleichzeitig: Wer die ganze Datenbank prüft oder leert, braucht eine eigene (z.B. kahal_demo_test)
if (process.env.TEST_DB_PART) target.pathname = target.pathname.replace(/_test$/, `_${process.env.TEST_DB_PART}_test`);
const url = target.href;
const { hostname, port, pathname } = target;
if (!pathname.endsWith('_test')) throw new Error('TEST_DATABASE_URL: Der Name der Datenbank muss auf _test enden');

Object.assign(process.env, {
  DATABASE_URL: url,
  APP_URL: 'http://localhost:5173',
  SESSION_SECRET: 'test-session-secret-mit-genug-zeichen',
  ENCRYPTION_KEY: 'test-encryption-key-mit-genug-zeichen',
  OPERATOR_EMAIL: 'betreiber@example.org',
  SMTP_HOST: '',
  OPENSTACK_APP_CRED_ID: '',
});

const reachable = await new Promise<boolean>((resolve) => {
  const socket = createConnection({ host: hostname, port: Number(port || 3306), timeout: 15_000 }); // unter Last antwortet Docker langsam; läuft nichts, kommt der Fehler sofort
  const done = (ok: boolean) => {
    socket.destroy();
    resolve(ok);
  };
  socket.once('connect', () => done(true)).once('error', () => done(false)).once('timeout', () => done(false));
});

/** Grund zum Überspringen, falls die Datenbank nicht läuft (mit TEST_DATABASE_URL wird nie übersprungen) */
export const skipDb = reachable || process.env.TEST_DATABASE_URL ? false : 'Datenbank nicht erreichbar (docker compose up -d db)';

/** Legt die Test-Datenbank an bzw. bringt sie auf den neusten Stand */
export function migrateTestDb() {
  const cli = createRequire(import.meta.url).resolve('prisma/build/index.js');
  const schema = fileURLToPath(new URL('../../prisma/schema.prisma', import.meta.url));
  execFileSync(process.execPath, [cli, 'migrate', 'deploy', '--schema', schema], { stdio: 'pipe', env: process.env });
}

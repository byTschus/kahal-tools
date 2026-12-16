import { config } from '../config.js';
import { prisma } from '../db.js';
import { createOperatorLink, LINK_MINUTES } from '../lib/operatorSession.js';

/** Anmelde-Link für den Betreiber direkt auf dem Server erzeugen, falls der E-Mail-Versand nicht geht: npm run operator:link */
const [email] = config.operatorEmails;
if (!email) {
  console.error('OPERATOR_EMAIL ist in der .env nicht gesetzt.');
  process.exitCode = 1;
} else {
  console.log(`Link für ${email}, einmal und ${LINK_MINUTES} Minuten gültig:\n\n${await createOperatorLink(email)}\n`);
}
await prisma.$disconnect();

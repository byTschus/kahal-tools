import { isLanguage, msg, tr, type Language } from '../lib/i18n.js';
import { storedText } from '../services/storedTexts.js';
import type { Prisma, Tenant } from '@prisma/client';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { HttpError, notFound } from '../lib/http.js';
import {
  clearOperatorSession,
  createOperatorLink,
  isOperatorEmail,
  LINK_MINUTES,
  readOperatorSession,
  redeemOperatorToken,
  requireOperator,
  setOperatorSession,
} from '../lib/operatorSession.js';
import { createLimiter, rateLimit } from '../lib/rateLimit.js';
import { findPlanningProvider } from '../providers/planning/index.js';
import { checkLibraries, libraryState } from '../services/libraries.js';
import { startWorkerServer, stopWorkerServer, workerServerEnabled, workerServerStatus } from '../services/workerServer.js';
import { mailEnabled, sendMail } from '../services/mail.js';
import { isMailKey, layoutMail, listMailTemplates, previewMail, resetMailTemplate, saveMailTemplate, type MailKey } from '../services/mailTemplates.js';
import { getLifecycleSettings, LIFECYCLE_DEFAULTS, saveLifecycleSettings } from '../services/operatorSettings.js';
import { deleteTenant, restoreTenant, suspendTenant, unsuspendTenant } from '../services/tenantLifecycle.js';
import { tenantStatus } from '../services/tenantState.js';
import { assertAdminRemains } from '../services/users.js';

/**
 * Verwaltung durch den Betreiber (/operator). Die einzige Stelle, die über Gemeinden hinweg arbeitet.
 * - Eigene Anmeldung (requireOperator); Rechte in Gemeinden zählen hier nicht und umgekehrt.
 * - Nur Verwaltungsdaten: Antworten enthalten nie Inhalte (Passwörter, Wiki, Meldungen …), nur deren Anzahl, und nie
 *   Tokens. Deshalb überall ausdrücklich gewählte Felder statt ganzer Datensätze.
 * - Wird vor loadUser eingehängt: Der Besuch hier zählt nicht als Benutzung der eigenen Gemeinde.
 */
export const operatorRouter = Router();
const BASE = '/api/operator';

operatorRouter.use(BASE, (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

// ----- Anmeldung -----

const FIFTEEN_MIN = 15 * 60_000;
const tooMany = msg('Zu viele Versuche. Bitte in einer Viertelstunde erneut versuchen.');
/** Pro Adresse, unabhängig von der IP: schützt das Postfach des Betreibers */
const mailLimit = createLimiter({ max: 5, windowMs: FIFTEEN_MIN });

operatorRouter.get(`${BASE}/session`, async (req, res) => {
  res.json({ email: await readOperatorSession(req), configured: config.operatorEmails.length > 0, mailEnabled: mailEnabled() });
});

operatorRouter.post(`${BASE}/login/request`, rateLimit({ max: 10, windowMs: FIFTEEN_MIN, message: tooMany }), (req, res) => {
  const email = z.object({ email: z.string().max(190) }).parse(req.body).email.trim().toLowerCase();
  // Die Antwort verrät nicht, ob die Adresse stimmt; deshalb auch nicht auf den Versand warten
  if (isOperatorEmail(email) && !mailLimit(email)) void sendLoginLink(email);
  res.json({ ok: true, minutes: LINK_MINUTES });
});

/** Bewusst keine anpassbare Vorlage: Ein Fehler darin würde den Betreiber aussperren */
async function sendLoginLink(email: string) {
  try {
    const link = await createOperatorLink(email);
    const mail = layoutMail({
      subject: tr('Anmeldung als Betreiber von kahal.tools'),
      heading: tr('Anmeldung als Betreiber'),
      body: tr(`Mit diesem Link meldest du dich in der Verwaltung von kahal.tools an. Er gilt {LINK_MINUTES} Minuten und nur einmal.

Hast du ihn nicht angefordert? Dann ignoriere diese E-Mail.`, { LINK_MINUTES }),
      button: tr('Anmelden'),
      link,
    });
    await sendMail({ to: email, ...mail });
  } catch (err) {
    console.error('[operator] Anmelde-Link konnte nicht verschickt werden:', err instanceof Error ? err.message : err);
  }
}

operatorRouter.post(`${BASE}/login`, rateLimit({ max: 20, windowMs: FIFTEEN_MIN, message: tooMany }), async (req, res) => {
  const { token } = z.object({ token: z.string().min(1).max(200) }).parse(req.body);
  const email = await redeemOperatorToken(token);
  if (!email) throw new HttpError(400, tr('Der Link ist abgelaufen oder wurde schon benutzt. Bitte einen neuen anfordern.'));
  await setOperatorSession(res, email);
  console.log('[operator] Anmeldung');
  res.json({ email });
});

operatorRouter.post(`${BASE}/logout`, (_req, res) => {
  clearOperatorSession(res);
  res.json({ ok: true });
});

// Ab hier nur noch mit Betreiber-Sitzung
operatorRouter.use(BASE, requireOperator);

// ----- Gemeinden -----

const presentTenant = (t: Tenant) => ({
  id: t.id,
  name: t.name,
  slug: t.slug,
  provider: findPlanningProvider(t.planningProvider)?.label ?? t.planningProvider,
  createdAt: t.createdAt,
  lastActiveAt: t.lastActiveAt,
  status: tenantStatus(t),
  suspendedAt: t.suspendedAt,
  suspendReason: t.suspendReason,
  deletedAt: t.deletedAt,
  deletedBy: t.deletedBy,
  /** Wann endgültig gelöscht wird (gelöscht oder nach einer Warnung) */
  purgeAt: t.purgeAt ?? t.inactivityPurgeAt,
  inactivityWarnedAt: t.inactivityWarnedAt,
  inactivityError: t.inactivityError,
});

const userSelect = { id: true, tenantId: true, name: true, email: true, isAdmin: true, status: true, lastLoginAt: true } satisfies Prisma.UserSelect;

async function findTenant(id: unknown) {
  const tenant = await prisma.tenant.findUnique({ where: { id: String(id) } });
  if (!tenant) throw notFound(tr('Gemeinde'));
  return tenant;
}

const purging = () => new HttpError(409, tr('Die Gemeinde wird gerade endgültig gelöscht'));

operatorRouter.get(`${BASE}/tenants`, async (_req, res) => {
  const tenants = await prisma.tenant.findMany({ include: { _count: { select: { users: true } } }, orderBy: { name: 'asc' } });
  res.json(tenants.map((t) => ({ ...presentTenant(t), userCount: t._count.users })));
});

operatorRouter.get(`${BASE}/tenants/:id`, async (req, res) => {
  const tenant = await findTenant(req.params.id);
  const count = { livestreams: true, podcasts: true, visitorCounts: true, articles: true, defectReports: true, wikiPages: true, passwords: true } as const;
  const [users, { _count: c }, integrations] = await Promise.all([
    prisma.user.findMany({ where: { tenantId: tenant.id }, select: userSelect, orderBy: { name: 'asc' } }),
    prisma.tenant.findUniqueOrThrow({ where: { id: tenant.id }, select: { _count: { select: count } } }),
    prisma.integration.findMany({ where: { tenantId: tenant.id }, select: { kind: true } }),
  ]);
  res.json({
    ...presentTenant(tenant),
    users,
    counts: [
      { label: tr('Livestreams'), value: c.livestreams },
      { label: tr('Podcasts'), value: c.podcasts },
      { label: tr('Besuchererfassungen'), value: c.visitorCounts },
      { label: tr('Artikel'), value: c.articles },
      { label: tr('Defektmeldungen'), value: c.defectReports },
      { label: tr('Wiki-Seiten'), value: c.wikiPages },
      { label: tr('Passwörter'), value: c.passwords },
    ],
    streaming: integrations.some((i) => i.kind === 'streaming'),
    podcastHost: integrations.some((i) => i.kind === 'podcastHost'),
  });
});

operatorRouter.post(`${BASE}/tenants/:id/suspend`, async (req, res) => {
  const { reason } = z.object({ reason: z.string().trim().max(500).optional() }).parse(req.body ?? {});
  const tenant = await findTenant(req.params.id);
  if (!(await suspendTenant(tenant.id, reason || null))) throw purging();
  res.json({ ok: true });
});

operatorRouter.post(`${BASE}/tenants/:id/unsuspend`, async (req, res) => {
  const tenant = await findTenant(req.params.id);
  if (!(await unsuspendTenant(tenant.id))) throw purging();
  res.json({ ok: true });
});

operatorRouter.post(`${BASE}/tenants/:id/delete`, async (req, res) => {
  const { name } = z.object({ name: z.string() }).parse(req.body);
  const tenant = await findTenant(req.params.id);
  if (name.trim() !== tenant.name.trim()) throw new HttpError(400, tr('Der eingegebene Name stimmt nicht überein'));
  const result = await deleteTenant(tenant.id, tr('Der Betreiber von kahal.tools'));
  if (!result) throw new HttpError(409, tr('Die Gemeinde ist bereits gelöscht'));
  res.json({ purgeAt: result.purgeAt, mailsSent: result.mail.sent, mailError: result.mail.error });
});

operatorRouter.post(`${BASE}/tenants/:id/restore`, async (req, res) => {
  const tenant = await findTenant(req.params.id);
  if (!(await restoreTenant(tenant.id))) throw new HttpError(409, tr('Die Frist zum Wiederherstellen ist abgelaufen'));
  res.json({ ok: true });
});

// ----- Benutzer -----

const USER_LIMIT = 100;

operatorRouter.get(`${BASE}/users`, async (req, res) => {
  const q = String(req.query.q ?? '').trim().slice(0, 100);
  const users = await prisma.user.findMany({
    where: q ? { OR: [{ name: { contains: q } }, { email: { contains: q } }, { tenant: { name: { contains: q } } }] } : {},
    select: { ...userSelect, tenant: { select: { name: true } } },
    orderBy: { name: 'asc' },
    take: USER_LIMIT + 1,
  });
  res.json({ users: users.slice(0, USER_LIMIT).map(({ tenant, ...u }) => ({ ...u, tenantName: tenant.name })), more: users.length > USER_LIMIT });
});

async function findUser(id: unknown) {
  const user = await prisma.user.findUnique({ where: { id: String(id) }, select: { id: true, tenantId: true, isAdmin: true } });
  if (!user) throw notFound(tr('Benutzer'));
  return user;
}

operatorRouter.patch(`${BASE}/users/:id`, async (req, res) => {
  const body = z.object({ isAdmin: z.boolean().optional(), status: z.enum(['active', 'disabled']).optional() }).parse(req.body);
  const user = await findUser(req.params.id);
  if (user.isAdmin && (body.isAdmin === false || body.status === 'disabled')) await assertAdminRemains(user.tenantId, user.id);
  res.json(await prisma.user.update({ where: { id: user.id }, data: { isAdmin: body.isAdmin, status: body.status }, select: userSelect }));
});

operatorRouter.delete(`${BASE}/users/:id`, async (req, res) => {
  const user = await findUser(req.params.id);
  if (user.isAdmin) await assertAdminRemains(user.tenantId, user.id);
  await prisma.user.delete({ where: { id: user.id } });
  res.json({ ok: true });
});

// ----- Fristen -----

operatorRouter.get(`${BASE}/lifecycle`, async (_req, res) => {
  res.json({ settings: await getLifecycleSettings(), defaults: LIFECYCLE_DEFAULTS, mailEnabled: mailEnabled(), schedulerEnabled: config.runScheduler });
});

operatorRouter.put(`${BASE}/lifecycle`, async (req, res) => {
  res.json(await saveLifecycleSettings(req.body));
});

// ----- Libraries -----

/** Die Ergebnisse der Prüfung sind auf Deutsch gespeichert */
const translateFindings = <T extends Awaited<ReturnType<typeof libraryState>>>(state: T): T =>
  state && { ...state, findings: state.findings?.map((f) => ({ ...f, name: storedText(f.name), title: storedText(f.title) })) };

operatorRouter.get(`${BASE}/libraries`, async (_req, res) => {
  res.json(translateFindings(await libraryState()));
});

// ----- Worker-Server: Status, von Hand starten und stoppen (nur hier, nicht für Gemeinden) -----

operatorRouter.get(`${BASE}/worker-server`, async (_req, res) => {
  res.json(await workerServerStatus());
});

const requireWorkerServer = () => {
  if (!workerServerEnabled()) throw new HttpError(400, tr('Kein Worker-Server eingerichtet (OPENSTACK_* und WORKER_SERVER_ID in der .env)'));
};

operatorRouter.post(`${BASE}/worker-server/start`, async (_req, res) => {
  requireWorkerServer();
  console.log('[operator] Worker-Server von Hand gestartet');
  res.json({ changed: await startWorkerServer() });
});

operatorRouter.post(`${BASE}/worker-server/stop`, async (_req, res) => {
  requireWorkerServer();
  const result = await stopWorkerServer();
  if (result.changed) console.log('[operator] Worker-Server von Hand gestoppt');
  res.json(result);
});

operatorRouter.post(`${BASE}/libraries/check`, async (_req, res) => {
  res.json(translateFindings(await checkLibraries()));
});

// ----- E-Mail-Vorlagen -----

function mailKey(value: unknown): MailKey {
  const key = String(value);
  if (!isMailKey(key)) throw notFound(tr('Vorlage'));
  return key;
}

/** Sprache der bearbeiteten Vorlage (nicht der Oberfläche) */
const mailLanguage = (req: Request): Language => (isLanguage(req.query.language) ? req.query.language : 'de');

operatorRouter.get(`${BASE}/mails`, async (req, res) => {
  res.json(await listMailTemplates(mailLanguage(req)));
});

operatorRouter.put(`${BASE}/mails/:key`, async (req, res) => {
  await saveMailTemplate(mailKey(req.params.key), req.body, mailLanguage(req));
  res.json({ ok: true });
});

operatorRouter.delete(`${BASE}/mails/:key`, async (req, res) => {
  await resetMailTemplate(mailKey(req.params.key), mailLanguage(req));
  res.json({ ok: true });
});

operatorRouter.post(`${BASE}/mails/:key/preview`, (req, res) => {
  res.json(previewMail(mailKey(req.params.key), req.body, mailLanguage(req)));
});

/** Die Vorschau an sich selbst schicken (nur an die eigene Adresse) */
operatorRouter.post(`${BASE}/mails/:key/test`, async (req, res) => {
  const mail = previewMail(mailKey(req.params.key), req.body, mailLanguage(req));
  if (mailLimit(`test:${req.operatorEmail}`)) throw new HttpError(429, tr(tooMany));
  await sendMail({ to: req.operatorEmail!, ...mail, subject: tr('[Test] {subject}', { subject: mail.subject }) });
  res.json({ ok: true, to: req.operatorEmail });
});

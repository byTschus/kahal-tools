import { randomBytes } from 'node:crypto';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { can, explicitPermissions } from '../permissions.js';
import { getSettings, saveSettings } from '../settings.js';
import { defectMail, mailEnabled, sendMail } from './mail.js';

/** Geheimer Link der öffentlichen Meldeseite (wird beim ersten Abruf erzeugt) */
export async function ensureReportToken(tenantId: string, renew = false) {
  const settings = await getSettings(tenantId, 'material');
  if (settings.reportToken && !renew) return settings.reportToken;
  const reportToken = randomBytes(12).toString('base64url');
  await saveSettings(tenantId, 'material', { ...settings, reportToken });
  return reportToken;
}

export const reportUrl = (token: string, articleId?: string) => `${config.appUrl}/melden/${token}${articleId ? `/${articleId}` : ''}`;

/**
 * Wer bei Defektmeldungen benachrichtigt wird: aktive Benutzer mit dem Recht "Meldungen erhalten" beim Material
 * (ausdrücklich vergeben, direkt oder über eine Gruppe). Hat niemand dieses Recht, werden die Admins benachrichtigt.
 */
export async function reportRecipients(tenantId: string) {
  const users = await prisma.user.findMany({
    where: { tenantId, status: 'active' },
    include: { groups: { include: { group: true } } },
    orderBy: { name: 'asc' },
  });
  const explicit = users.filter((u) => can(explicitPermissions(u), 'material', 'notify'));
  const list = explicit.length ? explicit : users.filter((u) => u.isAdmin);
  return { fallbackToAdmins: !explicit.length, users: list.map((u) => ({ id: u.id, name: u.name, email: u.email })) };
}

/** Kurzinfo zum Artikel für die E-Mail */
function articleInfo(a: { brand: string | null; model: string | null; location: string | null; serialNumber: string | null; inventoryNumber: string | null }) {
  return [
    [a.brand, a.model].filter(Boolean).join(' '),
    a.location ? `Standort: ${a.location}` : '',
    a.inventoryNumber ? `Inventar-Nr.: ${a.inventoryNumber}` : '',
    a.serialNumber ? `Seriennummer: ${a.serialNumber}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

/** Speichert eine Defektmeldung, markiert den Artikel als defekt und benachrichtigt die Verantwortlichen */
export async function createDefectReport(
  tenantId: string,
  articleId: string,
  input: { reporterName: string; reporterEmail?: string | null; description: string },
) {
  const article = await prisma.article.findFirst({ where: { id: articleId, tenantId }, include: { tenant: { select: { name: true } } } });
  if (!article) throw new Error('Artikel nicht gefunden');
  const report = await prisma.defectReport.create({
    data: { tenantId, articleId, reporterName: input.reporterName, reporterEmail: input.reporterEmail || null, description: input.description },
  });
  if (article.status === 'ok') await prisma.article.update({ where: { id: article.id }, data: { status: 'defect' } });

  let notified = 0;
  if (mailEnabled()) {
    const { users } = await reportRecipients(tenantId);
    const mail = defectMail({
      churchName: article.tenant.name,
      articleName: article.name,
      articleInfo: articleInfo(article),
      reporterName: input.reporterName,
      reporterEmail: input.reporterEmail,
      description: input.description,
      url: `${config.appUrl}/material?tab=reports&report=${report.id}`,
    });
    for (const u of users) {
      if (!u.email) continue;
      try {
        await sendMail({ to: u.email, ...mail });
        notified++;
      } catch (err) {
        console.warn(`[material] Meldung an ${u.email} fehlgeschlagen:`, err instanceof Error ? err.message : err);
      }
    }
  }
  return { report, notified };
}

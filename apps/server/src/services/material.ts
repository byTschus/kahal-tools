import { tr, withLanguage } from '../lib/i18n.js';
import { LANGUAGE_FIELDS, userLanguage } from './language.js';
import { randomBytes } from 'node:crypto';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { can, explicitPermissions, type ToolKey } from '../permissions.js';
import { getSettings, saveSettings } from '../settings.js';
import { mailEnabled, sendMail } from './mail.js';
import { composeMail } from './mailTemplates.js';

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
 * Wer bei Defektmeldungen bzw. Vermietungen benachrichtigt wird: aktive Benutzer mit dem Recht "Meldungen erhalten" beim Tool
 * (ausdrücklich vergeben, direkt oder über eine Gruppe). Hat niemand dieses Recht, werden die Admins benachrichtigt.
 */
export async function reportRecipients(tenantId: string, tool: ToolKey = 'material') {
  const users = await prisma.user.findMany({
    where: { tenantId, status: 'active' },
    include: { groups: { include: { group: true } } },
    orderBy: { name: 'asc' },
  });
  const explicit = users.filter((u) => can(explicitPermissions(u), tool, 'notify'));
  const list = explicit.length ? explicit : users.filter((u) => u.isAdmin);
  return { fallbackToAdmins: !explicit.length, users: list.map((u) => ({ id: u.id, name: u.name, email: u.email, language: u.language })) };
}

/** Kurzinfo zum Artikel für die E-Mail */
function articleInfo(a: { brand: string | null; model: string | null; inventoryNumber: string | null; group?: { name: string } | null }) {
  return [
    [a.brand, a.model].filter(Boolean).join(' '),
    a.group ? tr('Baugruppe: {name}', { name: a.group.name }) : '',
    a.inventoryNumber ? tr('Inventar-Nr.: {inventoryNumber}', { inventoryNumber: a.inventoryNumber }) : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export interface ReportPhoto {
  fileName: string;
  mimeType: string;
  data: Buffer;
}

/** Fotos bis zu dieser Gesamtgrösse hängen an der E-Mail (grössere nur in der App) */
const MAX_MAIL_ATTACHMENTS = 10 * 1024 * 1024;

/**
 * Speichert eine Defektmeldung (mit Fotos), markiert den Artikel als defekt und benachrichtigt die Verantwortlichen.
 * Ohne Artikel (allgemeiner Link) beschreibt itemText das Gerät; die Zuordnung erfolgt später in der App.
 */
export async function createDefectReport(
  tenantId: string,
  articleId: string | null,
  input: { reporterName: string; reporterEmail?: string | null; reporterPhone?: string | null; description: string; itemText?: string | null; photos?: ReportPhoto[] },
) {
  const tenant = await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { name: true, ...LANGUAGE_FIELDS } });
  const article = articleId ? await prisma.article.findFirst({ where: { id: articleId, tenantId }, include: { group: { select: { name: true } } } }) : null;
  if (articleId && !article) throw new Error(tr('Artikel nicht gefunden'));
  const photos = input.photos ?? [];
  const report = await prisma.defectReport.create({
    data: {
      tenantId,
      articleId: article?.id ?? null,
      itemText: article ? null : input.itemText?.trim() || null,
      reporterName: input.reporterName,
      reporterEmail: input.reporterEmail || null,
      reporterPhone: input.reporterPhone || null,
      description: input.description,
      files: { create: photos.map((p) => ({ tenantId, fileName: p.fileName, mimeType: p.mimeType, size: p.data.length, data: new Uint8Array(p.data) })) },
    },
  });
  if (article?.status === 'ok') await prisma.article.update({ where: { id: article.id }, data: { status: 'defect' } });

  let notified = 0;
  if (mailEnabled()) {
    const { users } = await reportRecipients(tenantId);
    const total = photos.reduce((n, p) => n + p.data.length, 0);
    const attach = total <= MAX_MAIL_ATTACHMENTS;
    const compose = () => composeMail(
      'defect',
      {
        gemeinde: tenant.name,
        artikel: article?.name ?? input.itemText?.trim() ?? tr('Unbekanntes Gerät'),
        artikelinfo: article ? articleInfo(article) : tr('Ohne Artikel gemeldet – bitte in der App einem Artikel zuordnen.'),
        kontakt: [input.reporterName, input.reporterEmail, input.reporterPhone && tr('Tel. {reporterPhone}', { reporterPhone: input.reporterPhone })].filter(Boolean).join(' · '),
        beschreibung: input.description,
        fotos: photos.length ? attach ? tr('{n} {n|Foto|Fotos} im Anhang', { n: photos.length }) : tr('{n} {n|Foto|Fotos} in der App', { n: photos.length }) : '',
      },
      `${config.appUrl}/material?tab=reports&report=${report.id}`,
    );
    const attachments = attach ? photos.map((p) => ({ filename: p.fileName, content: p.data, contentType: p.mimeType })) : [];
    for (const u of users) {
      if (!u.email) continue;
      try {
        const mail = await withLanguage(userLanguage(u, tenant), compose);
        await sendMail({ to: u.email, replyTo: input.reporterEmail || undefined, ...mail, attachments });
        notified++;
      } catch (err) {
        console.warn(`[material] Meldung an ${u.email} fehlgeschlagen:`, err instanceof Error ? err.message : err);
      }
    }
  }
  return { report, notified };
}

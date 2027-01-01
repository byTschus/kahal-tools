import { tr } from '../lib/i18n.js';
import { prisma } from '../db.js';
import { HttpError } from '../lib/http.js';

/** Vor dem Entfernen oder Herabstufen eines Administrators: Es muss ein anderer aktiver bleiben */
export async function assertAdminRemains(tenantId: string, excludingUserId: string) {
  const admins = await prisma.user.count({ where: { tenantId, isAdmin: true, status: 'active', id: { not: excludingUserId } } });
  if (admins === 0) throw new HttpError(400, tr('Es muss mindestens ein aktiver Administrator bleiben'));
}

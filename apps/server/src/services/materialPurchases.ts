import type { Article, ArticlePurchase, Prisma } from '@prisma/client';

/**
 * Käufe eines Artikels: derselbe Artikel kann mehrmals gekauft werden (Datum, Anzahl, Stückpreis, Garantie).
 * Hat ein Artikel Käufe, ist seine Anzahl die Summe der Käufe.
 */

export interface PurchaseInput {
  /** Vorhandener Kauf (sonst neu) */
  id?: string | null;
  date: Date | null;
  quantity: number;
  /** Preis pro Stück */
  price: number | null;
  currency: string;
  warrantyUntil: Date | null;
  note: string | null;
}

export const purchasesInclude = { purchases: { orderBy: [{ date: 'asc' }, { createdAt: 'asc' }], include: { _count: { select: { fileLinks: true } } } } } satisfies Prisma.ArticleInclude;

type PurchaseWithCount = ArticlePurchase & { _count?: { fileLinks: number } };

const num = (v: Prisma.Decimal | null) => (v == null ? null : Number(v));

export const presentPurchase = (p: PurchaseWithCount) => ({
  id: p.id,
  date: p.date,
  quantity: p.quantity,
  price: num(p.price),
  currency: p.currency,
  warrantyUntil: p.warrantyUntil,
  note: p.note,
  /** Anzahl Quittungen zu diesem Kauf */
  fileCount: p._count?.fileLinks ?? 0,
});

/** Artikel für die API (mit Käufen, Preise als Zahl) */
export const presentArticle = <T extends Article & { purchases: PurchaseWithCount[] }>({ purchases, ...a }: T) => ({ ...a, purchases: purchases.map(presentPurchase) });

/**
 * Zu jedem Eintrag den vorhandenen Kauf finden: über die ID, sonst (z.B. beim Import) über Datum und Preis.
 * So behalten die Käufe ihre Quittungen, wenn dieselbe Liste nochmals importiert wird.
 */
export function matchPurchases(existing: { id: string; date: Date | null; price: number | null }[], list: PurchaseInput[]): (string | null)[] {
  const free = new Map(existing.map((e) => [e.id, e]));
  const ids = list.map((p) => (p.id && free.delete(p.id) ? p.id : null));
  return list.map((p, i) => {
    if (ids[i]) return ids[i];
    const same = [...free.values()].find((e) => e.date?.getTime() === p.date?.getTime() && e.price === p.price);
    if (same) free.delete(same.id);
    return same?.id ?? null;
  });
}

/** Käufe eines Artikels ersetzen und die Anzahl nachführen. Ergebnis: IDs der Käufe in der Reihenfolge der Liste */
export async function replacePurchases(tx: Prisma.TransactionClient, tenantId: string, articleId: string, list: PurchaseInput[]): Promise<string[]> {
  const existing = await tx.articlePurchase.findMany({ where: { articleId, tenantId }, select: { id: true, date: true, price: true } });
  const matched = matchPurchases(
    existing.map((e) => ({ ...e, price: num(e.price) })),
    list,
  );
  await tx.articlePurchase.deleteMany({ where: { articleId, id: { notIn: matched.filter((id): id is string => Boolean(id)) } } });
  const ids: string[] = [];
  for (const [i, { id: _id, ...data }] of list.entries()) {
    const id = matched[i];
    const saved = id ? await tx.articlePurchase.update({ where: { id }, data }) : await tx.articlePurchase.create({ data: { ...data, tenantId, articleId } });
    ids.push(saved.id);
  }
  if (list.length) await tx.article.update({ where: { id: articleId }, data: { quantity: list.reduce((sum, p) => sum + p.quantity, 0) } });
  return ids;
}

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

export const purchasesInclude = { purchases: { orderBy: [{ date: 'asc' }, { createdAt: 'asc' }] } } satisfies Prisma.ArticleInclude;

const num = (v: Prisma.Decimal | null) => (v == null ? null : Number(v));

export const presentPurchase = (p: ArticlePurchase) => ({
  id: p.id,
  date: p.date,
  quantity: p.quantity,
  price: num(p.price),
  currency: p.currency,
  warrantyUntil: p.warrantyUntil,
  note: p.note,
});

/** Artikel für die API (mit Käufen, Preise als Zahl) */
export const presentArticle = <T extends Article & { purchases: ArticlePurchase[] }>({ purchases, ...a }: T) => ({ ...a, purchases: purchases.map(presentPurchase) });

/** Käufe eines Artikels ersetzen (vorhandene anhand der ID aktualisieren) und die Anzahl nachführen */
export async function replacePurchases(tx: Prisma.TransactionClient, tenantId: string, articleId: string, list: PurchaseInput[]) {
  const keep = list.map((p) => p.id).filter((id): id is string => Boolean(id));
  await tx.articlePurchase.deleteMany({ where: { articleId, id: { notIn: keep } } });
  for (const { id, ...data } of list) {
    // Nur Käufe dieses Artikels aktualisieren; unbekannte IDs werden neu angelegt
    const updated = id ? await tx.articlePurchase.updateMany({ where: { id, articleId, tenantId }, data }) : { count: 0 };
    if (!updated.count) await tx.articlePurchase.create({ data: { ...data, tenantId, articleId } });
  }
  if (list.length) await tx.article.update({ where: { id: articleId }, data: { quantity: list.reduce((sum, p) => sum + p.quantity, 0) } });
}

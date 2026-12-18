export interface WikiSpace {
  id: string;
  name: string;
  /** Nur für bestimmte Gruppen sichtbar */
  restricted: boolean;
  /** Nur mit dem Recht "Einstellungen" gefüllt */
  groupIds: string[];
}

export interface WikiPageInfo {
  id: string;
  spaceId: string;
  parentId: string | null;
  title: string;
  position: number;
  editedAt: string;
  updatedBy: string;
  /** Öffentlich geteilt */
  shared: boolean;
}

export interface WikiFile {
  id: string;
  fileName: string;
  mimeType: string;
  size: number;
  createdAt: string;
}

export interface WikiPageDetail extends WikiPageInfo {
  content: string;
  version: number;
  files: WikiFile[];
  articles: { id: string; name: string; imageUrl: string | null }[];
  /** Darf den öffentlichen Link sehen und ändern */
  canShare: boolean;
  shareUrl: string | null;
  sharedBy: string | null;
  sharedAt: string | null;
}

export interface WikiOverview {
  spaces: WikiSpace[];
  pages: WikiPageInfo[];
  groups: { id: string; name: string }[];
}

/** Unterseiten einer Seite bzw. oberste Seiten eines Bereichs */
export const childrenOf = (pages: WikiPageInfo[], spaceId: string, parentId: string | null) => pages.filter((p) => p.spaceId === spaceId && p.parentId === parentId);

/** Übergeordnete Seiten, oberste zuerst */
export function ancestorsOf(pages: WikiPageInfo[], page: { parentId: string | null }): WikiPageInfo[] {
  const out: WikiPageInfo[] = [];
  let parent = pages.find((p) => p.id === page.parentId);
  while (parent && !out.includes(parent)) {
    out.unshift(parent);
    parent = pages.find((p) => p.id === parent!.parentId);
  }
  return out;
}

/** Alle Seiten eines Bereichs in der Reihenfolge des Baums, mit Tiefe */
export function flatten(pages: WikiPageInfo[], spaceId: string, parentId: string | null = null, depth = 0): { page: WikiPageInfo; depth: number }[] {
  return childrenOf(pages, spaceId, parentId).flatMap((page) => [{ page, depth }, ...flatten(pages, spaceId, page.id, depth + 1)]);
}

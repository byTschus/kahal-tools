/** Hilfen für den Seitenbaum und die Suche im Wiki (ohne Datenbank, damit testbar) */

export interface TreeNode {
  id: string;
  parentId: string | null;
}

/** Die Seite selbst und alle Unterseiten */
export function subtreeIds(pages: TreeNode[], rootId: string): string[] {
  const children = new Map<string, string[]>();
  for (const p of pages) if (p.parentId) children.set(p.parentId, [...(children.get(p.parentId) ?? []), p.id]);
  const out: string[] = [];
  const seen = new Set<string>();
  const queue = [rootId];
  while (queue.length) {
    const id = queue.shift()!;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    queue.push(...(children.get(id) ?? []));
  }
  return out;
}

/** Markdown-Zeichen entfernen, damit Suchtreffer lesbar sind */
export function plainText(markdown: string): string {
  return markdown
    .replace(/^```.*$/gm, '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s*\|?[\s:|-]+\|[\s:|-]*$/gm, '')
    .replace(/^\s*(?:#{1,6}|>|[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/gm, '')
    .replace(/\\([\\`*_{}[\]()#+\-.!|>~=])/g, '$1')
    .replace(/(\*\*|~~|`)/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s*\|\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const searchTerms = (q: string) => [...new Set(q.toLowerCase().split(/\s+/).filter(Boolean))].slice(0, 8);

/** Treffer: alle Wörter müssen in Titel oder Text vorkommen. Ergebnis mit Ausschnitt, Titel-Treffer zählen mehr. */
export function searchPage(page: { title: string; content: string }, terms: string[]): { score: number; snippet: string } | null {
  const title = page.title.toLowerCase();
  const text = plainText(page.content);
  const lower = text.toLowerCase();
  let score = 0;
  let first = -1;
  for (const term of terms) {
    const inTitle = title.includes(term);
    const at = lower.indexOf(term);
    if (!inTitle && at < 0) return null;
    score += inTitle ? 10 : 1;
    if (at >= 0 && (first < 0 || at < first)) first = at;
  }
  const start = Math.max(0, first - 60);
  const snippet = text.slice(start, start + 180);
  return { score, snippet: `${start > 0 ? '…' : ''}${snippet}${start + 180 < text.length ? '…' : ''}` };
}

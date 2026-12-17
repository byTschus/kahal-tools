import { getSchema, type NodeViewRenderer } from '@tiptap/core';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import Image from '@tiptap/extension-image';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import { MarkdownManager } from '@tiptap/markdown';
import StarterKit from '@tiptap/starter-kit';

/**
 * Was das Wiki kann, und wie es als Markdown gespeichert wird. Ansicht, visueller Editor und Vorschau verwenden dieselben Bausteine.
 * Es gibt nur, was Markdown auch darstellen kann (keine verbundenen Zellen, keine Textfarben), damit beim Umschalten nichts verloren geht.
 */

type Render = (node: never, helpers: never, ctx: never) => string;
type Parse = (token: never, helpers: never) => unknown;

/** Text, der am Zeilenanfang wie Markdown aussieht ("1. ", "# "), soll Text bleiben */
export const escapeLineStart = (text: string) =>
  text
    .split('\n')
    .map((line) =>
      line
        .replace(/^(\s*)(#{1,6}|[-+])(?=\s|$)/, '$1\\$2')
        .replace(/^(\s*\d{1,9})([.)])(?=\s|$)/, '$1\\$2')
        .replace(/^(\s*)(=+|-{2,})(\s*)$/, '$1\\$2$3'),
    )
    .join('\n');

const starter = (codeBlockView?: () => NodeViewRenderer) =>
  StarterKit.extend({
    addExtensions() {
      return (this.parent?.() ?? []).map((ext) => {
        if (ext.name === 'codeBlock' && codeBlockView) return ext.extend({ addNodeView: codeBlockView } as object);
        // Der eigene Leser für nummerierte Listen rückt Folgeabsätze und Codeblöcke falsch ein und verliert Text: Standard verwenden
        if (ext.name === 'orderedList') return ext.extend({ markdownTokenizer: { name: 'orderedList', level: 'block', start: () => -1, tokenize: () => undefined } } as object);
        if (ext.name !== 'paragraph') return ext;
        const render = ext.config.renderMarkdown as Render;
        const parse = ext.config.parseMarkdown as Parse;
        return ext.extend({
          renderMarkdown: ((node, h, ctx) => escapeLineStart(render(node, h, ctx))) as Render,
          // Ein Bild allein in einem Absatz bleibt im Absatz (Bilder stehen hier immer im Text)
          parseMarkdown: ((token, h) => {
            const result = parse(token, h);
            const nodes = (Array.isArray(result) ? result : [result]) as { type?: string }[];
            return nodes.length > 0 && nodes.every((n) => n?.type === 'image') ? { type: 'paragraph', content: nodes } : result;
          }) as Parse,
        } as object);
      });
    },
  });

/** Ohne die zusätzlichen Leerzeilen der Erweiterung: sonst entstehen zwischen zwei Tabellen bei jedem Speichern leere Absätze */
const renderTable = Table.config.renderMarkdown as Render;
const CleanTable = Table.extend({ renderMarkdown: ((node, h, ctx) => renderTable(node, h, ctx).trim()) as Render } as object);

/** Eine Zelle enthält genau einen Absatz und belegt genau ein Feld (mehr kennt Markdown nicht) */
const singleCell = {
  content: 'paragraph',
  addAttributes(this: { parent?: () => Record<string, object> }) {
    const { align } = this.parent?.() ?? {};
    const one = { default: 1, parseHTML: () => 1 };
    return { align, colspan: one, rowspan: one, colwidth: { default: null, parseHTML: () => null } };
  },
};

export const wikiExtensions = (options: {
  editable: boolean;
  /** Darstellung von Codeblöcken (Diagramme); fehlt beim reinen Umwandeln */
  codeBlockView?: () => NodeViewRenderer;
}) => [
  starter(options.codeBlockView).configure({
    // Unterstrichen gibt es in Markdown nicht
    underline: false,
    heading: { levels: [1, 2, 3, 4, 5, 6] },
    link: { openOnClick: false, autolink: true, HTMLAttributes: { rel: 'noreferrer noopener', target: null } },
    dropcursor: options.editable ? undefined : false,
    gapcursor: options.editable ? undefined : false,
  }),
  CleanTable.configure({ resizable: false }),
  TableRow,
  TableHeader.extend(singleCell as object),
  TableCell.extend(singleCell as object),
  TaskList,
  TaskItem.configure({ nested: true }),
  Image.configure({ inline: true }),
];

let manager: MarkdownManager | null = null;
const markdown = () => (manager ??= new MarkdownManager({ extensions: wikiExtensions({ editable: true }) as never }));

export type WikiDoc = ReturnType<MarkdownManager['parse']>;

/** Leere Zellen, Listenpunkte usw. brauchen im Editor einen (leeren) Absatz */
const NEEDS_BLOCK = new Set(['doc', 'listItem', 'taskItem', 'blockquote', 'tableCell', 'tableHeader']);
const fillEmpty = (node: WikiDoc): WikiDoc => {
  const content = node.content?.map(fillEmpty);
  return NEEDS_BLOCK.has(node.type ?? '') && !content?.length ? { ...node, content: [{ type: 'paragraph' }] } : content ? { ...node, content } : node;
};

export const parseMarkdown = (text: string): WikiDoc => fillEmpty(markdown().parse(text));
/** Leere Absätze zwischen den Abschnitten kennt Markdown nicht; der Abstand ergibt sich von selbst */
export const toMarkdown = (doc: WikiDoc): string =>
  markdown()
    .serialize({ ...doc, content: doc.content?.filter((n) => n.type !== 'paragraph' || n.content?.length) })
    .trim();

/** Nur Buchstaben und Ziffern, zum Vergleichen des Inhalts */
const letters = (text: string) =>
  text
    .replace(/&(?:lt|gt|amp|quot|nbsp|#39);/g, '')
    .replace(/[^\p{L}\p{N}]/gu, '')
    .toLowerCase();

/** Passt der Text vollständig in den Editor? Sonst würde beim visuellen Bearbeiten etwas wegfallen (z.B. eingebettetes HTML). */
export function fitsEditor(text: string): boolean {
  try {
    const doc = parseMarkdown(text);
    getSchema(wikiExtensions({ editable: true }) as never).nodeFromJSON(doc).check();
    return letters(toMarkdown(doc)) === letters(text);
  } catch {
    return false;
  }
}

/** Nur http(s), E-Mail, Telefon und Adressen innerhalb von kahal.tools */
export const isSafeLink = (href: string) => /^(https?:\/\/|mailto:|tel:|\/(?!\/)|#)/i.test(href.trim());

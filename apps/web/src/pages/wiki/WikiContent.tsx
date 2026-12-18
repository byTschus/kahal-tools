import { EditorContent, useEditor } from '@tiptap/react';
import { useMemo, type MouseEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { codeBlockView } from './Diagram';
import { isSafeLink, parseMarkdown, wikiExtensions } from './markdown';

const readOnly = wikiExtensions({ editable: false, codeBlockView });

/** Formatierte Ansicht einer Seite (auch als Vorschau beim Schreiben) */
export function WikiContent({ content }: { content: string }) {
  const navigate = useNavigate();
  const doc = useMemo(() => {
    try {
      return parseMarkdown(content);
    } catch {
      return { type: 'doc', content: [{ type: 'paragraph', content: content ? [{ type: 'text', text: content }] : [] }] };
    }
  }, [content]);
  const editor = useEditor({ extensions: readOnly, content: doc, editable: false }, [doc]);

  const onClick = (e: MouseEvent) => {
    const target = e.target as HTMLElement;
    const link = target.closest('a');
    // Bilder und Zeichnungen in voller Grösse öffnen
    if (!link && target instanceof HTMLImageElement) return void window.open(target.src, '_blank', 'noopener,noreferrer');
    if (!link) return;
    const href = link.getAttribute('href') ?? '';
    // Entschärfte Links (z.B. javascript:) haben keine Adresse: nichts tun statt die Seite neu zu laden
    if (!href || !isSafeLink(href)) return void e.preventDefault();
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    // Seiten von kahal.tools im selben Fenster, alles andere (auch Anhänge) in einem neuen
    if (/^\/(?!api\/|\/)/.test(href)) navigate(href);
    else window.open(href, '_blank', 'noopener,noreferrer');
  };
  return (
    <div className="wiki-content" onClick={onClick}>
      <EditorContent editor={editor} />
    </div>
  );
}

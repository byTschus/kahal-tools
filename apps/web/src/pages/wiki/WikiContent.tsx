import { EditorContent, useEditor } from '@tiptap/react';
import { useMemo, type MouseEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { parseMarkdown, wikiExtensions } from './markdown';

const readOnly = wikiExtensions({ editable: false });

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
    const link = (e.target as HTMLElement).closest('a');
    const href = link?.getAttribute('href');
    if (!href || e.ctrlKey || e.metaKey || e.shiftKey) return;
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

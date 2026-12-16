import { Extension, type Editor } from '@tiptap/core';
import { Placeholder } from '@tiptap/extensions';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import { Bold, Code, ImagePlus, Italic, Link2, List, ListChecks, ListOrdered, Minus, Paperclip, Quote, Redo2, SquareCode, Strikethrough, Table2, Undo2, type LucideIcon } from 'lucide-react';
import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Alert, Button, Field, Modal, Tabs } from '../../components/ui';
import { usePref } from '../../lib/usePref';
import { Disclosure } from '../material/shared';
import { fitsEditor, isSafeLink, parseMarkdown, toMarkdown, wikiExtensions } from './markdown';
import { WikiContent } from './WikiContent';
import type { WikiFile, WikiPageInfo } from './types';

export const fileUrl = (f: Pick<WikiFile, 'id'>) => `/api/wiki/files/${f.id}`;
const isImage = (f: Pick<WikiFile, 'mimeType'>) => /^image\/(jpeg|png|webp|gif)$/.test(f.mimeType);
/** Ohne Zeichen, die in [Text](…) stören */
const label = (text: string) => text.replace(/[[\]\\]/g, '');
export const fileMarkdown = (f: WikiFile) => (isImage(f) ? `![${label(f.fileName)}](${fileUrl(f)})` : `[${label(f.fileName)}](${fileUrl(f)})`);

interface EditorProps {
  value: string;
  onChange: (markdown: string) => void;
  /** Datei zur Seite hochladen */
  upload: (file: File) => Promise<WikiFile>;
  /** Seiten, auf die verlinkt werden kann */
  pages: WikiPageInfo[];
}

/** Schreiben wie in Word oder direkt als Markdown mit Vorschau; gespeichert wird immer Markdown */
export function WikiEditor(props: EditorProps) {
  const [preferred, setPreferred] = usePref<'visual' | 'markdown'>('wiki.mode', 'visual');
  const [mode, setMode] = useState(() => (preferred === 'visual' && !fitsEditor(props.value) ? 'markdown' : preferred));
  const [notice, setNotice] = useState(preferred === 'visual' && mode === 'markdown');
  const [error, setError] = useState<string | null>(null);

  const change = (next: 'visual' | 'markdown') => {
    const blocked = next === 'visual' && !fitsEditor(props.value);
    setNotice(blocked);
    if (blocked) return;
    setMode(next);
    setPreferred(next);
  };
  const upload = async (file: File) => {
    setError(null);
    try {
      return await props.upload(file);
    } catch (e) {
      setError(`${file.name}: ${(e as Error).message}`);
      return null;
    }
  };

  return (
    <div className="wiki-editor">
      <Tabs
        tabs={[
          { key: 'visual', label: 'Visuell' },
          { key: 'markdown', label: 'Markdown' },
        ]}
        value={mode}
        onChange={change}
      />
      {notice && <Alert kind="info">Diese Seite enthält Markdown, das der visuelle Editor nicht darstellen kann. Damit nichts verloren geht, lässt sie sich nur als Markdown bearbeiten.</Alert>}
      <Alert>{error}</Alert>
      {mode === 'visual' ? <VisualEditor {...props} upload={upload} /> : <MarkdownEditor {...props} upload={upload} />}
    </div>
  );
}

type InnerProps = Omit<EditorProps, 'upload'> & { upload: (file: File) => Promise<WikiFile | null> };

// ----- Visuell -----

/** "| A | B |" und Enter macht daraus eine Tabelle */
const PipeTable = Extension.create({
  name: 'pipeTable',
  addKeyboardShortcuts() {
    return {
      Enter: ({ editor }) => {
        const { $from, empty } = editor.state.selection;
        if (!empty || $from.depth !== 1 || $from.parent.type.name !== 'paragraph') return false;
        const text = $from.parent.textContent.trim();
        if (!/^\|(?:[^|]*\|){2,}$/.test(text)) return false;
        const cells = text.slice(1, -1).split('|').map((c) => c.trim());
        const row = (type: string, values: string[]) => ({ type: 'tableRow', content: values.map((v) => ({ type, content: [{ type: 'paragraph', content: v ? [{ type: 'text', text: v }] : [] }] })) });
        const from = $from.before(1);
        return editor
          .chain()
          .insertContentAt({ from, to: $from.after(1) }, { type: 'table', content: [row('tableHeader', cells), row('tableCell', cells.map(() => ''))] })
          .command(({ tr, commands }) => {
            // Erste Zelle der zweiten Zeile
            const table = tr.doc.nodeAt(from);
            return table?.firstChild ? commands.setTextSelection(from + 1 + table.firstChild.nodeSize + 3) : true;
          })
          .run();
      },
    };
  },
});

const looksLikeMarkdown = (text: string) => /^(#{1,6} |\s*[-*+] |\s*\d+[.)] |> |```|\|.*\|)/m.test(text) || /\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\)/.test(text);

function VisualEditor({ value, onChange, upload, pages }: InnerProps) {
  const [linking, setLinking] = useState(false);
  const image = useRef<HTMLInputElement>(null);
  const attachment = useRef<HTMLInputElement>(null);
  const editorRef = useRef<Editor | null>(null);

  const insertFiles = async (files: File[], at?: number) => {
    for (const file of files) {
      const saved = await upload(file);
      const editor = editorRef.current;
      if (!saved || !editor || editor.isDestroyed) continue;
      const picture = { type: 'image', attrs: { src: fileUrl(saved), alt: label(saved.fileName) } };
      const node = isImage(saved)
        ? // Als eigener Absatz, ausser in Tabellen
          editor.isActive('table') ? picture : { type: 'paragraph', content: [picture] }
        : { type: 'text', text: label(saved.fileName), marks: [{ type: 'link', attrs: { href: fileUrl(saved) } }] };
      if (at === undefined) editor.chain().focus().insertContent(node).run();
      else editor.chain().focus().insertContentAt(Math.min(at, editor.state.doc.content.size), node).run();
    }
  };

  const editor = useEditor({
    extensions: useMemo(() => [...wikiExtensions({ editable: true }), PipeTable, Placeholder.configure({ placeholder: 'Schreiben … (z.B. „# “ für einen Titel, „- “ für eine Liste, „| A | B |“ und Enter für eine Tabelle)' })], []),
    // Cursor ans Ende, damit Eingefügtes nicht vor dem Titel landet
    autofocus: 'end',
    content: useMemo(() => parseMarkdown(value), []), // eslint-disable-line react-hooks/exhaustive-deps
    onUpdate: ({ editor: e }) => onChange(toMarkdown(e.getJSON())),
    editorProps: {
      attributes: { 'aria-label': 'Inhalt der Seite', role: 'textbox', 'aria-multiline': 'true' },
      handlePaste: (_view, event) => {
        const files = Array.from(event.clipboardData?.files ?? []);
        if (files.length) {
          void insertFiles(files);
          return true;
        }
        // Eingefügtes Markdown gleich formatieren
        const text = event.clipboardData?.getData('text/plain') ?? '';
        if (event.clipboardData?.getData('text/html') || !looksLikeMarkdown(text) || editorRef.current?.isActive('codeBlock') || !fitsEditor(text)) return false;
        return editorRef.current?.commands.insertContent(parseMarkdown(text).content ?? []) ?? false;
      },
      handleDrop: (view, event) => {
        const files = Array.from(event.dataTransfer?.files ?? []);
        if (!files.length) return false;
        event.preventDefault();
        void insertFiles(files, view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos);
        return true;
      },
    },
  });

  useEffect(() => {
    editorRef.current = editor;
  }, [editor]);

  const pick = (input: HTMLInputElement) => {
    const files = Array.from(input.files ?? []);
    input.value = '';
    void insertFiles(files);
  };
  return (
    <>
      <input ref={image} type="file" accept="image/*" multiple hidden onChange={(e) => pick(e.target)} />
      <input ref={attachment} type="file" multiple hidden onChange={(e) => pick(e.target)} />
      <div className="editor-box">
        <Toolbar editor={editor} onLink={() => setLinking(true)} onImage={() => image.current?.click()} onFile={() => attachment.current?.click()} />
        <div className="wiki-content">
          <EditorContent editor={editor} />
        </div>
      </div>
      {linking && (
        <LinkModal
          pages={pages}
          href={(editor.getAttributes('link').href as string | undefined) ?? ''}
          onClose={() => setLinking(false)}
          onRemove={editor.isActive('link') ? () => editor.chain().focus().extendMarkRange('link').unsetLink().run() : undefined}
          onPick={(href, text) => {
            const chain = editor.chain().focus();
            if (editor.state.selection.empty && !editor.isActive('link')) chain.insertContent({ type: 'text', text, marks: [{ type: 'link', attrs: { href } }] }).run();
            else chain.extendMarkRange('link').setLink({ href }).run();
          }}
        />
      )}
    </>
  );
}

function ToolButton({ icon: Icon, title, active, disabled, onClick }: { icon: LucideIcon; title: string; active?: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    // mousedown: die Auswahl im Text bleibt erhalten
    <button type="button" className={`tool-button ${active ? 'active' : ''}`} title={title} aria-label={title} aria-pressed={active} disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={onClick}>
      <Icon size={16} />
    </button>
  );
}

function Toolbar({ editor, onLink, onImage, onFile }: { editor: Editor; onLink: () => void; onImage: () => void; onFile: () => void }) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      heading: [1, 2, 3].find((level) => e.isActive('heading', { level })) ?? 0,
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      strike: e.isActive('strike'),
      code: e.isActive('code'),
      link: e.isActive('link'),
      bullet: e.isActive('bulletList'),
      ordered: e.isActive('orderedList'),
      task: e.isActive('taskList'),
      quote: e.isActive('blockquote'),
      codeBlock: e.isActive('codeBlock'),
      table: e.isActive('table'),
      undo: e.can().undo(),
      redo: e.can().redo(),
    }),
  });
  const run = () => editor.chain().focus();
  return (
    <div className="editor-toolbar" role="toolbar" aria-label="Formatierung">
      <select
        aria-label="Absatzart"
        value={s.heading}
        onChange={(e) => {
          const level = Number(e.target.value);
          if (level) run().setHeading({ level: level as 1 | 2 | 3 }).run();
          else run().setParagraph().run();
        }}
      >
        <option value={0}>Text</option>
        <option value={1}>Titel 1</option>
        <option value={2}>Titel 2</option>
        <option value={3}>Titel 3</option>
      </select>
      <ToolButton icon={Bold} title="Fett" active={s.bold} onClick={() => run().toggleBold().run()} />
      <ToolButton icon={Italic} title="Kursiv" active={s.italic} onClick={() => run().toggleItalic().run()} />
      <ToolButton icon={Strikethrough} title="Durchgestrichen" active={s.strike} onClick={() => run().toggleStrike().run()} />
      <ToolButton icon={Code} title="Code im Text" active={s.code} onClick={() => run().toggleCode().run()} />
      <ToolButton icon={Link2} title="Link" active={s.link} onClick={onLink} />
      <span className="tool-gap" />
      <ToolButton icon={List} title="Liste" active={s.bullet} onClick={() => run().toggleBulletList().run()} />
      <ToolButton icon={ListOrdered} title="Nummerierte Liste" active={s.ordered} onClick={() => run().toggleOrderedList().run()} />
      <ToolButton icon={ListChecks} title="Checkliste" active={s.task} onClick={() => run().toggleTaskList().run()} />
      <ToolButton icon={Quote} title="Zitat" active={s.quote} onClick={() => run().toggleBlockquote().run()} />
      <ToolButton icon={SquareCode} title="Codeblock" active={s.codeBlock} onClick={() => run().toggleCodeBlock().run()} />
      <ToolButton icon={Minus} title="Trennlinie" onClick={() => run().setHorizontalRule().run()} />
      <span className="tool-gap" />
      <ToolButton icon={Table2} title="Tabelle" active={s.table} disabled={s.table} onClick={() => run().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()} />
      <ToolButton icon={ImagePlus} title="Bild" onClick={onImage} />
      <ToolButton icon={Paperclip} title="Datei anhängen" onClick={onFile} />
      <span className="tool-gap" />
      <ToolButton icon={Undo2} title="Rückgängig" disabled={!s.undo} onClick={() => run().undo().run()} />
      <ToolButton icon={Redo2} title="Wiederholen" disabled={!s.redo} onClick={() => run().redo().run()} />
      {s.table && (
        <div className="table-tools">
          {(
            [
              ['Zeile darunter', () => run().addRowAfter().run()],
              ['Spalte rechts', () => run().addColumnAfter().run()],
              ['Zeile löschen', () => run().deleteRow().run()],
              ['Spalte löschen', () => run().deleteColumn().run()],
              ['Tabelle löschen', () => run().deleteTable().run()],
            ] as [string, () => void][]
          ).map(([text, action]) => (
            <button key={text} type="button" className="chip" onMouseDown={(e) => e.preventDefault()} onClick={action}>
              {text}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ----- Markdown -----

const CHEATS: [string, ReactNode][] = [
  ['# Titel\n## Untertitel', 'Titel'],
  ['**fett** *kursiv* ~~weg~~', 'Hervorheben'],
  ['- Punkt\n  - darunter\n1. Schritt', 'Listen'],
  ['- [ ] offen\n- [x] erledigt', 'Checkliste'],
  ['| Kanal | Gerät |\n| --- | --- |\n| 1 | Pastor |', 'Tabelle'],
  ['[Text](https://…)\n![Bild](Adresse)', 'Link und Bild'],
  ['> Hinweis', 'Zitat'],
  ['```\nCode\n```', 'Codeblock'],
];

function MarkdownEditor({ value, onChange, upload, pages }: InnerProps) {
  const area = useRef<HTMLTextAreaElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [linking, setLinking] = useState(false);
  const preview = useDeferredValue(value);

  /** Auswahl ersetzen; über den Browser, damit Rückgängig (Ctrl+Z) funktioniert */
  const insert = (text: string) => {
    const el = area.current!;
    el.focus();
    if (!document.execCommand('insertText', false, text)) {
      el.setRangeText(text, el.selectionStart, el.selectionEnd, 'end');
      onChange(el.value);
    }
  };
  /** Als eigener Abschnitt: mit Leerzeile davor und danach, falls dort Text steht */
  const insertBlock = (text: string) => {
    const { value: all, selectionStart, selectionEnd } = area.current!;
    const before = all.slice(0, selectionStart);
    const after = all.slice(selectionEnd);
    const gap = (n: number) => '\n'.repeat(n);
    insert(`${before ? gap(2 - Math.min(2, /\n*$/.exec(before)![0].length)) : ''}${text}${after ? gap(2 - Math.min(2, /^\n*/.exec(after)![0].length)) : ''}`);
  };
  useEffect(() => {
    // Ohne Klick ins Feld am Ende einfügen
    area.current?.setSelectionRange(area.current.value.length, area.current.value.length);
  }, []);
  const addFiles = async (files: File[]) => {
    for (const f of files) {
      const saved = await upload(f);
      if (saved && area.current) insertBlock(fileMarkdown(saved));
    }
  };
  const selected = () => area.current?.value.slice(area.current.selectionStart, area.current.selectionEnd) ?? '';

  return (
    <>
      <input
        ref={file}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          void addFiles(files);
        }}
      />
      <div className="editor-toolbar standalone" role="toolbar" aria-label="Einfügen">
        <ToolButton icon={Table2} title="Tabelle" onClick={() => insertBlock('| Spalte 1 | Spalte 2 |\n| --- | --- |\n|  |  |')} />
        <ToolButton icon={ListChecks} title="Checkliste" onClick={() => insertBlock('- [ ] ')} />
        <ToolButton icon={Link2} title="Link" onClick={() => setLinking(true)} />
        <ToolButton icon={Paperclip} title="Bild oder Datei" onClick={() => file.current?.click()} />
      </div>
      <div className="markdown-split">
        <textarea
          ref={area}
          aria-label="Inhalt als Markdown"
          spellCheck
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onPaste={(e) => {
            const files = Array.from(e.clipboardData.files);
            if (!files.length) return;
            e.preventDefault();
            void addFiles(files);
          }}
          onDrop={(e) => {
            const files = Array.from(e.dataTransfer.files);
            if (!files.length) return;
            e.preventDefault();
            void addFiles(files);
          }}
        />
        <div className="markdown-preview" aria-label="Vorschau">
          {preview.trim() ? <WikiContent content={preview} /> : <p className="muted">Hier erscheint die Vorschau.</p>}
        </div>
      </div>
      <Disclosure title="Markdown-Hilfe" summary="Titel, Listen, Tabellen …">
        <div className="cheats">
          {CHEATS.map(([code, name]) => (
            <div key={code}>
              <small className="muted">{name}</small>
              <pre>{code}</pre>
            </div>
          ))}
        </div>
      </Disclosure>
      {linking && <LinkModal pages={pages} href="" onClose={() => setLinking(false)} onPick={(href, text) => insert(`[${selected() || label(text)}](${href})`)} />}
    </>
  );
}

// ----- Link -----

/** Link auf eine Wiki-Seite oder eine Adresse */
function LinkModal({ pages, href, onPick, onRemove, onClose }: { pages: WikiPageInfo[]; href: string; onPick: (href: string, text: string) => void; onRemove?: () => void; onClose: () => void }) {
  const [value, setValue] = useState(href);
  const q = value.trim().toLowerCase();
  const isPath = /^[/#]|:/.test(q) || /^\S+\.[a-z]{2,}(\/|$)/i.test(q);
  const url = isPath && !/^([/#]|[a-z]+:)/i.test(q) ? `https://${value.trim()}` : value.trim();
  const hits = isPath ? [] : pages.filter((p) => p.title.toLowerCase().includes(q)).slice(0, 30);
  const pick = (target: string, text: string) => {
    onClose();
    onPick(target, text);
  };
  return (
    <Modal
      title="Link"
      onClose={onClose}
      footer={
        <>
          {onRemove && (
            <Button
              variant="danger"
              onClick={() => {
                onClose();
                onRemove();
              }}
            >
              Link entfernen
            </Button>
          )}
          <Button variant="primary" disabled={!isPath || !isSafeLink(url)} onClick={() => pick(url, value.trim())}>
            Adresse verlinken
          </Button>
        </>
      }
    >
      <Field label="Adresse oder Wiki-Seite">
        <input type="text" value={value} autoFocus placeholder="https://… oder Titel der Seite" onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && isPath && isSafeLink(url) && pick(url, value.trim())} />
      </Field>
      {isPath && !isSafeLink(url) && <Alert>Diese Art von Adresse ist nicht erlaubt.</Alert>}
      {hits.length > 0 && (
        <div className="picker-list">
          {hits.map((p) => (
            <button key={p.id} type="button" className="picker-item" onClick={() => pick(`/wiki/${p.id}`, p.title)}>
              <Link2 size={15} />
              <span className="cell-title">{p.title}</span>
            </button>
          ))}
        </div>
      )}
    </Modal>
  );
}

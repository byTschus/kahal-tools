import { tr } from '../../lib/i18n';
import { Extension, type Editor } from '@tiptap/core';
import { Placeholder } from '@tiptap/extensions';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import { Bold, Code, ImagePlus, Italic, Link2, List, ListChecks, ListOrdered, Minus, Paperclip, PenTool, Quote, Redo2, SquareCode, Strikethrough, Table2, Undo2, Workflow, type LucideIcon } from 'lucide-react';
import { lazy, Suspense, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Alert, Button, Field, Modal, Tabs } from '../../components/ui';
import { usePref } from '../../lib/usePref';
import { Disclosure } from '../material/shared';
import { codeBlockView } from './Diagram';
import { DIAGRAM_LANGUAGE, DIAGRAM_TEMPLATES } from './diagramTemplates';
import { fitsEditor, isSafeLink, parseMarkdown, toMarkdown, wikiExtensions } from './markdown';
import { WikiContent } from './WikiContent';
import type { WikiFile, WikiPageInfo } from './types';

const DrawingEditor = lazy(() => {
  // Vor dem Laden setzen: Schriften vom eigenen Server statt von einem fremden (siehe vite.config.ts)
  Object.assign(window, { EXCALIDRAW_ASSET_PATH: '/excalidraw/' });
  return import('./DrawingEditor');
});

export const fileUrl = (f: Pick<WikiFile, 'id'>) => `/api/wiki/files/${f.id}`;
/** Zeichnung: PNG, das die Zeichendaten mit enthält */
export const isDrawing = (f: Pick<WikiFile, 'fileName'>) => f.fileName.endsWith('.excalidraw.png');
const isImage = (f: Pick<WikiFile, 'mimeType'>) => /^image\/(jpeg|png|webp|gif)$/.test(f.mimeType);
/** Ohne Zeichen, die in [Text](…) stören */
const label = (text: string) => text.replace(/\.excalidraw\.png$/, '').replace(/[[\]\\]/g, '');
export const fileMarkdown = (f: WikiFile) => (isImage(f) ? `![${label(f.fileName)}](${fileUrl(f)})` : `[${label(f.fileName)}](${fileUrl(f)})`);

interface EditorProps {
  value: string;
  onChange: (markdown: string) => void;
  /** Datei zur Seite hochladen */
  upload: (file: File) => Promise<WikiFile>;
  /** Seiten, auf die verlinkt werden kann */
  pages: WikiPageInfo[];
  /** Dateien der Seite (um Zeichnungen zu erkennen) */
  files: WikiFile[];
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
          { key: 'visual', label: tr('Visuell') },
          { key: 'markdown', label: tr('Markdown') },
        ]}
        value={mode}
        onChange={change}
      />
      {notice && <Alert kind="info">{tr('Diese Seite enthält Markdown, das der visuelle Editor nicht darstellen kann. Damit nichts verloren geht, lässt sie sich nur als Markdown bearbeiten.')}</Alert>}
      <Alert>{error}</Alert>
      {mode === 'visual' ? <VisualEditor {...props} upload={upload} /> : <MarkdownEditor {...props} upload={upload} />}
    </div>
  );
}

type InnerProps = Omit<EditorProps, 'upload'> & { upload: (file: File) => Promise<WikiFile | null> };

/** Zeicheneditor; gespeichert wird immer eine neue Datei, damit frühere Fassungen der Seite ihre Zeichnung behalten */
function DrawingDialog({ source, upload, onSaved, onClose }: { source: string | null; upload: InnerProps['upload']; onSaved: (file: WikiFile) => void; onClose: () => void }) {
  return (
    <Suspense fallback={<Modal title={tr('Zeichnung')} onClose={onClose}>{tr('Zeicheneditor wird geladen …')}</Modal>}>
      <DrawingEditor
        source={source}
        onClose={onClose}
        onSave={async (image) => {
          const saved = await upload(new File([image], tr('Zeichnung.excalidraw.png'), { type: 'image/png' }));
          if (saved) onSaved(saved);
          return Boolean(saved);
        }}
      />
    </Suspense>
  );
}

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

function VisualEditor({ value, onChange, upload, pages, files }: InnerProps) {
  const [linking, setLinking] = useState(false);
  /** Offene Zeichnung: Adresse oder null für eine neue */
  const [drawing, setDrawing] = useState<{ source: string | null } | null>(null);
  const filesRef = useRef(files);
  filesRef.current = files;
  const drawingAt = (src: unknown) => filesRef.current.find((f) => isDrawing(f) && fileUrl(f) === src);
  const image = useRef<HTMLInputElement>(null);
  const attachment = useRef<HTMLInputElement>(null);
  const editorRef = useRef<Editor | null>(null);

  const insertFiles = async (list: File[], at?: number) => {
    for (const file of list) {
      const saved = await upload(file);
      if (saved) insertFile(saved, at);
    }
  };
  const insertFile = (saved: WikiFile, at?: number) => {
    const editor = editorRef.current;
    if (!editor || editor.isDestroyed) return;
    const picture = { type: 'image', attrs: { src: fileUrl(saved), alt: label(saved.fileName) } };
    const node = isImage(saved)
      ? // Als eigener Absatz, ausser in Tabellen
        editor.isActive('table') ? picture : { type: 'paragraph', content: [picture] }
      : { type: 'text', text: label(saved.fileName), marks: [{ type: 'link', attrs: { href: fileUrl(saved) } }] };
    if (at === undefined) editor.chain().focus().insertContent(node).run();
    else editor.chain().focus().insertContentAt(Math.min(at, editor.state.doc.content.size), node).run();
  };
  const replaceDrawing = (source: string, saved: WikiFile) =>
    editorRef.current
      ?.chain()
      .command(({ tr, state }) => {
        state.doc.descendants((node, pos) => {
          if (node.type.name === 'image' && node.attrs.src === source) tr.setNodeMarkup(pos, undefined, { ...node.attrs, src: fileUrl(saved) });
        });
        return true;
      })
      .run();

  const editor = useEditor({
    extensions: useMemo(() => [...wikiExtensions({ editable: true, codeBlockView }), PipeTable, Placeholder.configure({ placeholder: tr('Schreiben … (z.B. „# “ für einen Titel, „- “ für eine Liste, „| A | B |“ und Enter für eine Tabelle)') })], []),
    // Cursor ans Ende, damit Eingefügtes nicht vor dem Titel landet
    autofocus: 'end',
    content: useMemo(() => parseMarkdown(value), []), // eslint-disable-line react-hooks/exhaustive-deps
    onUpdate: ({ editor: e }) => onChange(toMarkdown(e.getJSON())),
    editorProps: {
      attributes: { 'aria-label': tr('Inhalt der Seite'), role: 'textbox', 'aria-multiline': 'true' },
      handleDoubleClickOn: (_view, _pos, node) => {
        if (node.type.name !== 'image' || !drawingAt(node.attrs.src)) return false;
        setDrawing({ source: node.attrs.src as string });
        return true;
      },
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
        <Toolbar
          editor={editor}
          isDrawing={(src) => Boolean(drawingAt(src))}
          onDraw={(source) => setDrawing({ source })}
          onLink={() => setLinking(true)} onImage={() => image.current?.click()} onFile={() => attachment.current?.click()} />
        <div className="wiki-content">
          <EditorContent editor={editor} />
        </div>
      </div>
      {drawing && <DrawingDialog source={drawing.source} upload={upload} onClose={() => setDrawing(null)} onSaved={(f) => (drawing.source ? replaceDrawing(drawing.source, f) : insertFile(f))} />}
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

function Toolbar({
  editor,
  isDrawing: drawingSelected,
  onDraw,
  onLink,
  onImage,
  onFile,
}: {
  editor: Editor;
  isDrawing: (src: unknown) => boolean;
  /** Neue Zeichnung (null) oder die ausgewählte bearbeiten */
  onDraw: (source: string | null) => void;
  onLink: () => void;
  onImage: () => void;
  onFile: () => void;
}) {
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
      image: e.isActive('image') ? (e.getAttributes('image').src as string) : null,
      undo: e.can().undo(),
      redo: e.can().redo(),
    }),
  });
  const run = () => editor.chain().focus();
  const drawing = s.image && drawingSelected(s.image) ? s.image : null;
  return (
    <div className="editor-toolbar" role="toolbar" aria-label={tr('Formatierung')}>
      <select
        aria-label={tr('Absatzart')}
        value={s.heading}
        onChange={(e) => {
          const level = Number(e.target.value);
          if (level) run().setHeading({ level: level as 1 | 2 | 3 }).run();
          else run().setParagraph().run();
        }}
      >
        <option value={0}>{tr('Text')}</option>
        <option value={1}>{tr('Titel 1')}</option>
        <option value={2}>{tr('Titel 2')}</option>
        <option value={3}>{tr('Titel 3')}</option>
      </select>
      <ToolButton icon={Bold} title={tr('Fett')} active={s.bold} onClick={() => run().toggleBold().run()} />
      <ToolButton icon={Italic} title={tr('Kursiv')} active={s.italic} onClick={() => run().toggleItalic().run()} />
      <ToolButton icon={Strikethrough} title={tr('Durchgestrichen')} active={s.strike} onClick={() => run().toggleStrike().run()} />
      <ToolButton icon={Code} title={tr('Code im Text')} active={s.code} onClick={() => run().toggleCode().run()} />
      <ToolButton icon={Link2} title={tr('Link')} active={s.link} onClick={onLink} />
      <span className="tool-gap" />
      <ToolButton icon={List} title={tr('Liste')} active={s.bullet} onClick={() => run().toggleBulletList().run()} />
      <ToolButton icon={ListOrdered} title={tr('Nummerierte Liste')} active={s.ordered} onClick={() => run().toggleOrderedList().run()} />
      <ToolButton icon={ListChecks} title={tr('Checkliste')} active={s.task} onClick={() => run().toggleTaskList().run()} />
      <ToolButton icon={Quote} title={tr('Zitat')} active={s.quote} onClick={() => run().toggleBlockquote().run()} />
      <ToolButton icon={SquareCode} title={tr('Codeblock')} active={s.codeBlock} onClick={() => run().toggleCodeBlock().run()} />
      <ToolButton icon={Minus} title={tr('Trennlinie')} onClick={() => run().setHorizontalRule().run()} />
      <span className="tool-gap" />
      <ToolButton icon={Table2} title={tr('Tabelle')} active={s.table} disabled={s.table} onClick={() => run().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()} />
      <ToolButton icon={ImagePlus} title={tr('Bild')} onClick={onImage} />
      <ToolButton icon={PenTool} title={drawing ? tr('Zeichnung bearbeiten') : tr('Zeichnung')} active={Boolean(drawing)} onClick={() => onDraw(drawing)} />
      <ToolButton icon={Workflow} title={tr('Diagramm')} disabled={s.table} onClick={() => run().insertContent({ type: 'codeBlock', attrs: { language: DIAGRAM_LANGUAGE }, content: [{ type: 'text', text: DIAGRAM_TEMPLATES[0]!.code }] }).run()} />
      <ToolButton icon={Paperclip} title={tr('Datei anhängen')} onClick={onFile} />
      <span className="tool-gap" />
      <ToolButton icon={Undo2} title={tr('Rückgängig')} disabled={!s.undo} onClick={() => run().undo().run()} />
      <ToolButton icon={Redo2} title={tr('Wiederholen')} disabled={!s.redo} onClick={() => run().redo().run()} />
      {s.table && (
        <div className="table-tools">
          {(
            [
              [tr('Zeile darunter'), () => run().addRowAfter().run()],
              [tr('Spalte rechts'), () => run().addColumnAfter().run()],
              [tr('Zeile löschen'), () => run().deleteRow().run()],
              [tr('Spalte löschen'), () => run().deleteColumn().run()],
              [tr('Tabelle löschen'), () => run().deleteTable().run()],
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
  [tr('# Titel\n## Untertitel'), tr('Titel')],
  ['**fett** *kursiv* ~~weg~~', tr('Hervorheben')],
  [tr('- Punkt\n  - darunter\n1. Schritt'), tr('Listen')],
  ['- [ ] offen\n- [x] erledigt', tr('Checkliste')],
  [tr('| Kanal | Gerät |\n| --- | --- |\n| 1 | Pastor |'), tr('Tabelle')],
  [tr('[Text](https://…)\n![Bild](Adresse)'), tr('Link und Bild')],
  [tr('> Hinweis'), tr('Zitat')],
  [tr('```\nCode\n```'), tr('Codeblock')],
  [tr('```mermaid\nflowchart LR\n  A[Router] --- B[Switch]\n```'), tr('Diagramm (Mermaid)')],
];

function MarkdownEditor({ value, onChange, upload, pages, files }: InnerProps) {
  const area = useRef<HTMLTextAreaElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [linking, setLinking] = useState(false);
  const preview = useDeferredValue(value);
  const [drawing, setDrawing] = useState<{ source: string | null } | null>(null);
  /** Steht der Cursor auf der Zeile einer Zeichnung, wird sie bearbeitet, sonst entsteht eine neue */
  const draw = () => {
    const { value: all, selectionStart } = area.current!;
    const line = all.slice(all.lastIndexOf('\n', selectionStart - 1) + 1).split('\n')[0]!;
    const current = files.find((f) => isDrawing(f) && line.includes(fileUrl(f)));
    setDrawing({ source: current ? fileUrl(current) : null });
  };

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
  const addFiles = async (list: File[]) => {
    for (const f of list) {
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
          const list = Array.from(e.target.files ?? []);
          e.target.value = '';
          void addFiles(list);
        }}
      />
      <div className="editor-toolbar standalone" role="toolbar" aria-label={tr('Einfügen')}>
        <ToolButton icon={Table2} title={tr('Tabelle')} onClick={() => insertBlock(tr('| Spalte 1 | Spalte 2 |\n| --- | --- |\n|  |  |'))} />
        <ToolButton icon={ListChecks} title={tr('Checkliste')} onClick={() => insertBlock('- [ ] ')} />
        <ToolButton icon={Link2} title={tr('Link')} onClick={() => setLinking(true)} />
        <ToolButton icon={PenTool} title={tr('Zeichnung')} onClick={draw} />
        <ToolButton icon={Workflow} title={tr('Diagramm')} onClick={() => insertBlock(`\`\`\`${DIAGRAM_LANGUAGE}\n${DIAGRAM_TEMPLATES[0]!.code}\n\`\`\``)} />
        <ToolButton icon={Paperclip} title={tr('Bild oder Datei')} onClick={() => file.current?.click()} />
      </div>
      <div className="markdown-split">
        <textarea
          ref={area}
          aria-label={tr('Inhalt als Markdown')}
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
        <div className="markdown-preview" aria-label={tr('Vorschau')}>
          {preview.trim() ? <WikiContent content={preview} /> : <p className="muted">{tr('Hier erscheint die Vorschau.')}</p>}
        </div>
      </div>
      <Disclosure title={tr('Markdown-Hilfe')} summary={tr('Titel, Listen, Tabellen …')}>
        <div className="cheats">
          {CHEATS.map(([code, name]) => (
            <div key={code}>
              <small className="muted">{name}</small>
              <pre>{code}</pre>
            </div>
          ))}
        </div>
      </Disclosure>
      {drawing && (
        <DrawingDialog
          source={drawing.source}
          upload={upload}
          onClose={() => setDrawing(null)}
          onSaved={(f) => (drawing.source ? onChange(value.replaceAll(drawing.source, fileUrl(f))) : insertBlock(fileMarkdown(f)))}
        />
      )}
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
      title={tr('Link')}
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
              {tr('Link entfernen')}
            </Button>
          )}
          <Button variant="primary" disabled={!isPath || !isSafeLink(url)} onClick={() => pick(url, value.trim())}>
            {tr('Adresse verlinken')}
          </Button>
        </>
      }
    >
      <Field label={tr('Adresse oder Wiki-Seite')}>
        <input type="text" value={value} autoFocus placeholder={tr('https://… oder Titel der Seite')} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && isPath && isSafeLink(url) && pick(url, value.trim())} />
      </Field>
      {isPath && !isSafeLink(url) && <Alert>{tr('Diese Art von Adresse ist nicht erlaubt.')}</Alert>}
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

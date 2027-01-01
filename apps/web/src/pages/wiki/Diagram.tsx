import { tr } from '../../lib/i18n';
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react';
import { useEffect, useState } from 'react';
import { Modal } from '../../components/ui';
import { DIAGRAM_LANGUAGE, DIAGRAM_TEMPLATES } from './diagramTemplates';

/** Mermaid ist gross: erst laden, wenn eine Seite ein Diagramm enthält */
async function renderDiagram(code: string): Promise<string> {
  const { default: mermaid } = await import('mermaid');
  const dark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  mermaid.initialize({
    startOnLoad: false,
    theme: dark ? 'dark' : 'neutral',
    // Kein fremdes HTML und keine Skripte aus dem Diagramm; lässt sich im Diagramm selbst nicht umstellen
    securityLevel: 'strict',
    secure: ['secure', 'securityLevel', 'startOnLoad', 'maxTextSize', 'suppressErrorRendering', 'maxEdges', 'themeCSS', 'dompurifyConfig'],
    suppressErrorRendering: true,
    fontFamily: "'Plus Jakarta Sans Variable', system-ui, sans-serif",
  });
  // Beschriftungen werden ausgemessen: die Schrift muss geladen sein
  await document.fonts.ready;
  const { svg } = await mermaid.render(`diagram-${crypto.randomUUID()}`, code);
  return svg;
}

/** Diagramm aus Mermaid-Code; Klick vergrössert es */
export function Diagram({ code, zoomable }: { code: string; zoomable: boolean }) {
  const [svg, setSvg] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(false);

  useEffect(() => {
    let current = true;
    if (!code.trim()) {
      setSvg('');
      setError(null);
      return;
    }
    const timer = setTimeout(
      () =>
        renderDiagram(code).then(
          (result) => {
            if (!current) return;
            setSvg(result);
            setError(null);
          },
          (e: Error) => current && setError(e.message.split('\n').slice(0, 4).join('\n')),
        ),
      svg ? 350 : 0,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [code]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="diagram" contentEditable={false}>
      {svg && zoomable ? (
        <button type="button" className="diagram-image" title={tr('Vergrössern')} aria-label={tr('Diagramm vergrössern')} onClick={() => setZoom(true)} dangerouslySetInnerHTML={{ __html: svg }} />
      ) : (
        svg && <div className={`diagram-image ${error ? 'stale' : ''}`} dangerouslySetInnerHTML={{ __html: svg }} />
      )}
      {error && (
        <div className="diagram-error">
          <b>{tr('Das Diagramm hat einen Fehler')}</b>
          <pre>{error}</pre>
        </div>
      )}
      {!svg && !error && code.trim() && <small className="muted">{tr('Diagramm wird gezeichnet …')}</small>}
      {zoom && (
        <Modal title={tr('Diagramm')} onClose={() => setZoom(false)} full>
          {/* Eigene IDs, damit sich Pfeilspitzen und Stile der beiden Kopien nicht vermischen */}
          <div className="diagram-zoom" dangerouslySetInnerHTML={{ __html: svg.replace(/diagram-([0-9a-f-]{36})/g, 'zoom-$1') }} />
        </Modal>
      )}
    </div>
  );
}

/** Codeblock im Editor und in der Ansicht; mit der Sprache "mermaid" als Diagramm */
function CodeBlockView({ node, editor, getPos }: NodeViewProps) {
  const isDiagram = node.attrs.language === DIAGRAM_LANGUAGE;
  const useTemplate = (code: string) => {
    const pos = getPos();
    if (pos === undefined) return;
    editor
      .chain()
      .focus()
      .insertContentAt({ from: pos + 1, to: pos + 1 + node.content.size }, { type: 'text', text: code })
      .run();
  };
  return (
    <NodeViewWrapper className={isDiagram ? `diagram-block ${editor.isEditable ? 'editing' : ''}` : undefined}>
      {isDiagram && editor.isEditable && (
        <div className="diagram-bar" contentEditable={false}>
          <b>{tr('Diagramm')}</b>
          <select aria-label={tr('Vorlage einsetzen')} value="" onChange={(e) => useTemplate(DIAGRAM_TEMPLATES[Number(e.target.value)]!.code)}>
            <option value="">{tr('Vorlage einsetzen …')}</option>
            {DIAGRAM_TEMPLATES.map((t, i) => (
              <option key={t.name} value={i}>
                {t.name}
              </option>
            ))}
          </select>
          <a href="https://mermaid.js.org/syntax/flowchart.html" target="_blank" rel="noreferrer">
            {tr('Anleitung (englisch)')}
          </a>
        </div>
      )}
      <pre>
        <NodeViewContent<'code'> as="code" />
      </pre>
      {isDiagram && <Diagram code={node.textContent} zoomable={!editor.isEditable} />}
    </NodeViewWrapper>
  );
}

export const codeBlockView = () => ReactNodeViewRenderer(CodeBlockView);

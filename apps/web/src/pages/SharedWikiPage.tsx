import { tr } from '../lib/i18n';
import { Download, FileText } from 'lucide-react';
import { useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { Brand } from '../components/Brand';
import { LanguageSwitch } from '../components/LanguageSwitch';
import { Alert, Spinner } from '../components/ui';
import { useApi } from '../lib/api';
import { fmtBytes, fmtDate } from '../lib/format';
import { WikiContent } from './wiki/WikiContent';

interface SharedPage {
  title: string;
  content: string;
  editedAt: string;
  tenantName: string;
  attachments: { id: string; fileName: string; size: number }[];
}

/**
 * Für die öffentliche Ansicht umschreiben: Dateien über den Link der Seite laden,
 * Links auf andere Wiki-Seiten (nur nach Anmeldung lesbar) werden zu Text.
 */
export function publicContent(markdown: string, token: string) {
  return markdown
    .replace(/\/api\/wiki\/files\/([A-Za-z0-9_-]+)/g, `/api/public/wiki/${token}/files/$1`)
    .replace(/(!?)\[([^\]]*)\]\(\s*<?(?:https?:\/\/[^/\s)]+)?\/wiki\/[^)]*\)/g, (whole, bang: string, text: string) => (bang ? whole : text));
}

/** Öffentlich geteilte Anleitung, ohne Anmeldung lesbar */
export function SharedWikiPage() {
  const { token = '' } = useParams();
  const { data, error } = useApi<SharedPage>(`/api/public/wiki/${encodeURIComponent(token)}`);
  useEffect(() => {
    if (data) document.title = `${data.title} – ${data.tenantName}`;
  }, [data]);
  const fileUrl = (id: string) => `/api/public/wiki/${encodeURIComponent(token)}/files/${id}`;

  return (
    <div className="shared-page">
      <main className="shared-main">
        {error ? (
          <div className="shared-missing">
            <h1>{tr('Anleitung nicht gefunden')}</h1>
            <Alert kind="info">{tr('Der Link ist ungültig oder wurde gesperrt. Bitte bei der Person nachfragen, die ihn geteilt hat.')}</Alert>
          </div>
        ) : !data ? (
          <Spinner />
        ) : (
          <article className="card wiki-page">
            <div className="breadcrumb">{data.tenantName}</div>
            <h1 className="shared-title">{data.title}</h1>
            {data.content.trim() ? <WikiContent content={publicContent(data.content, token)} /> : <p className="muted">{tr('Diese Anleitung ist noch leer.')}</p>}
            {data.attachments.length > 0 && (
              <div className="section">
                <h3>{tr('Anhänge')}</h3>
                <div className="stack" style={{ gap: 6 }}>
                  {data.attachments.map((f) => (
                    <div key={f.id} className="row between file-row">
                      <a href={fileUrl(f.id)} target="_blank" rel="noreferrer" className="row file-name">
                        <FileText size={16} />
                        <span>{f.fileName}</span>
                      </a>
                      <div className="row" style={{ gap: 6 }}>
                        <small className="muted">{fmtBytes(f.size)}</small>
                        <a className="btn small ghost icon-only" href={`${fileUrl(f.id)}?download=1`} title={tr('Herunterladen')} aria-label={tr('{fileName} herunterladen', { fileName: f.fileName })}>
                          <Download size={15} />
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <small className="muted">{tr('Zuletzt geändert am {editedAt}', { editedAt: fmtDate(data.editedAt, false) })}</small>
          </article>
        )}
      </main>
      <footer className="shared-foot">
        <Brand href="/ueber" subtitle={tr('Werkzeuge für die Gemeinde')} />
        <LanguageSwitch />
      </footer>
    </div>
  );
}

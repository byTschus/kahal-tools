import { Download, FileText, Paperclip, Trash2, Unlink, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { Alert, Button, ConfirmButton, Modal, Spinner } from '../../components/ui';
import { api, useAction, useApi } from '../../lib/api';
import { useCan } from '../../lib/auth';
import { fmtBytes } from '../../lib/format';
import { dateOnly, type ArticleDetail, type ArticleFile } from './shared';

export function FilesSection({ article, onChanged }: { article: ArticleDetail; onChanged: () => void }) {
  const can = useCan();
  const input = useRef<HTMLInputElement>(null);
  const upload = useAction();
  const [picking, setPicking] = useState(false);

  const onFiles = async (files: FileList | null) => {
    for (const file of Array.from(files ?? [])) {
      const ok = await upload.run(() => api.upload(`/api/material/articles/${article.id}/files?name=${encodeURIComponent(file.name)}`, file));
      if (ok === undefined) break;
    }
    if (input.current) input.current.value = '';
    onChanged();
  };

  const unlink = async (f: ArticleFile) => {
    await api.del(`/api/material/articles/${article.id}/files/${f.id}`);
    onChanged();
  };

  return (
    <div className="section">
      <div className="row between">
        <h3>Quittungen</h3>
        {can('material', 'edit') && (
          <div className="row" style={{ gap: 6 }}>
            <input ref={input} type="file" accept="application/pdf,image/jpeg,image/png,image/webp,image/heic" multiple hidden onChange={(e) => void onFiles(e.target.files)} />
            <Button size="small" icon={Paperclip} onClick={() => setPicking(true)}>
              Vorhandene verknüpfen
            </Button>
            <Button size="small" icon={Upload} busy={upload.busy} onClick={() => input.current?.click()}>
              Hochladen
            </Button>
          </div>
        )}
      </div>
      <Alert>{upload.error}</Alert>
      {article.files.length === 0 ? (
        <p className="muted">Noch keine Quittung (PDF oder Foto, max. 10 MB). Eine Quittung für mehrere Artikel nur einmal hochladen und sonst verknüpfen.</p>
      ) : (
        <div className="stack" style={{ gap: 6 }}>
          {article.files.map((f) => {
            const own = f.articles.some((a) => a.id === article.id);
            const others = f.articles.filter((a) => a.id !== article.id);
            return (
              <div key={f.id} className="row between file-row">
                <div>
                  <a href={`/api/material/files/${f.id}`} target="_blank" rel="noreferrer" className="row" style={{ gap: 8 }}>
                    <FileText size={16} />
                    {f.fileName}
                  </a>
                  {others.length > 0 && (
                    <small className="muted">
                      {own ? 'Auch bei' : 'Von'}: {others.map((a) => a.name).join(', ')}
                    </small>
                  )}
                </div>
                <div className="row" style={{ gap: 6 }}>
                  <small className="muted">
                    {fmtBytes(f.size)} · {dateOnly(f.createdAt)}
                  </small>
                  <a className="btn small ghost icon-only" href={`/api/material/files/${f.id}?download=1`} title="Herunterladen">
                    <Download size={15} />
                  </a>
                  {can('material', 'edit') && own && (
                    <ConfirmButton
                      title={others.length ? 'Von diesem Artikel entfernen' : 'Löschen'}
                      question={
                        others.length
                          ? `„${f.fileName}“ von diesem Artikel entfernen? Bei ${others.map((a) => a.name).join(', ')} bleibt die Quittung erhalten.`
                          : `„${f.fileName}“ löschen?`
                      }
                      onConfirm={() => unlink(f)}
                    >
                      {others.length ? <Unlink size={15} /> : <Trash2 size={15} />}
                    </ConfirmButton>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {picking && (
        <FilePicker
          article={article}
          onClose={() => setPicking(false)}
          onLinked={() => {
            setPicking(false);
            onChanged();
          }}
        />
      )}
    </div>
  );
}

/** Bereits hochgeladene Quittung mit diesem Artikel verknüpfen */
function FilePicker({ article, onClose, onLinked }: { article: ArticleDetail; onClose: () => void; onLinked: () => void }) {
  const { data, error } = useApi<ArticleFile[]>('/api/material/files');
  const [query, setQuery] = useState('');
  const link = useAction();
  const q = query.trim().toLowerCase();
  const list = (data ?? []).filter((f) => !f.articles.some((a) => a.id === article.id) && (!q || [f.fileName, ...f.articles.map((a) => a.name)].some((v) => v.toLowerCase().includes(q))));
  return (
    <Modal title="Vorhandene Quittung verknüpfen" onClose={onClose}>
      <div className="stack">
        <input type="search" placeholder="Suchen (Dateiname oder Artikel)" value={query} onChange={(e) => setQuery(e.target.value)} autoFocus />
        <Alert>{error?.message ?? link.error}</Alert>
        {!data ? (
          <Spinner />
        ) : list.length === 0 ? (
          <p className="muted">Keine weiteren Quittungen vorhanden.</p>
        ) : (
          <div className="stack" style={{ gap: 6, maxHeight: 380, overflow: 'auto' }}>
            {list.map((f) => (
              <button
                key={f.id}
                className="file-row picker-row"
                disabled={link.busy}
                onClick={() =>
                  void link.run(async () => {
                    await api.post(`/api/material/articles/${article.id}/files/${f.id}`);
                    onLinked();
                  })
                }
              >
                <span className="row" style={{ gap: 8 }}>
                  <FileText size={16} />
                  <b>{f.fileName}</b>
                </span>
                <small className="muted">
                  {dateOnly(f.createdAt)} · {f.articles.map((a) => a.name).join(', ') || 'keinem Artikel zugeordnet'}
                </small>
              </button>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}


import { tr } from '../../lib/i18n';
import { Download, FileText, Paperclip, Trash2, Unlink, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { Alert, Button, ConfirmButton, Modal, Spinner } from '../../components/ui';
import { api, useAction, useApi } from '../../lib/api';
import { useCan } from '../../lib/auth';
import { fmtBytes } from '../../lib/format';
import { dateOnly, fmtMoney, type ArticleDetail, type ArticleFile, type Purchase } from './shared';

const fileUrl = (articleId: string, query: Record<string, string | null | undefined>, fileId?: string) => {
  const params = new URLSearchParams(Object.entries(query).filter((e): e is [string, string] => Boolean(e[1])));
  return `/api/material/articles/${articleId}/files${fileId ? `/${fileId}` : ''}${params.size ? `?${params}` : ''}`;
};

/** Quittung hochladen, auf Wunsch gleich zu einem Kauf */
export const uploadReceipt = (articleId: string, file: File, purchaseId?: string | null) => api.upload(fileUrl(articleId, { name: file.name, purchase: purchaseId }), file);
/** Vorhandene Quittung mit dem Artikel (und einem Kauf) verknüpfen */
export const linkReceipt = (articleId: string, fileId: string, purchaseId?: string | null) => api.post(fileUrl(articleId, { purchase: purchaseId }, fileId));

const amountLabel = (p: Purchase) => (p.price == null ? tr('{quantity} Stück', { quantity: p.quantity }) : `${p.quantity} × ${fmtMoney(p.price, p.currency)}`);
const purchaseLabel = (p: Purchase) => [p.date && dateOnly(p.date), amountLabel(p)].filter(Boolean).join(' · ');

/** Knöpfe, um eine Quittung hochzuladen oder eine vorhandene zu verknüpfen */
export function ReceiptButtons({
  label = '',
  busy,
  exclude,
  articleId,
  onFiles,
  onPick,
}: {
  /** Wozu die Quittung gehört (für Screenreader) */
  label?: string;
  busy?: boolean;
  /** Schon verknüpfte Quittungen */
  exclude: string[];
  /** Quittungen dieses Artikels stehen in der Auswahl zuoberst */
  articleId: string | null;
  onFiles: (files: File[]) => void;
  onPick: (file: ArticleFile) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [picking, setPicking] = useState(false);
  return (
    <div className="row" style={{ gap: 6 }}>
      <input
        ref={input}
        type="file"
        accept="application/pdf,image/jpeg,image/png,image/webp,image/heic"
        multiple
        hidden
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          if (files.length) onFiles(files);
        }}
      />
      <Button size="small" icon={Upload} busy={busy} aria-label={tr('Quittung hochladen {label}', { label }).trim()} onClick={() => input.current?.click()}>
        {tr('Quittung hochladen')}
      </Button>
      <Button size="small" icon={Paperclip} disabled={busy} aria-label={tr('Vorhandene Quittung verknüpfen {label}', { label }).trim()} onClick={() => setPicking(true)}>
        {tr('Vorhandene verknüpfen')}
      </Button>
      {picking && (
        <FilePicker
          exclude={exclude}
          articleId={articleId}
          onClose={() => setPicking(false)}
          onPick={(f) => {
            setPicking(false);
            onPick(f);
          }}
        />
      )}
    </div>
  );
}

/** Käufe eines Artikels mit ihren Quittungen */
export function PurchaseReceipts({ article, onChanged }: { article: ArticleDetail; onChanged: () => void }) {
  const own = article.purchases.map((p) => p.id);
  const unassigned = article.files.filter((f) => !f.purchaseIds.some((id) => own.includes(id)));
  return (
    <>
      {article.purchases.map((p) => (
        <div key={p.id} className="purchase-card">
          <div className="purchase-facts">
            <b>{p.date ? dateOnly(p.date) : tr('Ohne Datum')}</b>
            <span>{amountLabel(p)}</span>
          </div>
          <Receipts article={article} purchase={p} files={article.files.filter((f) => f.purchaseIds.includes(p.id))} onChanged={onChanged} />
        </div>
      ))}
      {(unassigned.length > 0 || !own.length) && (
        <div className="purchase-card">
          <b>{own.length ? tr('Quittungen ohne Kauf') : tr('Quittungen')}</b>
          <Receipts article={article} purchase={null} files={unassigned} onChanged={onChanged} />
        </div>
      )}
    </>
  );
}

function Receipts({ article, purchase, files, onChanged }: { article: ArticleDetail; purchase: Purchase | null; files: ArticleFile[]; onChanged: () => void }) {
  const can = useCan();
  const action = useAction();
  const editable = can('material', 'edit');
  const run = async (fn: () => Promise<unknown>) => {
    await action.run(fn);
    // Auch nach einem Fehler: ein Teil kann schon gespeichert sein
    onChanged();
  };

  return (
    <>
      {files.map((f) => {
        const others = f.articles.filter((a) => a.id !== article.id);
        /** Gehört auch zu einem anderen Kauf dieses Artikels */
        const otherPurchase = article.purchases.some((p) => p.id !== purchase?.id && f.purchaseIds.includes(p.id));
        const kept = others.length > 0 || otherPurchase;
        return (
          <div key={f.id} className="row between file-row">
            <div style={{ minWidth: 0 }}>
              <a href={`/api/material/files/${f.id}`} target="_blank" rel="noreferrer" className="row file-name">
                <FileText size={16} />
                <span>{f.fileName}</span>
              </a>
              {others.length > 0 && <small className="muted">{tr('Auch bei: {value}', { value: others.map((a) => a.name).join(', ') })}</small>}
            </div>
            <div className="row" style={{ gap: 6 }}>
              {!purchase && editable && article.purchases.length > 0 && (
                <select className="assign-select" aria-label={tr('{fileName} einem Kauf zuordnen', { fileName: f.fileName })} value="" disabled={action.busy} onChange={(e) => void run(() => linkReceipt(article.id, f.id, e.target.value))}>
                  <option value="">{tr('Kauf zuordnen …')}</option>
                  {article.purchases.map((p) => (
                    <option key={p.id} value={p.id}>
                      {purchaseLabel(p)}
                    </option>
                  ))}
                </select>
              )}
              <small className="muted">{fmtBytes(f.size)}</small>
              <a className="btn small ghost icon-only" href={`/api/material/files/${f.id}?download=1`} title={tr('Herunterladen')} aria-label={tr('{fileName} herunterladen', { fileName: f.fileName })}>
                <Download size={15} />
              </a>
              {editable && (
                <ConfirmButton
                  title={kept ? tr('Hier entfernen') : tr('Löschen')}
                  aria-label={`${f.fileName} ${kept ? tr('hier entfernen') : tr('löschen')}`}
                  question={kept ? tr('„{fileName}“ hier entfernen? An den anderen Stellen bleibt die Quittung erhalten.', { fileName: f.fileName }) : tr('„{fileName}“ löschen?', { fileName: f.fileName })}
                  onConfirm={() => run(() => api.del(fileUrl(article.id, { purchase: purchase?.id }, f.id)))}
                >
                  {kept ? <Unlink size={15} /> : <Trash2 size={15} />}
                </ConfirmButton>
              )}
            </div>
          </div>
        );
      })}
      <Alert>{action.error}</Alert>
      {/* Gibt es Käufe, kommen neue Quittungen direkt dorthin */}
      {editable && (purchase || !article.purchases.length) && (
        <ReceiptButtons
          label={purchase ? tr('zum Kauf {purchase}', { purchase: purchaseLabel(purchase) }) : ''}
          busy={action.busy}
          exclude={files.map((f) => f.id)}
          articleId={article.id}
          onFiles={(list) =>
            void run(async () => {
              for (const file of list) await uploadReceipt(article.id, file, purchase?.id);
            })
          }
          onPick={(f) => void run(() => linkReceipt(article.id, f.id, purchase?.id))}
        />
      )}
      {!editable && !files.length && <small className="muted">{tr('Keine Quittung')}</small>}
    </>
  );
}

/** Bereits hochgeladene Quittung auswählen */
function FilePicker({ exclude, articleId, onClose, onPick }: { exclude: string[]; articleId: string | null; onClose: () => void; onPick: (f: ArticleFile) => void }) {
  const { data, error } = useApi<ArticleFile[]>('/api/material/files');
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const isOwn = (f: ArticleFile) => f.articles.some((a) => a.id === articleId);
  const list = (data ?? [])
    .filter((f) => !exclude.includes(f.id) && (!q || [f.fileName, ...f.articles.map((a) => a.name)].some((v) => v.toLowerCase().includes(q))))
    .sort((a, b) => Number(isOwn(b)) - Number(isOwn(a)));
  return (
    <Modal title={tr('Vorhandene Quittung verknüpfen')} onClose={onClose}>
      <input type="search" placeholder={tr('Suchen (Dateiname oder Artikel)')} value={query} onChange={(e) => setQuery(e.target.value)} autoFocus />
      <Alert>{error?.message}</Alert>
      {!data ? (
        !error && <Spinner />
      ) : list.length === 0 ? (
        <p className="muted">{q ? tr('Nichts gefunden.') : tr('Keine weiteren Quittungen vorhanden.')}</p>
      ) : (
        <div className="stack" style={{ gap: 6, maxHeight: 380, overflow: 'auto' }}>
          {list.map((f) => (
            <button key={f.id} type="button" className="file-row picker-row" onClick={() => onPick(f)}>
              <span className="row file-name">
                <FileText size={16} />
                <b>{f.fileName}</b>
              </span>
              <small className="muted">
                {dateOnly(f.createdAt)} · {f.articles.map((a) => a.name).join(', ') || tr('keinem Artikel zugeordnet')}
              </small>
            </button>
          ))}
        </div>
      )}
    </Modal>
  );
}

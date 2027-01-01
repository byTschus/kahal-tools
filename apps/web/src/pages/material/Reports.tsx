import { tr } from '../../lib/i18n';
import { AlertTriangle, FileText, Link2, Package } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CopyField } from '../../components/CopyField';
import { Alert, Badge, Button, Card, ConfirmButton, Empty, Modal, Spinner, Tabs } from '../../components/ui';
import { api, useAction, useApi } from '../../lib/api';
import { useCan } from '../../lib/auth';
import { fmtDate } from '../../lib/format';
import { Disclosure, imageSrc, REPORT_STATUS, type Article, type ArticleDetail, type ArticleGroup, type DefectReport } from './shared';

export function ReportsSection({ article, onChanged }: { article: ArticleDetail; onChanged: () => void }) {
  const [text, setText] = useState('');
  const [adding, setAdding] = useState(false);
  const add = useAction();

  const submit = async () => {
    const ok = await add.run(() => api.post(`/api/material/articles/${article.id}/reports`, { description: text }));
    if (ok) {
      setText('');
      setAdding(false);
      onChanged();
    }
  };

  return (
    <div className="section">
      <div className="row between">
        <h3>{tr('Defektmeldungen')}</h3>
        {!adding && (
          <Button size="small" icon={AlertTriangle} onClick={() => setAdding(true)}>
            {tr('Defekt erfassen')}
          </Button>
        )}
      </div>
      {adding && (
        <div className="stack">
          <textarea className="prose" rows={3} placeholder={tr('Was ist defekt?')} value={text} onChange={(e) => setText(e.target.value)} autoFocus />
          <Alert>{add.error}</Alert>
          <div className="row">
            <Button variant="primary" size="small" busy={add.busy} onClick={submit}>
              {tr('Melden')}
            </Button>
            <Button size="small" onClick={() => setAdding(false)}>
              {tr('Abbrechen')}
            </Button>
          </div>
        </div>
      )}
      {article.reports.length === 0 ? (
        <p className="muted">{tr('Keine Meldungen.')}</p>
      ) : (
        <div className="stack" style={{ gap: 8 }}>
          {article.reports.map((r) => (
            <div key={r.id} className="report-row">
              <div className="row between">
                <small className="muted">
                  {fmtDate(r.createdAt)} · {r.reporterName}
                </small>
                <Badge color={REPORT_STATUS[r.status].color}>{REPORT_STATUS[r.status].label}</Badge>
              </div>
              <div style={{ whiteSpace: 'pre-wrap' }}>{r.description}</div>
              <ReportContact report={r} />
              <ReportPhotos report={r} />
              {r.note && <small className="muted">{tr('Notiz: {note}', { note: r.note })}</small>}
            </div>
          ))}
        </div>
      )}
      <Disclosure title={tr('Melde-Link für diesen Artikel')} summary={tr('z.B. als QR-Code auf das Gerät kleben')}>
        <p className="muted">{tr('Jede Person mit dem Link kann einen Defekt melden, ohne sich anzumelden.')}</p>
        <CopyField value={article.reportUrl} />
      </Disclosure>
    </div>
  );
}

export function ReportList({
  reports,
  articles,
  groups,
  highlight,
  onChanged,
  onOpenArticle,
}: {
  reports?: DefectReport[];
  articles: Article[];
  groups: ArticleGroup[];
  highlight: string | null;
  onChanged: () => void;
  onOpenArticle: (id: string) => void;
}) {
  const [filter, setFilter] = useState<'open' | 'all'>('open');
  if (!reports) return <Spinner />;
  const list = reports.filter((r) => filter === 'all' || r.status !== 'resolved');
  return (
    <Card>
      <div className="row between" style={{ marginBottom: 12 }}>
        <Tabs
          tabs={[
            { key: 'open', label: tr('Offen') },
            { key: 'all', label: tr('Alle') },
          ]}
          value={filter}
          onChange={setFilter}
        />
        <ReportLinkHint />
      </div>
      {list.length === 0 ? (
        <Empty icon={AlertTriangle} title={filter === 'open' ? tr('Keine offenen Meldungen') : tr('Noch keine Meldungen')} />
      ) : (
        <div className="card-list">
          {list.map((r) => (
            <ReportCard key={r.id} report={r} articles={articles} groups={groups} highlight={r.id === highlight} onChanged={onChanged} onOpenArticle={onOpenArticle} />
          ))}
        </div>
      )}
    </Card>
  );
}

function ReportCard({
  report,
  articles,
  groups,
  highlight,
  onChanged,
  onOpenArticle,
}: {
  report: DefectReport;
  articles: Article[];
  groups: ArticleGroup[];
  highlight: boolean;
  onChanged: () => void;
  onOpenArticle: (id: string) => void;
}) {
  const can = useCan();
  const [note, setNote] = useState(report.note ?? '');
  const [assigning, setAssigning] = useState(false);
  const update = useAction();
  const ref = useRef<HTMLDivElement>(null);
  const assignable = useMemo(
    () =>
      articles
        .filter((a) => a.status !== 'retired' || a.id === report.articleId)
        .sort((a, b) => (a.category ?? '').localeCompare(b.category ?? '') || (a.subcategory ?? '').localeCompare(b.subcategory ?? '') || a.name.localeCompare(b.name)),
    [articles, report.articleId],
  );
  useEffect(() => {
    if (highlight) ref.current?.scrollIntoView({ block: 'center' });
  }, [highlight]);

  const patch = async (body: Record<string, unknown>) => {
    const ok = await update.run(() => api.patch(`/api/material/reports/${report.id}`, body));
    if (ok) onChanged();
  };

  return (
    <div ref={ref} className={`report-row ${highlight ? 'highlight' : ''}`}>
      <div className="row between" style={{ alignItems: 'flex-start' }}>
        <div className="row" style={{ alignItems: 'flex-start' }}>
          {report.article?.imageUrl ? (
            <img className="thumb square" src={imageSrc(report.article.imageUrl)} alt="" />
          ) : (
            <div className="thumb square placeholder">
              <Package size={18} />
            </div>
          )}
          <div>
            {report.article ? (
              <button className="link-button cell-title" onClick={() => onOpenArticle(report.article!.id)}>
                {report.article.name}
              </button>
            ) : (
              <div className="row" style={{ gap: 8 }}>
                <span className="cell-title">{report.itemText || tr('Unbekanntes Gerät')}</span>
                <Badge color="yellow">{tr('Ohne Artikel')}</Badge>
              </div>
            )}
            <div className="cell-sub">
              {fmtDate(report.createdAt)}
              {report.article?.group && ` ${tr('· Baugruppe {name}', { name: report.article.group.name })}`}
              {report.article && report.itemText && ` ${tr('· gemeldet als „{itemText}“', { itemText: report.itemText })}`}
            </div>
          </div>
        </div>
        <Badge color={REPORT_STATUS[report.status].color}>{REPORT_STATUS[report.status].label}</Badge>
      </div>
      <div style={{ whiteSpace: 'pre-wrap', margin: '8px 0 4px' }}>{report.description}</div>
      <ReportContact report={report} />
      <ReportPhotos report={report} />
      {can('material', 'edit') ? (
        <div className="stack" style={{ gap: 8, marginTop: 8 }}>
          {(!report.article || assigning) && (
            <select
              value={report.articleId ?? ''}
              onChange={(e) => {
                setAssigning(false);
                if (e.target.value) void patch({ articleId: e.target.value });
              }}
            >
              <option value="">{report.article ? tr('– anderen Artikel wählen –') : tr('Artikel zuordnen …')}</option>
              {assignable.map((a) => (
                <option key={a.id} value={a.id}>
                  {[a.category, a.subcategory].filter(Boolean).join(' › ') ? `${[a.category, a.subcategory].filter(Boolean).join(' › ')}: ` : ''}
                  {a.name}
                  {a.groupId ? ` (${groups.find((g) => g.id === a.groupId)?.name ?? tr('Baugruppe')})` : ''}
                </option>
              ))}
            </select>
          )}
          <input type="text" placeholder={tr('Interne Notiz (z.B. „zur Reparatur gebracht“)')} value={note} onChange={(e) => setNote(e.target.value)} onBlur={() => note !== (report.note ?? '') && void patch({ note })} />
          <Alert>{update.error}</Alert>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            {report.status === 'open' && (
              <Button size="small" busy={update.busy} onClick={() => void patch({ status: 'in_progress', note })}>
                {tr('In Bearbeitung')}
              </Button>
            )}
            {report.status !== 'resolved' ? (
              <>
                {report.article && (
                  <Button size="small" variant="primary" busy={update.busy} onClick={() => void patch({ status: 'resolved', note, articleOk: true })}>
                    {tr('Erledigt, Artikel wieder in Ordnung')}
                  </Button>
                )}
                <Button size="small" variant={report.article ? undefined : 'primary'} busy={update.busy} onClick={() => void patch({ status: 'resolved', note })}>
                  {tr('Erledigt')}
                </Button>
              </>
            ) : (
              <Button size="small" busy={update.busy} onClick={() => void patch({ status: 'open' })}>
                {tr('Wieder öffnen')}
              </Button>
            )}
            {report.article && !assigning && (
              <Button size="small" variant="ghost" onClick={() => setAssigning(true)}>
                {tr('Anderer Artikel')}
              </Button>
            )}
            {can('material', 'delete') && (
              <ConfirmButton question={tr('Meldung löschen?')} onConfirm={async () => (await api.del(`/api/material/reports/${report.id}`), onChanged())}>
                {tr('Löschen')}
              </ConfirmButton>
            )}
          </div>
        </div>
      ) : (
        report.note && <small className="muted">{tr('Notiz: {note}', { note: report.note })}</small>
      )}
    </div>
  );
}

/** Wer hat gemeldet, mit Kontaktmöglichkeiten */
function ReportContact({ report }: { report: DefectReport }) {
  return (
    <small className="muted">
      {tr('Gemeldet von {reporterName}', { reporterName: report.reporterName })}
      {report.reporterEmail && (
        <>
          {' · '}
          <a href={`mailto:${report.reporterEmail}`}>{report.reporterEmail}</a>
        </>
      )}
      {report.reporterPhone && (
        <>
          {' · '}
          <a href={`tel:${report.reporterPhone.replace(/[^+0-9]/g, '')}`}>{report.reporterPhone}</a>
        </>
      )}
    </small>
  );
}

/** Fotos einer Meldung (Klick öffnet das Bild in voller Grösse) */
function ReportPhotos({ report }: { report: DefectReport }) {
  if (!report.files?.length) return null;
  return (
    <div className="report-photos">
      {report.files.map((f) => {
        const url = `/api/material/report-files/${f.id}`;
        // HEIC (iPhone) können die meisten Browser nicht anzeigen – dann als Datei-Link
        return f.mimeType === 'image/heic' ? (
          <a key={f.id} className="report-photo file" href={url} target="_blank" rel="noreferrer" title={f.fileName}>
            <FileText size={18} />
            <span>{f.fileName}</span>
          </a>
        ) : (
          <a key={f.id} className="report-photo" href={url} target="_blank" rel="noreferrer" title={f.fileName}>
            <img src={url} alt={f.fileName} loading="lazy" />
          </a>
        );
      })}
    </div>
  );
}

/** Kurzer Hinweis mit dem öffentlichen Melde-Link */
function ReportLinkHint() {
  const [open, setOpen] = useState(false);
  const { data } = useApi<{ url: string }>(open ? '/api/material/report-link' : null);
  return (
    <>
      <Button size="small" icon={Link2} onClick={() => setOpen(true)}>
        {tr('Melde-Link')}
      </Button>
      {open && (
        <Modal title={tr('Öffentlicher Melde-Link')} onClose={() => setOpen(false)}>
          <div className="stack">
            <p className="muted">
              {tr('Über diesen Link kann jede Person ohne Anmeldung einen Defekt melden: betroffenes Gerät, Beschreibung, Fotos und Kontaktangaben. Meldungen über diesen Link ordnest du danach hier einem Artikel zu. Der Link ist geheim und wird nicht von Suchmaschinen gefunden; teile ihn z.B. im Technik-Chat oder als Aushang. Jeder Artikel hat zusätzlich einen eigenen Link (im Artikel unter „Meldungen“), bei dem der Artikel schon feststeht.')}
            </p>
            {data ? <CopyField value={data.url} /> : <Spinner />}
          </div>
        </Modal>
      )}
    </>
  );
}

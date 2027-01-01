import { rich, tr } from '../lib/i18n';
import { Download, FileUp } from 'lucide-react';
import { useRef, useState } from 'react';
import { Alert, Badge, Button, Modal, Spinner } from '../components/ui';
import { api, useAction } from '../lib/api';
import { useCan } from '../lib/auth';

/** Import und Export von Material (CSV für Excel oder JSON) */

interface ImportPreview {
  columns: string[];
  ignored: string[];
  newGroups: string[];
  /** Käufe der aktualisierten Artikel werden durch die der Datei ersetzt */
  replacesPurchases: boolean;
  /** Anzahl Artikel */
  create: number;
  update: number;
  purchases: number;
  /** Zeilen, die als weiterer Kauf zu einem Artikel einer früheren Zeile gehören */
  merged: number;
  errors: number;
  rows: { line: number; name: string; action: 'create' | 'update' | 'error'; group: string | null; sameAs: number | null; errors: string[] }[];
}

const COLUMN_LABEL: Record<string, string> = {
  id: 'ID',
  name: tr('Name'),
  brand: tr('Marke'),
  model: tr('Modell'),
  category: tr('Kategorie'),
  subcategory: tr('Unterkategorie'),
  group: tr('Baugruppe'),
  inventoryNumber: tr('Inventar-Nr.'),
  quantity: tr('Anzahl'),
  status: tr('Status'),
  purchaseDate: tr('Kaufdatum'),
  purchasePrice: tr('Kaufpreis'),
  currency: tr('Währung'),
  rentalPrice: tr('Mietpreis'),
  productUrl: tr('Link'),
  imageUrl: tr('Bild'),
  description: tr('Beschreibung'),
  notes: tr('Notizen'),
};

const ACTION: Record<ImportPreview['rows'][number]['action'], { label: string; color: 'green' | 'blue' | 'red' }> = {
  create: { label: tr('Neu'), color: 'green' },
  update: { label: tr('Aktualisieren'), color: 'blue' },
  error: { label: tr('Fehler'), color: 'red' },
};

export function MaterialTransferModal({ onClose, onImported }: { onClose: () => void; onImported: () => void }) {
  const can = useCan();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const load = useAction();
  const run = useAction();
  const url = (f: File, commit: boolean) => `/api/material/import?fileName=${encodeURIComponent(f.name)}${commit ? '&commit=true' : ''}`;
  /** Immer als Rohdaten senden (sonst liest der Server JSON-Dateien vorab als Formulardaten) */
  const send = <T,>(f: File, commit: boolean) => api.upload<T>(url(f, commit), f, 'application/octet-stream');

  const choose = async (f: File | undefined) => {
    if (input.current) input.current.value = '';
    if (!f) return;
    setFile(f);
    setPreview(null);
    setDone(null);
    const res = await load.run(() => send<ImportPreview>(f, false));
    if (res) setPreview(res);
  };

  const commit = async () => {
    if (!file) return;
    const res = await run.run(() => send<{ created: number; updated: number; purchases: number; skipped: number }>(file, true));
    if (!res) return;
    setDone(
      tr('{created} Artikel neu erstellt, {updated} aktualisiert, {purchases} Käufe übernommen{text}.', { created: res.created, updated: res.updated, purchases: res.purchases, text: res.skipped ? tr(', {skipped} Zeilen mit Fehlern übersprungen', { skipped: res.skipped }) : '' }),
    );
    setPreview(null);
    setFile(null);
    onImported();
  };

  const importable = preview ? preview.create + preview.update : 0;

  return (
    <Modal
      title={tr('Import / Export')}
      onClose={onClose}
      wide
      footer={
        <div className="row" style={{ justifyContent: 'flex-end', width: '100%' }}>
          <Button onClick={onClose}>{tr('Schliessen')}</Button>
          {preview && (
            <Button variant="primary" busy={run.busy} disabled={!importable} onClick={commit}>
              {tr('{importable} Artikel importieren', { importable })}
            </Button>
          )}
        </div>
      }
    >
      <div className="stack">
        <div className="section" style={{ marginTop: 0 }}>
          <h3>{tr('Exportieren')}</h3>
          <p className="muted">
            {tr('Alle Artikel mit Baugruppe, Preisen und Daten. Die CSV-Datei lässt sich mit Excel öffnen, bearbeiten und wieder importieren. Quittungen und hochgeladene Bilder sind nicht enthalten.')}
          </p>
          <div className="row">
            <a className="btn" href="/api/material/export?format=csv" download>
              <Download size={16} /> CSV (Excel)
            </a>
            <a className="btn" href="/api/material/export?format=json" download>
              <Download size={16} /> JSON
            </a>
          </div>
        </div>

        {can('material', 'create') && (
          <div className="section">
            <h3>{tr('Importieren')}</h3>
            <p className="muted">
              {rich('CSV-, Excel- (.xlsx) oder JSON-Datei mit einer Zeile pro Kauf. Nötig ist nur die Spalte {b}; erkannt werden die Spalten wie im Export. Zeilen mit gleicher ID bzw. gleichem Namen, gleicher Marke und gleichem Modell werden zu {b2} zusammengeführt. Vorhandene Artikel (gleiche ID, Inventar-Nr. oder gleicher Name, Marke und Modell) werden aktualisiert, alle anderen neu erstellt. Unbekannte Baugruppen werden angelegt. Tipp: zuerst exportieren und die Datei als Vorlage verwenden.', { b: <b>{tr('Name')}</b>, b2: <b>{tr('einem Artikel mit mehreren Käufen')}</b> })}
            </p>
            <input ref={input} type="file" accept=".csv,.json,.xlsx,text/csv,application/json" hidden onChange={(e) => void choose(e.target.files?.[0])} />
            <div className="row">
              <Button icon={FileUp} busy={load.busy} onClick={() => input.current?.click()}>
                {file ? tr('Andere Datei wählen') : tr('Datei wählen')}
              </Button>
              {file && <span className="muted">{file.name}</span>}
            </div>
            <Alert>{load.error ?? run.error}</Alert>
            {done && <Alert kind="success">{done}</Alert>}
            {load.busy && <Spinner />}
            {preview && <ImportPreviewView preview={preview} />}
          </div>
        )}
      </div>
    </Modal>
  );
}

function ImportPreviewView({ preview }: { preview: ImportPreview }) {
  const [onlyErrors, setOnlyErrors] = useState(preview.errors > 0);
  const rows = onlyErrors ? preview.rows.filter((r) => r.action === 'error') : preview.rows;
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
        <Badge color="green">{tr('{create} Artikel neu', { create: preview.create })}</Badge>
        <Badge color="blue">{tr('{update} Artikel aktualisieren', { update: preview.update })}</Badge>
        <Badge>{tr('{purchases} Käufe', { purchases: preview.purchases })}</Badge>
        {preview.errors > 0 && <Badge color="red">{tr('{errors} Zeilen mit Fehlern (werden übersprungen)', { errors: preview.errors })}</Badge>}
      </div>
      {preview.merged > 0 && (
        <Alert kind="info">
          {tr('{merged} {text} derselbe Artikel wie eine frühere Zeile und {text2} als weiterer Kauf übernommen (siehe „Weiterer Kauf“).', { merged: preview.merged, text: preview.merged === 1 ? tr('Zeile ist') : tr('Zeilen sind'), text2: preview.merged === 1 ? tr('wird') : tr('werden') })}
        </Alert>
      )}
      {preview.update > 0 && preview.replacesPurchases && <small className="muted">{tr('Bei aktualisierten Artikeln ersetzen die Käufe aus der Datei die bisherigen.')}</small>}
      <small className="muted">{tr('Erkannte Spalten: {value}', { value: preview.columns.map((c) => COLUMN_LABEL[c] ?? c).join(', ') })}</small>
      {preview.ignored.length > 0 && <small className="muted">{tr('Nicht erkannt und ignoriert: {value}', { value: preview.ignored.join(', ') })}</small>}
      {preview.newGroups.length > 0 && <small className="muted">{tr('Neue Baugruppen: {value}', { value: preview.newGroups.join(', ') })}</small>}
      {preview.errors > 0 && (
        <label className="checkbox">
          <input type="checkbox" checked={onlyErrors} onChange={(e) => setOnlyErrors(e.target.checked)} />{' '}{tr('Nur Zeilen mit Fehlern anzeigen')}
        </label>
      )}
      <div className="table-wrap" style={{ maxHeight: 320, overflow: 'auto' }}>
        <table>
          <thead>
            <tr>
              <th style={{ width: 60 }}>{tr('Zeile')}</th>
              <th>{tr('Artikel')}</th>
              <th>{tr('Baugruppe')}</th>
              <th>{tr('Aktion')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.line}>
                <td className="muted">{r.line}</td>
                <td>
                  {r.name || <span className="muted">–</span>}
                  {r.errors.length > 0 && <div style={{ color: 'var(--danger)', fontSize: '0.85rem' }}>{r.errors.join(' · ')}</div>}
                </td>
                <td>{r.group ?? '–'}</td>
                <td>
                  {r.sameAs != null ? <Badge>{tr('Weiterer Kauf (Zeile {sameAs})', { sameAs: r.sameAs })}</Badge> : <Badge color={ACTION[r.action].color}>{ACTION[r.action].label}</Badge>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {preview.rows.length >= 1000 && <small className="muted">{tr('Vorschau zeigt die ersten 1000 Zeilen.')}</small>}
    </div>
  );
}

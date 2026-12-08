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
  create: number;
  update: number;
  errors: number;
  rows: { line: number; name: string; action: 'create' | 'update' | 'error'; group: string | null; errors: string[] }[];
}

const COLUMN_LABEL: Record<string, string> = {
  id: 'ID',
  name: 'Name',
  brand: 'Marke',
  model: 'Modell',
  category: 'Kategorie',
  subcategory: 'Unterkategorie',
  group: 'Baugruppe',
  inventoryNumber: 'Inventar-Nr.',
  quantity: 'Anzahl',
  status: 'Status',
  purchaseDate: 'Kaufdatum',
  purchasePrice: 'Kaufpreis',
  currency: 'Währung',
  warrantyUntil: 'Garantie bis',
  productUrl: 'Link',
  imageUrl: 'Bild',
  description: 'Beschreibung',
  notes: 'Notizen',
};

const ACTION: Record<ImportPreview['rows'][number]['action'], { label: string; color: 'green' | 'blue' | 'red' }> = {
  create: { label: 'Neu', color: 'green' },
  update: { label: 'Aktualisieren', color: 'blue' },
  error: { label: 'Fehler', color: 'red' },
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
    const res = await run.run(() => send<{ created: number; updated: number; skipped: number }>(file, true));
    if (!res) return;
    setDone(`${res.created} Artikel neu erstellt, ${res.updated} aktualisiert${res.skipped ? `, ${res.skipped} Zeilen mit Fehlern übersprungen` : ''}.`);
    setPreview(null);
    setFile(null);
    onImported();
  };

  const importable = preview ? preview.create + preview.update : 0;

  return (
    <Modal
      title="Import / Export"
      onClose={onClose}
      wide
      footer={
        <div className="row" style={{ justifyContent: 'flex-end', width: '100%' }}>
          <Button onClick={onClose}>Schliessen</Button>
          {preview && (
            <Button variant="primary" busy={run.busy} disabled={!importable} onClick={commit}>
              {importable} Artikel importieren
            </Button>
          )}
        </div>
      }
    >
      <div className="stack">
        <div className="section" style={{ marginTop: 0 }}>
          <h3>Exportieren</h3>
          <p className="muted">
            Alle Artikel mit Baugruppe, Preisen und Daten. Die CSV-Datei lässt sich mit Excel öffnen, bearbeiten und wieder importieren. Quittungen und hochgeladene Bilder sind nicht enthalten.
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
            <h3>Importieren</h3>
            <p className="muted">
              CSV-, Excel- (.xlsx) oder JSON-Datei mit einer Zeile pro Artikel. Nötig ist nur die Spalte <b>Name</b>; erkannt werden die Spalten wie im Export. Zeilen mit bekannter <b>ID</b> oder
              Inventar-Nr. aktualisieren den vorhandenen Artikel (nur die Spalten in der Datei), alle anderen werden neu erstellt. Unbekannte Baugruppen werden angelegt. Tipp: zuerst exportieren und die Datei
              als Vorlage verwenden.
            </p>
            <input ref={input} type="file" accept=".csv,.json,.xlsx,text/csv,application/json" hidden onChange={(e) => void choose(e.target.files?.[0])} />
            <div className="row">
              <Button icon={FileUp} busy={load.busy} onClick={() => input.current?.click()}>
                {file ? 'Andere Datei wählen' : 'Datei wählen'}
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
        <Badge color="green">{preview.create} neu</Badge>
        <Badge color="blue">{preview.update} aktualisieren</Badge>
        {preview.errors > 0 && <Badge color="red">{preview.errors} mit Fehlern (werden übersprungen)</Badge>}
      </div>
      <small className="muted">Erkannte Spalten: {preview.columns.map((c) => COLUMN_LABEL[c] ?? c).join(', ')}</small>
      {preview.ignored.length > 0 && <small className="muted">Nicht erkannt und ignoriert: {preview.ignored.join(', ')}</small>}
      {preview.newGroups.length > 0 && <small className="muted">Neue Baugruppen: {preview.newGroups.join(', ')}</small>}
      {preview.errors > 0 && (
        <label className="checkbox">
          <input type="checkbox" checked={onlyErrors} onChange={(e) => setOnlyErrors(e.target.checked)} /> Nur Zeilen mit Fehlern anzeigen
        </label>
      )}
      <div className="table-wrap" style={{ maxHeight: 320, overflow: 'auto' }}>
        <table>
          <thead>
            <tr>
              <th style={{ width: 60 }}>Zeile</th>
              <th>Artikel</th>
              <th>Baugruppe</th>
              <th>Aktion</th>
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
                  <Badge color={ACTION[r.action].color}>{ACTION[r.action].label}</Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {preview.rows.length < preview.create + preview.update + preview.errors && <small className="muted">Vorschau zeigt die ersten {preview.rows.length} Zeilen.</small>}
    </div>
  );
}

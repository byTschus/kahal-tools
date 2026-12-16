import { useState } from 'react';
import { useAction } from '../lib/api';
import { Alert, Button, Field, Modal } from './ui';

/** Rückfrage vor dem Löschen einer Gemeinde: Name eintippen. Für die Einstellungen der Gemeinde und den Betreiber. */
export function DeleteTenantModal({
  name,
  restoreDays,
  streaming,
  podcastHost,
  onDelete,
  onClose,
}: {
  name: string;
  restoreDays: number;
  streaming: boolean;
  podcastHost: boolean;
  onDelete: (name: string) => Promise<void>;
  onClose: () => void;
}) {
  const [typed, setTyped] = useState('');
  const action = useAction();
  const matches = typed.trim() === name.trim();
  const submit = () => matches && void action.run(() => onDelete(typed));
  return (
    <Modal
      title={`${name} löschen`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Abbrechen
          </Button>
          <Button variant="danger" busy={action.busy} disabled={!matches} onClick={submit}>
            Gemeinde löschen
          </Button>
        </>
      }
    >
      <div className="stack">
        <div>
          <p style={{ marginTop: 0 }}>Sobald du löschst:</p>
          <ul>
            <li>Niemand aus der Gemeinde kann kahal.tools mehr benutzen.</li>
            <li>Automatisch erstellte Livestreams und Podcasts stoppen. Podcast-Feed, Podcast-Widget und Meldeseite sind nicht mehr erreichbar.</li>
            <li>
              Ein Administrator kann die Gemeinde noch <b>{restoreDays === 1 ? '1 Tag' : `${restoreDays} Tage`}</b> wiederherstellen. Danach werden alle Daten endgültig gelöscht, auch
              Passwörter, Wiki, Material und Quittungen.
            </li>
          </ul>
        </div>
        <OutsideNote streaming={streaming} podcastHost={podcastHost} />
        <Field label={<>Zur Bestätigung den Namen der Gemeinde eingeben: {name}</>}>
          <input type="text" autoFocus autoComplete="off" value={typed} aria-label="Name der Gemeinde" onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} />
        </Field>
        <Alert>{action.error}</Alert>
      </div>
    </Modal>
  );
}

/** Was ausserhalb von kahal.tools liegt und deshalb bestehen bleibt */
export function OutsideNote({ streaming, podcastHost }: { streaming: boolean; podcastHost: boolean }) {
  if (!streaming && !podcastHost) return null;
  return (
    <Alert kind="info">
      <b>Das bleibt bestehen</b>, weil es ausserhalb von kahal.tools liegt. Bei Bedarf dort selbst löschen:
      <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
        {podcastHost && <li>Podcast-Dateien (MP3 und feed.xml) auf dem Speicherplatz der Gemeinde</li>}
        {streaming && <li>Videos und geplante Livestreams auf YouTube</li>}
      </ul>
    </Alert>
  );
}

import { tr } from '../../lib/i18n';
import { Server } from 'lucide-react';
import { useEffect } from 'react';
import { Badge, Card } from '../../components/ui';
import { useApi } from '../../lib/api';

type Phase = 'running' | 'starting' | 'stopping' | 'stopped' | 'unknown';

type WorkerServerStatus =
  | { enabled: false }
  | { enabled: true; phase: Phase; autoStart: boolean; autoStop: boolean; idleMinutes: number; waiting: number };

const PHASE: Record<Phase, { label: string; color?: 'green' | 'yellow' }> = {
  running: { label: tr('Läuft'), color: 'green' },
  starting: { label: tr('Startet …'), color: 'yellow' },
  stopping: { label: tr('Fährt herunter …'), color: 'yellow' },
  stopped: { label: tr('Ruht') },
  unknown: { label: tr('Status unbekannt') },
};

/**
 * Status des gemeinsamen Worker-Servers, nur zur Information. Er startet und stoppt automatisch; von Hand kann ihn
 * nur der Betreiber von kahal.tools steuern. Erscheint nur, wenn er in der .env des Servers eingerichtet ist.
 */
export function WorkerServerCard() {
  const { data, reload } = useApi<WorkerServerStatus>('/api/worker-server');

  // Während der Server startet oder herunterfährt oder ein Podcast wartet, Status regelmässig aktualisieren
  const busy = data?.enabled && (data.phase === 'starting' || data.phase === 'stopping' || data.waiting > 0);
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => void reload(), 10_000);
    return () => clearInterval(t);
  }, [busy, reload]);

  if (!data?.enabled) return null;
  const phase = PHASE[data.phase];

  return (
    <Card title={tr('Podcast-Verarbeitung')}>
      <div className="row" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
        <Server size={18} style={{ flex: 'none', marginTop: 2 }} />
        <div className="stack" style={{ gap: 6 }}>
          <div className="row" style={{ gap: 8 }}>
            <b>{tr('Worker-Server')}</b>
            <Badge color={phase.color}>{phase.label}</Badge>
          </div>
          <small className="muted">
            {data.autoStart
              ? tr('Er startet automatisch, sobald ein Podcast wartet (dauert etwa eine Minute){text}.', { text: data.autoStop ? tr(', und ruht nach {idleMinutes} Minuten ohne Auftrag wieder', { idleMinutes: data.idleMinutes }) : '' })
              : tr('Er wird vom Betreiber von kahal.tools gestartet.')}
          </small>
          {data.waiting > 0 && (
            <small>
              {data.waiting === 1 ? tr('1 Podcast wird') : tr('{waiting} Podcasts werden', { waiting: data.waiting })} {data.phase === 'running' ? tr('verarbeitet oder warten darauf') : tr('verarbeitet, sobald der Server läuft')}.
            </small>
          )}
        </div>
      </div>
    </Card>
  );
}

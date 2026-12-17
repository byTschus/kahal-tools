import { Play, RefreshCw, Square } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Alert, Badge, Button, Card, Empty, PageHeader, Spinner } from '../../components/ui';
import { api, useAction, useApi } from '../../lib/api';
import { fmtDate } from '../../lib/format';
import { FindingsTable, PackagesTable, VersionBadge, type IngressRule, type SecurityState, type WorkerState } from './security';

type ServerStatus =
  | { enabled: false }
  | {
      enabled: true;
      server: { name: string; status: string; taskState: string | null } | null;
      error: string | null;
      autoStart: boolean;
      autoStop: boolean;
      idleMinutes: number;
      state: { lastStartAt: string; lastStopAt: string | null; lastError: string | null; lastErrorAt: string | null };
    };

const DAY = 86_400_000;
const daysSince = (iso: string | null) => (iso ? Math.floor((Date.now() - Date.parse(iso)) / DAY) : null);
const ago = (iso: string | null) => {
  const d = daysSince(iso);
  return d === null ? '' : d === 0 ? 'heute' : d === 1 ? 'vor 1 Tag' : `vor ${d} Tagen`;
};
const day = (iso: string | null) => (iso ? `${fmtDate(iso, false)} (${ago(iso)})` : 'unbekannt');

/** Zeile Bezeichnung – Wert – Einschätzung */
function Row({ label, children, status }: { label: string; children: ReactNode; status?: ReactNode }) {
  return (
    <tr>
      <td>
        <span className="cell-title">{label}</span>
      </td>
      <td>{children}</td>
      <td>{status}</td>
    </tr>
  );
}

function Rows({ children }: { children: ReactNode }) {
  return (
    <div className="table-wrap">
      <table>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function instanceBadge(s: ServerStatus | undefined) {
  if (!s?.enabled) return null;
  const server = s.server;
  if (!server) return <Badge>Status unbekannt</Badge>;
  if (server.taskState) return <Badge color="yellow">Startet oder stoppt …</Badge>;
  if (server.status === 'ACTIVE') return <Badge color="green">Läuft</Badge>;
  if (server.status === 'SHUTOFF' || server.status.startsWith('SHELVED')) return <Badge>Gestoppt</Badge>;
  return <Badge color="red">{server.status}</Badge>;
}

export function WorkerPage() {
  const { data, error, loading, setData } = useApi<SecurityState | null>('/api/operator/libraries');
  const { data: server, reload: reloadServer } = useApi<ServerStatus>('/api/operator/worker-server');
  const action = useAction();
  const check = () => void action.run(async () => setData(await api.post<SecurityState>('/api/operator/libraries/check')));

  if (error) return <Alert>{error.message}</Alert>;
  if (loading && data === undefined) return <Spinner />;

  const workers = data?.workers ?? [];
  const findings = data?.findings.filter((f) => f.scope === 'worker') ?? [];
  return (
    <>
      <PageHeader title="Worker-Server">
        {instanceBadge(server)}
        <Button icon={RefreshCw} busy={action.busy} onClick={check} title="Wertet den letzten Bericht neu aus und liest die Firewall-Regeln">
          Jetzt prüfen
        </Button>
      </PageHeader>
      <Alert>{action.error}</Alert>
      {data?.error && <Alert kind="warning">Die Prüfung vom {fmtDate(data.triedAt)} ist fehlgeschlagen: {data.error}. Angezeigt wird das letzte Ergebnis.</Alert>}

      <p className="muted" style={{ marginTop: 0 }}>
        Sicherheit des Podcast-Workers nach seinem letzten Bericht. Er berichtet beim Start und alle 6 Stunden. Ist die Instanz gestoppt, gilt der letzte Bericht; gestartet wird sie dafür nie.
      </p>
      {server?.enabled && <InstanceCard status={server} reload={reloadServer} />}
      {data?.checkedAt && (
        <Card title="Meldungen">
          {findings.length ? (
            <FindingsTable findings={findings} />
          ) : (
            <p className="muted" style={{ margin: 0 }}>
              Keine Sicherheitsmeldungen{workers.length ? ` (Stand der Berichte, geprüft ${fmtDate(data.checkedAt)})` : ''}.
            </p>
          )}
        </Card>
      )}

      {!workers.length ? (
        <Card>
          <Empty title="Noch kein Bericht vom Worker">
            Ältere Worker schicken keinen Bericht. Auf dem Worker-Server <code>git pull</code> und <code>docker compose up -d --build</code> ausführen (Anleitung, Abschnitt 9). Der Bericht kommt beim
            nächsten Start.
          </Empty>
        </Card>
      ) : (
        workers.map((w) => <WorkerCards key={w.workerId} worker={w} several={workers.length > 1} />)
      )}

      <FirewallCard firewall={data?.firewall} ports={workers[0]?.ports} enabled={Boolean(server?.enabled)} />
    </>
  );
}

function WorkerCards({ worker: w, several }: { worker: WorkerState; several: boolean }) {
  const age = daysSince(w.image.builtAt);
  const host = w.host;
  const outdatedAlpine = Boolean(w.image.alpine && w.image.alpineLatest && w.image.alpine !== w.image.alpineLatest);
  // Container und Instanz teilen sich den Kernel: Läuft ein älterer als der neuste installierte, fehlt ein Neustart
  const rebootPending = Boolean(host?.kernel && host.newestKernel && host.kernel !== host.newestKernel);
  const stale = (daysSince(w.reportedAt) ?? 0) > 30;
  return (
    <>
      {stale && <Alert kind="info">Der letzte Bericht{several ? ` von ${w.workerId}` : ''} ist {ago(w.reportedAt)} eingegangen. Der Worker lief seither nicht, die Angaben können veraltet sein.</Alert>}
      <Card title={several ? `Image von ${w.workerId}` : 'Docker-Image'} actions={<span className="meta">Bericht {day(w.reportedAt)}</span>}>
        <Rows>
          <Row label="Gebaut" status={age === null ? <Badge>Unbekannt</Badge> : age > 60 ? <Badge color="yellow">Neu bauen</Badge> : <Badge color="green">Aktuell</Badge>}>
            {day(w.image.builtAt)}
          </Row>
          <Row label="Node.js" status={<VersionBadge installed={w.image.node} latest={w.image.nodeLatest} />}>
            {w.image.node.replace(/^v/, '')}
            {w.image.nodeLatest && w.image.nodeLatest !== w.image.node && <div className="cell-sub">neuste: {w.image.nodeLatest.replace(/^v/, '')}</div>}
          </Row>
          <Row
            label="Alpine Linux"
            status={
              w.image.alpineUntil && w.image.alpineUntil <= new Date().toISOString().slice(0, 10) ? (
                <Badge color="red">Ohne Updates</Badge>
              ) : outdatedAlpine ? (
                <Badge color="blue">Update</Badge>
              ) : w.image.alpine ? (
                <Badge color="green">Aktuell</Badge>
              ) : (
                <Badge>Unbekannt</Badge>
              )
            }
          >
            {w.image.alpine ?? '–'}
            {w.image.alpineUntil && <div className="cell-sub">Sicherheitsupdates bis {fmtDate(w.image.alpineUntil, false)}</div>}
          </Row>
          <Row label="ffmpeg">{w.image.ffmpeg ?? '–'}</Row>
          <Row label="yt-dlp" status={<small className="muted">aktualisiert sich selbst</small>}>
            {w.image.ytdlp ?? '–'}
          </Row>
        </Rows>
        <p className="muted" style={{ marginBottom: 0 }}>
          Node.js, Alpine und ffmpeg werden nur beim Bauen des Images aktualisiert: auf dem Worker-Server <code>docker compose build --pull --no-cache && docker compose up -d</code>.
        </p>
      </Card>

      <Card title="Betriebssystem der Instanz">
        {!host ? (
          <Alert kind="info">
            Der Worker darf den Stand des Betriebssystems nicht lesen. Dafür in <code>apps/worker/docker-compose.yml</code> die Zeilen unter „Nur lesend“ aktiv lassen und den Worker neu starten
            (Anleitung, Abschnitt 6.5).
          </Alert>
        ) : (
          <Rows>
            <Row label="System">{host.os ?? '–'}</Row>
            <Row
              label="Offene Updates"
              status={
                !host.updates ? (
                  <Badge>Unbekannt</Badge>
                ) : host.updates.security ? (
                  <Badge color={host.autoUpgrades ? 'yellow' : 'red'}>{host.updates.security} Sicherheitsupdates</Badge>
                ) : host.updates.total ? (
                  <Badge color="blue">Updates</Badge>
                ) : (
                  <Badge color="green">Aktuell</Badge>
                )
              }
            >
              {host.updates ? `${host.updates.total}, davon ${host.updates.security} für die Sicherheit` : 'unbekannt'}
              {host.updatesCheckedAt && <div className="cell-sub">Stand {fmtDate(host.updatesCheckedAt)}</div>}
            </Row>
            <Row
              label="Automatische Sicherheitsupdates"
              status={host.autoUpgrades === true ? <Badge color="green">Ein</Badge> : host.autoUpgrades === false ? <Badge color="red">Aus</Badge> : <Badge>Unbekannt</Badge>}
            >
              {host.lastAutoUpgradeAt ? `zuletzt ${day(host.lastAutoUpgradeAt)}` : host.autoUpgrades === null ? 'unbekannt' : 'noch nie gelaufen'}
            </Row>
            <Row label="Paketlisten aktualisiert">{day(host.lastAptUpdateAt)}</Row>
            <Row label="Kernel" status={rebootPending ? <Badge color="yellow">Neustart nötig</Badge> : host.newestKernel ? <Badge color="green">Aktuell</Badge> : <Badge>Unbekannt</Badge>}>
              {host.kernel ?? '–'}
              {rebootPending && <div className="cell-sub">installiert: {host.newestKernel}. Wird beim nächsten Stoppen und Starten der Instanz aktiv.</div>}
            </Row>
          </Rows>
        )}
      </Card>

      <Card title={several ? `Libraries von ${w.workerId}` : 'Libraries des Workers'}>
        <PackagesTable rows={w.packages} area={false} />
      </Card>
    </>
  );
}

function FirewallCard({ firewall, ports, enabled }: { firewall: SecurityState['firewall']; ports?: string[]; enabled: boolean }) {
  const sshWorld = firewall?.rules.some((r) => r.open && r.protocol === 'tcp' && r.ports === '22');
  return (
    <Card title="Netzwerk">
      <p className="muted" style={{ marginTop: 0 }}>
        Der Worker fragt den Server selbst nach Arbeit und braucht keine eingehenden Verbindungen. Offen sein sollte höchstens SSH, am besten nur von deiner IP-Adresse.
      </p>
      {!enabled ? (
        <Alert kind="info">Die Firewall-Regeln liest kahal.tools über OpenStack. Dafür den Worker-Server in der .env einrichten (Anleitung, Abschnitt 6.4).</Alert>
      ) : !firewall ? (
        <p className="muted">Noch nicht geprüft.</p>
      ) : (
        <>
          {firewall.error && (
            <Alert kind="warning">
              Firewall-Regeln konnten nicht gelesen werden: {firewall.error.replace(/\.$/, '')}. {firewall.checkedAt ? `Angezeigt wird der Stand vom ${fmtDate(firewall.checkedAt)}.` : 'Ob die Instanz von aussen erreichbar ist, ist nicht bekannt.'}
            </Alert>
          )}
          {sshWorld && <Alert kind="info">SSH ist aus dem ganzen Internet erreichbar. Sicherer: in der Security Group nur deine IP-Adresse erlauben.</Alert>}
          {firewall.checkedAt && <RulesTable rules={firewall.rules} />}
        </>
      )}
      {ports && (
        <p style={{ marginBottom: 0 }}>
          <span className="cell-title">Offene Ports auf der Instanz:</span> {ports.length ? ports.join(', ') : 'keine'}
          <span className="muted"> (Stand des letzten Berichts)</span>
        </p>
      )}
    </Card>
  );
}

function RulesTable({ rules }: { rules: IngressRule[] }) {
  if (!rules.length) return <p className="muted">Keine eingehenden Regeln: Die Instanz ist von aussen nicht erreichbar.</p>;
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Gruppe</th>
            <th>Protokoll</th>
            <th>Ports</th>
            <th>Von</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {rules.map((r, i) => {
            const ssh = r.protocol === 'tcp' && r.ports === '22';
            return (
              <tr key={i}>
                <td>{r.group}</td>
                <td>{r.protocol ?? 'alle'}</td>
                <td>{r.ports ?? 'alle'}</td>
                <td>{r.source}</td>
                <td>{r.open ? <Badge color={ssh ? 'yellow' : 'red'}>{ssh ? 'SSH offen' : 'Offen'}</Badge> : <Badge color="green">Eingeschränkt</Badge>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Instanz von Hand starten und stoppen: nur hier, Gemeinden sehen nur den Status */
function InstanceCard({ status, reload }: { status: Extract<ServerStatus, { enabled: true }>; reload: () => Promise<void> }) {
  const power = useAction();
  const [message, setMessage] = useState<string | null>(null);
  const server = status.server;
  const transitional = Boolean(server?.taskState) || server?.status === 'BUILD';
  useEffect(() => {
    if (!transitional) return;
    const t = setInterval(() => void reload(), 8000);
    return () => clearInterval(t);
  }, [transitional, reload]);

  const doPower = (action: 'start' | 'stop') =>
    void power.run(async () => {
      setMessage(null);
      const res = await api.post<{ changed: boolean; reason?: string }>(`/api/operator/worker-server/${action}`);
      if (!res.changed) setMessage(res.reason ?? (action === 'start' ? 'Die Instanz läuft bereits.' : 'Die Instanz ist bereits gestoppt.'));
      await reload();
    });

  return (
    <Card
      title="Instanz"
      actions={
        <>
          <Button size="small" variant="ghost" icon={RefreshCw} onClick={() => void reload()} title="Status aktualisieren" aria-label="Status aktualisieren" />
          <Button size="small" icon={Play} busy={power.busy} disabled={!server || server.status === 'ACTIVE' || transitional} onClick={() => doPower('start')}>
            Starten
          </Button>
          <Button size="small" icon={Square} busy={power.busy} disabled={server?.status !== 'ACTIVE' || transitional} onClick={() => doPower('stop')}>
            Stoppen
          </Button>
        </>
      }
    >
      <p className="muted" style={{ marginTop: 0 }}>
        {server?.name ?? 'Worker-Server'}:{' '}
        {status.autoStart ? 'startet automatisch, sobald ein Podcast wartet' : 'startet nicht automatisch'}
        {status.autoStop ? `, und fährt nach ${status.idleMinutes} Minuten ohne Auftrag herunter` : ''}. Nach einem Start von Hand bleibt sie mindestens die Leerlaufzeit an; gestoppt wird nicht, solange ein Podcast verarbeitet wird. Gemeinden sehen nur, ob sie läuft.
      </p>
      <small className="muted">{status.state.lastStopAt ? `Zuletzt gestoppt ${fmtDate(status.state.lastStopAt)}` : `Zuletzt gestartet ${fmtDate(status.state.lastStartAt)}`}</small>
      <div className="stack" style={{ marginTop: 8 }}>
        <Alert>{status.error ?? power.error}</Alert>
        {status.state.lastError && <Alert kind="warning">Letzter Fehler beim automatischen Starten oder Stoppen ({fmtDate(status.state.lastErrorAt)}): {status.state.lastError}</Alert>}
        {message && <Alert kind="info">{message}</Alert>}
      </div>
    </Card>
  );
}

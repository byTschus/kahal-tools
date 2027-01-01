import { rich, tr } from '../../lib/i18n';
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
  return d === null ? '' : d === 0 ? tr('heute') : tr('vor {n} {n|Tag|Tagen}', { n: d });
};
const day = (iso: string | null) => (iso ? `${fmtDate(iso, false)} (${ago(iso)})` : tr('unbekannt'));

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
  if (!server) return <Badge>{tr('Status unbekannt')}</Badge>;
  if (server.taskState) return <Badge color="yellow">{tr('Startet oder stoppt …')}</Badge>;
  if (server.status === 'ACTIVE') return <Badge color="green">{tr('Läuft')}</Badge>;
  if (server.status === 'SHUTOFF' || server.status.startsWith('SHELVED')) return <Badge>{tr('Gestoppt')}</Badge>;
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
      <PageHeader title={tr('Worker-Server')}>
        {instanceBadge(server)}
        <Button icon={RefreshCw} busy={action.busy} onClick={check} title={tr('Wertet den letzten Bericht neu aus und liest die Firewall-Regeln')}>
          {tr('Jetzt prüfen')}
        </Button>
      </PageHeader>
      <Alert>{action.error}</Alert>
      {data?.error && <Alert kind="warning">{tr('Die Prüfung vom {triedAt} ist fehlgeschlagen: {error}. Angezeigt wird das letzte Ergebnis.', { triedAt: fmtDate(data.triedAt), error: data.error })}</Alert>}

      <p className="muted" style={{ marginTop: 0 }}>
        {tr('Sicherheit des Podcast-Workers nach seinem letzten Bericht. Er berichtet beim Start und alle 6 Stunden. Ist die Instanz gestoppt, gilt der letzte Bericht; gestartet wird sie dafür nie.')}
      </p>
      {server?.enabled && <InstanceCard status={server} reload={reloadServer} />}
      {data?.checkedAt && (
        <Card title={tr('Meldungen')}>
          {findings.length ? (
            <FindingsTable findings={findings} />
          ) : (
            <p className="muted" style={{ margin: 0 }}>
              {tr('Keine Sicherheitsmeldungen{text}.', { text: workers.length ? ` ${tr('(Stand der Berichte, geprüft {checkedAt})', { checkedAt: fmtDate(data.checkedAt) })}` : '' })}
            </p>
          )}
        </Card>
      )}

      {!workers.length ? (
        <Card>
          <Empty title={tr('Noch kein Bericht vom Worker')}>
            {rich('Ältere Worker schicken keinen Bericht. Auf dem Worker-Server {code} und {code2} ausführen (Anleitung, Abschnitt 9). Der Bericht kommt beim nächsten Start.', { code: <code>git pull</code>, code2: <code>docker compose up -d --build</code> })}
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
      {stale && <Alert kind="info">{tr('Der letzte Bericht{text} ist {reportedAt} eingegangen. Der Worker lief seither nicht, die Angaben können veraltet sein.', { text: several ? ` ${tr('von {name}', { name: w.workerId })}` : '', reportedAt: ago(w.reportedAt) })}</Alert>}
      <Card title={several ? tr('Image von {workerId}', { workerId: w.workerId }) : tr('Docker-Image')} actions={<span className="meta">{tr('Bericht {reportedAt}', { reportedAt: day(w.reportedAt) })}</span>}>
        <Rows>
          <Row label={tr('Gebaut')} status={age === null ? <Badge>{tr('Unbekannt')}</Badge> : age > 60 ? <Badge color="yellow">{tr('Neu bauen')}</Badge> : <Badge color="green">{tr('Aktuell')}</Badge>}>
            {day(w.image.builtAt)}
          </Row>
          <Row label="Node.js" status={<VersionBadge installed={w.image.node} latest={w.image.nodeLatest} />}>
            {w.image.node.replace(/^v/, '')}
            {w.image.nodeLatest && w.image.nodeLatest !== w.image.node && <div className="cell-sub">{tr('neuste: {value}', { value: w.image.nodeLatest.replace(/^v/, '') })}</div>}
          </Row>
          <Row
            label="Alpine Linux"
            status={
              w.image.alpineUntil && w.image.alpineUntil <= new Date().toISOString().slice(0, 10) ? (
                <Badge color="red">{tr('Ohne Updates')}</Badge>
              ) : outdatedAlpine ? (
                <Badge color="blue">{tr('Update')}</Badge>
              ) : w.image.alpine ? (
                <Badge color="green">{tr('Aktuell')}</Badge>
              ) : (
                <Badge>{tr('Unbekannt')}</Badge>
              )
            }
          >
            {w.image.alpine ?? '–'}
            {w.image.alpineUntil && <div className="cell-sub">{tr('Sicherheitsupdates bis {alpineUntil}', { alpineUntil: fmtDate(w.image.alpineUntil, false) })}</div>}
          </Row>
          <Row label="ffmpeg">{w.image.ffmpeg ?? '–'}</Row>
          <Row label="yt-dlp" status={<small className="muted">{tr('aktualisiert sich selbst')}</small>}>
            {w.image.ytdlp ?? '–'}
          </Row>
        </Rows>
        <p className="muted" style={{ marginBottom: 0 }}>
          {rich('Node.js, Alpine und ffmpeg werden nur beim Bauen des Images aktualisiert: auf dem Worker-Server {code}.', { code: <code>docker compose build --pull --no-cache && docker compose up -d</code> })}
        </p>
      </Card>

      <Card title={tr('Betriebssystem der Instanz')}>
        {!host ? (
          <Alert kind="info">
            {rich('Der Worker darf den Stand des Betriebssystems nicht lesen. Dafür in {code} die Zeilen unter „Nur lesend“ aktiv lassen und den Worker neu starten (Anleitung, Abschnitt 6.5).', { code: <code>apps/worker/docker-compose.yml</code> })}
          </Alert>
        ) : (
          <Rows>
            <Row label={tr('System')}>{host.os ?? '–'}</Row>
            <Row
              label={tr('Offene Updates')}
              status={
                !host.updates ? (
                  <Badge>{tr('Unbekannt')}</Badge>
                ) : host.updates.security ? (
                  <Badge color={host.autoUpgrades ? 'yellow' : 'red'}>{tr('{security} Sicherheitsupdates', { security: host.updates.security })}</Badge>
                ) : host.updates.total ? (
                  <Badge color="blue">{tr('Updates')}</Badge>
                ) : (
                  <Badge color="green">{tr('Aktuell')}</Badge>
                )
              }
            >
              {host.updates ? tr('{total}, davon {security} für die Sicherheit', { total: host.updates.total, security: host.updates.security }) : tr('unbekannt')}
              {host.updatesCheckedAt && <div className="cell-sub">{tr('Stand {updatesCheckedAt}', { updatesCheckedAt: fmtDate(host.updatesCheckedAt) })}</div>}
            </Row>
            <Row
              label={tr('Automatische Sicherheitsupdates')}
              status={host.autoUpgrades === true ? <Badge color="green">{tr('Ein')}</Badge> : host.autoUpgrades === false ? <Badge color="red">{tr('Aus')}</Badge> : <Badge>{tr('Unbekannt')}</Badge>}
            >
              {host.lastAutoUpgradeAt ? tr('zuletzt {lastAutoUpgradeAt}', { lastAutoUpgradeAt: day(host.lastAutoUpgradeAt) }) : host.autoUpgrades === null ? tr('unbekannt') : tr('noch nie gelaufen')}
            </Row>
            <Row label={tr('Paketlisten aktualisiert')}>{day(host.lastAptUpdateAt)}</Row>
            <Row label={tr('Kernel')} status={rebootPending ? <Badge color="yellow">{tr('Neustart nötig')}</Badge> : host.newestKernel ? <Badge color="green">{tr('Aktuell')}</Badge> : <Badge>{tr('Unbekannt')}</Badge>}>
              {host.kernel ?? '–'}
              {rebootPending && <div className="cell-sub">{tr('installiert: {newestKernel}. Wird beim nächsten Stoppen und Starten der Instanz aktiv.', { newestKernel: host.newestKernel })}</div>}
            </Row>
          </Rows>
        )}
      </Card>

      <Card title={several ? tr('Libraries von {workerId}', { workerId: w.workerId }) : tr('Libraries des Workers')}>
        <PackagesTable rows={w.packages} area={false} />
      </Card>
    </>
  );
}

function FirewallCard({ firewall, ports, enabled }: { firewall: SecurityState['firewall']; ports?: string[]; enabled: boolean }) {
  const sshWorld = firewall?.rules.some((r) => r.open && r.protocol === 'tcp' && r.ports === '22');
  return (
    <Card title={tr('Netzwerk')}>
      <p className="muted" style={{ marginTop: 0 }}>
        {tr('Der Worker fragt den Server selbst nach Arbeit und braucht keine eingehenden Verbindungen. Offen sein sollte höchstens SSH, am besten nur von deiner IP-Adresse.')}
      </p>
      {!enabled ? (
        <Alert kind="info">{tr('Die Firewall-Regeln liest kahal.tools über OpenStack. Dafür den Worker-Server in der .env einrichten (Anleitung, Abschnitt 6.4).')}</Alert>
      ) : !firewall ? (
        <p className="muted">{tr('Noch nicht geprüft.')}</p>
      ) : (
        <>
          {firewall.error && (
            <Alert kind="warning">
              {tr('Firewall-Regeln konnten nicht gelesen werden: {value}. {text}', { value: firewall.error.replace(/\.$/, ''), text: firewall.checkedAt ? tr('Angezeigt wird der Stand vom {checkedAt}.', { checkedAt: fmtDate(firewall.checkedAt) }) : tr('Ob die Instanz von aussen erreichbar ist, ist nicht bekannt.') })}
            </Alert>
          )}
          {sshWorld && <Alert kind="info">{tr('SSH ist aus dem ganzen Internet erreichbar. Sicherer: in der Security Group nur deine IP-Adresse erlauben.')}</Alert>}
          {firewall.checkedAt && <RulesTable rules={firewall.rules} />}
        </>
      )}
      {ports && (
        <p style={{ marginBottom: 0 }}>
          <span className="cell-title">{tr('Offene Ports auf der Instanz:')}</span> {ports.length ? ports.join(', ') : tr('keine')}
          <span className="muted">{' '}{tr('(Stand des letzten Berichts)')}</span>
        </p>
      )}
    </Card>
  );
}

function RulesTable({ rules }: { rules: IngressRule[] }) {
  if (!rules.length) return <p className="muted">{tr('Keine eingehenden Regeln: Die Instanz ist von aussen nicht erreichbar.')}</p>;
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>{tr('Gruppe')}</th>
            <th>{tr('Protokoll')}</th>
            <th>{tr('Ports')}</th>
            <th>{tr('Von')}</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {rules.map((r, i) => {
            const ssh = r.protocol === 'tcp' && r.ports === '22';
            return (
              <tr key={i}>
                <td>{r.group}</td>
                <td>{r.protocol ?? tr('alle')}</td>
                <td>{r.ports ?? tr('alle')}</td>
                <td>{r.source}</td>
                <td>{r.open ? <Badge color={ssh ? 'yellow' : 'red'}>{ssh ? tr('SSH offen') : tr('Offen')}</Badge> : <Badge color="green">{tr('Eingeschränkt')}</Badge>}</td>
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
      if (!res.changed) setMessage(res.reason ?? (action === 'start' ? tr('Die Instanz läuft bereits.') : tr('Die Instanz ist bereits gestoppt.')));
      await reload();
    });

  return (
    <Card
      title={tr('Instanz')}
      actions={
        <>
          <Button size="small" variant="ghost" icon={RefreshCw} onClick={() => void reload()} title={tr('Status aktualisieren')} aria-label={tr('Status aktualisieren')} />
          <Button size="small" icon={Play} busy={power.busy} disabled={!server || server.status === 'ACTIVE' || transitional} onClick={() => doPower('start')}>
            {tr('Starten')}
          </Button>
          <Button size="small" icon={Square} busy={power.busy} disabled={server?.status !== 'ACTIVE' || transitional} onClick={() => doPower('stop')}>
            {tr('Stoppen')}
          </Button>
        </>
      }
    >
      <p className="muted" style={{ marginTop: 0 }}>
        {tr('{name}: {text}{text2}. Nach einem Start von Hand bleibt sie mindestens die Leerlaufzeit an; gestoppt wird nicht, solange ein Podcast verarbeitet wird. Gemeinden sehen nur, ob sie läuft.', { name: server?.name ?? tr('Worker-Server'), text: status.autoStart ? tr('startet automatisch, sobald ein Podcast wartet') : tr('startet nicht automatisch'), text2: status.autoStop ? tr(', und fährt nach {idleMinutes} Minuten ohne Auftrag herunter', { idleMinutes: status.idleMinutes }) : '' })}
      </p>
      <small className="muted">{status.state.lastStopAt ? tr('Zuletzt gestoppt {lastStopAt}', { lastStopAt: fmtDate(status.state.lastStopAt) }) : tr('Zuletzt gestartet {lastStartAt}', { lastStartAt: fmtDate(status.state.lastStartAt) })}</small>
      <div className="stack" style={{ marginTop: 8 }}>
        <Alert>{status.error ?? power.error}</Alert>
        {status.state.lastError && <Alert kind="warning">{tr('Letzter Fehler beim automatischen Starten oder Stoppen ({lastErrorAt}): {lastError}', { lastErrorAt: fmtDate(status.state.lastErrorAt), lastError: status.state.lastError })}</Alert>}
        {message && <Alert kind="info">{message}</Alert>}
      </div>
    </Card>
  );
}

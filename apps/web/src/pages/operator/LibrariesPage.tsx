import { RefreshCw } from 'lucide-react';
import { Alert, Badge, Button, Card, PageHeader, Spinner } from '../../components/ui';
import { api, useAction, useApi } from '../../lib/api';
import { fmtDate } from '../../lib/format';

interface LibraryState {
  checkedAt: string | null;
  triedAt: string;
  error: string | null;
  packages: { name: string; version: string; area: 'server' | 'web' | 'dev'; latest: string | null }[];
  node: { installed: string; latest: string | null; lts: string | null };
  findings: { key: string; name: string; versions: string[]; severity: 'critical' | 'high' | 'moderate' | 'low'; title: string; url: string; affected: string; via: string[]; dev: boolean }[];
}

const SEVERITY = {
  critical: { label: 'Kritisch', color: 'red' },
  high: { label: 'Hoch', color: 'red' },
  moderate: { label: 'Mittel', color: 'yellow' },
  low: { label: 'Tief', color: undefined },
} as const;

const AREA = { server: 'Server', web: 'Oberfläche', dev: 'Entwicklung' } as const;

const numbers = (v: string) => v.replace(/^v/, '').split(/[-+]/)[0].split('.').map(Number);

/** Wie weit die installierte Version zurückliegt. Bei 0.x gilt schon die zweite Stelle als grosser Sprung. */
function distance(installed: string, latest: string | null): 'current' | 'small' | 'major' | 'unknown' {
  if (!latest) return 'unknown';
  const a = numbers(installed);
  const b = numbers(latest);
  const i = a.findIndex((n, k) => n !== b[k]);
  if (i < 0 || a[i] > b[i]) return 'current';
  return i === 0 || (i === 1 && a[0] === 0) ? 'major' : 'small';
}

function VersionBadge({ installed, latest }: { installed: string; latest: string | null }) {
  const d = distance(installed, latest);
  if (d === 'current') return <Badge color="green">Aktuell</Badge>;
  if (d === 'small') return <Badge color="blue">Update</Badge>;
  if (d === 'major') return <Badge color="yellow">Neue Hauptversion</Badge>;
  return <Badge>Unbekannt</Badge>;
}

export function LibrariesPage() {
  const { data, error, loading, setData } = useApi<LibraryState | null>('/api/operator/libraries');
  const action = useAction();
  const check = () => void action.run(async () => setData(await api.post<LibraryState>('/api/operator/libraries/check')));

  if (error) return <Alert>{error.message}</Alert>;
  if (loading && data === undefined) return <Spinner />;

  const node = data?.node;
  return (
    <>
      <PageHeader title="Libraries" description={data?.checkedAt ? `Was auf diesem Server installiert ist. Zuletzt geprüft: ${fmtDate(data.checkedAt)}` : 'Was auf diesem Server installiert ist.'}>
        <Button icon={RefreshCw} busy={action.busy} onClick={check}>
          Jetzt prüfen
        </Button>
      </PageHeader>
      <Alert>{action.error}</Alert>
      {!data ? (
        <Alert kind="info">Es wurde noch nicht geprüft. Der Zeitplan prüft einmal täglich, mit „Jetzt prüfen“ geht es sofort.</Alert>
      ) : (
        <>
          {data.error && (
            <Alert kind="warning">
              Die Prüfung vom {fmtDate(data.triedAt)} ist fehlgeschlagen: {data.error}.{' '}
              {data.checkedAt ? 'Angezeigt wird das letzte Ergebnis, neue Sicherheitslücken können fehlen.' : 'Ob es Sicherheitslücken gibt, ist nicht bekannt.'}
            </Alert>
          )}
          {data.checkedAt && (
            <Card title="Sicherheitslücken">
              {!data.findings.length ? (
                <p className="muted" style={{ margin: 0 }}>
                  Keine bekannten Sicherheitslücken in den installierten Versionen.
                </p>
              ) : (
                <>
                  <p className="muted" style={{ marginTop: 0 }}>
                    Gemeldet wird jede bekannte Lücke in einer installierten Version. Ob kahal.tools den betroffenen Teil überhaupt benutzt, zeigt erst die verlinkte Meldung.
                  </p>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Schwere</th>
                          <th>Library</th>
                          <th>Meldung</th>
                          <th>Betroffen</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.findings.map((f) => (
                          <tr key={f.key}>
                            <td>
                              <Badge color={SEVERITY[f.severity].color}>{SEVERITY[f.severity].label}</Badge>
                            </td>
                            <td>
                              <span className="cell-title">{f.name}</span> {f.versions.join(', ')}
                              <div className="cell-sub">{[f.via.length ? `kommt mit ${f.via.join(', ')}` : '', f.dev ? 'nur Entwicklung' : ''].filter(Boolean).join(' · ')}</div>
                            </td>
                            <td>
                              <a href={f.url} target="_blank" rel="noopener noreferrer">
                                {f.title}
                              </a>
                            </td>
                            <td>
                              <small>{f.affected}</small>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </Card>
          )}
          <Card title="Verwendete Libraries">
            <p className="muted" style={{ marginTop: 0 }}>
              Aktualisiert wird im Code, mit Tests und einem neuen Deploy. Der Podcast-Worker läuft auf einem eigenen Server und ist hier nicht enthalten.
            </p>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Library</th>
                    <th>Installiert</th>
                    <th>Neuste Version</th>
                    <th>Stand</th>
                    <th>Bereich</th>
                  </tr>
                </thead>
                <tbody>
                  {node && (
                    <tr>
                      <td>
                        <span className="cell-title">Node.js</span>
                        <div className="cell-sub">Wird beim Hosting eingestellt</div>
                      </td>
                      <td>{node.installed.replace(/^v/, '')}</td>
                      <td>
                        {node.latest?.replace(/^v/, '') ?? '–'}
                        {node.lts && node.lts !== node.latest && <div className="cell-sub">neuste LTS: {node.lts.replace(/^v/, '')}</div>}
                      </td>
                      <td>
                        <VersionBadge installed={node.installed} latest={node.latest} />
                      </td>
                      <td>
                        <small>Server</small>
                      </td>
                    </tr>
                  )}
                  {data.packages.map((p) => (
                    <tr key={`${p.name}@${p.version}`}>
                      <td>
                        <a className="cell-title" href={`https://www.npmjs.com/package/${p.name}`} target="_blank" rel="noopener noreferrer">
                          {p.name}
                        </a>
                      </td>
                      <td>{p.version}</td>
                      <td>{p.latest ?? '–'}</td>
                      <td>
                        <VersionBadge installed={p.version} latest={p.latest} />
                      </td>
                      <td>
                        <small>{AREA[p.area]}</small>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </>
  );
}

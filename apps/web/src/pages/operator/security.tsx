import { tr } from '../../lib/i18n';
import { Badge } from '../../components/ui';

/** Ergebnis der Prüfung von Libraries und Worker (GET /api/operator/libraries), gemeinsam für beide Seiten */

export type Severity = 'critical' | 'high' | 'moderate' | 'low';

export interface Finding {
  key: string;
  name: string;
  versions: string[];
  severity: Severity;
  title: string;
  url: string;
  affected: string;
  via: string[];
  dev: boolean;
  scope?: 'server' | 'worker';
}

export interface PackageRow {
  name: string;
  version: string;
  area: 'server' | 'web' | 'dev';
  latest: string | null;
}

export interface IngressRule {
  group: string;
  protocol: string | null;
  ports: string | null;
  source: string;
  open: boolean;
}

export interface WorkerState {
  workerId: string;
  reportedAt: string;
  image: { builtAt: string | null; alpine: string | null; node: string; ffmpeg: string | null; ytdlp: string | null; nodeLatest: string | null; alpineUntil: string | null; alpineLatest: string | null };
  packages: PackageRow[];
  ports: string[];
  host: {
    os: string | null;
    kernel: string | null;
    newestKernel: string | null;
    updates: { total: number; security: number } | null;
    updatesCheckedAt: string | null;
    autoUpgrades: boolean | null;
    lastAptUpdateAt: string | null;
    lastAutoUpgradeAt: string | null;
  } | null;
}

export interface SecurityState {
  checkedAt: string | null;
  triedAt: string;
  error: string | null;
  packages: PackageRow[];
  node: { installed: string; latest: string | null; lts: string | null };
  findings: Finding[];
  workers?: WorkerState[];
  firewall?: { checkedAt: string | null; rules: IngressRule[]; error: string | null } | null;
}

const SEVERITY = {
  critical: { label: tr('Kritisch'), color: 'red' },
  high: { label: tr('Hoch'), color: 'red' },
  moderate: { label: tr('Mittel'), color: 'yellow' },
  low: { label: tr('Tief'), color: undefined },
} as const;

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

export function VersionBadge({ installed, latest }: { installed: string; latest: string | null }) {
  const d = distance(installed, latest);
  if (d === 'current') return <Badge color="green">{tr('Aktuell')}</Badge>;
  if (d === 'small') return <Badge color="blue">{tr('Update')}</Badge>;
  if (d === 'major') return <Badge color="yellow">{tr('Neue Hauptversion')}</Badge>;
  return <Badge>{tr('Unbekannt')}</Badge>;
}

export function FindingsTable({ findings }: { findings: Finding[] }) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>{tr('Schwere')}</th>
            <th>{tr('Betrifft')}</th>
            <th>{tr('Meldung')}</th>
            <th>{tr('Betroffen')}</th>
          </tr>
        </thead>
        <tbody>
          {findings.map((f) => (
            <tr key={f.key}>
              <td>
                <Badge color={SEVERITY[f.severity].color}>{SEVERITY[f.severity].label}</Badge>
              </td>
              <td>
                <span className="cell-title">{f.name}</span> {f.versions.join(', ')}
                <div className="cell-sub">
                  {[f.scope === 'worker' ? tr('Podcast-Worker') : '', f.via.length ? tr('kommt mit {value}', { value: f.via.join(', ') }) : '', f.dev ? tr('nur Entwicklung') : ''].filter(Boolean).join(' · ')}
                </div>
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
  );
}

const AREA = { server: tr('Server'), web: tr('Oberfläche'), dev: tr('Entwicklung') } as const;

export function PackagesTable({ rows, area = true, first }: { rows: PackageRow[]; area?: boolean; first?: React.ReactNode }) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>{tr('Library')}</th>
            <th>{tr('Installiert')}</th>
            <th>{tr('Neuste Version')}</th>
            <th>{tr('Stand')}</th>
            {area && <th>{tr('Bereich')}</th>}
          </tr>
        </thead>
        <tbody>
          {first}
          {rows.map((p) => (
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
              {area && (
                <td>
                  <small>{AREA[p.area]}</small>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

import { readdir, readFile, stat } from 'node:fs/promises';
import { release } from 'node:os';
import { join } from 'node:path';
import { run } from './process.js';

/**
 * Sicherheitsbericht des Workers an den Server: Was im Image steckt, welche Pakete installiert sind, welche Ports die
 * Instanz offen hat und, falls freigegeben, wie aktuell ihr Betriebssystem ist.
 *
 * Der Container braucht dafür keine zusätzlichen Rechte. Er läuft im Host-Netzwerk und sieht deshalb die offenen Ports
 * der Instanz. Für das Betriebssystem bindet docker-compose.yml einige Ordner der Instanz nur lesend unter /host ein;
 * fehlen sie, bleiben diese Angaben leer.
 */

const HOST = process.env.HOST_ROOT ?? '/host';

const readText = (path: string) => readFile(path, 'utf8').catch(() => null);
const mtime = async (path: string) => (await stat(path).catch(() => null))?.mtime.toISOString() ?? null;
const firstLine = (text: string | null) => text?.trim().split('\n')[0]?.trim() || null;

async function version(cmd: string, args: string[], pattern?: RegExp) {
  try {
    const out = firstLine(await run(cmd, args));
    return pattern ? (out?.match(pattern)?.[1] ?? out) : out;
  } catch {
    return null;
  }
}

/** Ports, auf denen die Instanz von aussen erreichbar lauscht (nicht nur auf localhost) */
export function listeningPorts(tcp: string | null, tcp6: string | null) {
  const ports = new Set<string>();
  for (const [proto, text] of [['tcp', tcp], ['tcp6', tcp6]] as const) {
    for (const line of (text ?? '').split('\n').slice(1)) {
      const cols = line.trim().split(/\s+/);
      if (cols[3] !== '0A') continue; // LISTEN
      const [addr, portHex] = cols[1]?.split(':') ?? [];
      if (!addr || !portHex) continue;
      const loopback = proto === 'tcp' ? addr.endsWith('7F') : addr === '00000000000000000000000001000000';
      if (!loopback) ports.add(`${proto === 'tcp' ? 'IPv4' : 'IPv6'} ${parseInt(portHex, 16)}`);
    }
  }
  return [...ports].sort((a, b) => Number(a.split(' ')[1]) - Number(b.split(' ')[1]) || a.localeCompare(b));
}

/** Ausgabe von Ubuntus apt-check, z.B. "5 updates can be applied immediately. 2 of these updates are standard security updates." */
export function parseUpdates(text: string | null) {
  if (text === null) return null;
  const total = text.match(/(\d+) updates? can be applied/i);
  const security = text.match(/(\d+) of these updates (?:is a|are) (?:standard )?security updates?/i);
  return { total: total ? Number(total[1]) : 0, security: security ? Number(security[1]) : 0 };
}

const kernelOrder = (a: string, b: string) => {
  const na = a.match(/\d+/g)?.map(Number) ?? [];
  const nb = b.match(/\d+/g)?.map(Number) ?? [];
  for (let i = 0; i < Math.max(na.length, nb.length); i++) if ((na[i] ?? 0) !== (nb[i] ?? 0)) return (na[i] ?? 0) - (nb[i] ?? 0);
  return 0;
};

async function hostInfo() {
  const osRelease = await readText(join(HOST, 'etc/os-release'));
  if (osRelease === null) return null;
  const kernels = (await readdir(join(HOST, 'boot')).catch(() => [] as string[])).filter((f) => f.startsWith('vmlinuz-')).map((f) => f.slice('vmlinuz-'.length));
  const autoConf = await readText(join(HOST, 'etc/apt/apt.conf.d/20auto-upgrades'));
  const notifier = join(HOST, 'var/lib/update-notifier/updates-available');
  return {
    os: osRelease.match(/^PRETTY_NAME="?([^"\n]*)"?/m)?.[1] ?? null,
    // Container und Instanz teilen sich den Kernel
    kernel: release(),
    newestKernel: kernels.sort(kernelOrder).at(-1) ?? null,
    updates: parseUpdates(await readText(notifier)),
    updatesCheckedAt: await mtime(notifier),
    autoUpgrades: autoConf === null ? null : /Unattended-Upgrade\s+"[1-9]/.test(autoConf),
    lastAptUpdateAt: await mtime(join(HOST, 'var/lib/apt/periodic/update-success-stamp')),
    lastAutoUpgradeAt: await mtime(join(HOST, 'var/lib/apt/periodic/unattended-upgrades-stamp')),
  };
}

export async function buildReport(workerId: string) {
  const lock = JSON.parse((await readText('node_modules/.package-lock.json')) ?? '{"packages":{}}');
  const manifest = JSON.parse((await readText('package.json')) ?? '{}');
  return {
    workerId,
    image: {
      builtAt: firstLine(await readText('/etc/kahal-built-at')),
      alpine: firstLine(await readText('/etc/alpine-release')),
      node: process.version,
      ffmpeg: await version('ffmpeg', ['-version'], /ffmpeg version (\S+)/),
      ytdlp: await version(process.env.YTDLP_BIN ?? 'yt-dlp', ['--version']),
    },
    npm: { packages: lock.packages ?? {}, dependencies: manifest.dependencies ?? {} },
    ports: listeningPorts(await readText('/proc/net/tcp'), await readText('/proc/net/tcp6')),
    host: await hostInfo(),
  };
}

import type { AdbRunner } from '../adb/runner.js';

export interface TvVitals {
  ramTotalMb: number;
  ramAvailableMb: number;
  ramUsedMb: number;
  ramUsedPercent: number;
  storageTotalGb: number;
  storageAvailableGb: number;
  storageUsedPercent: number;
  cpuLoad1m: number | null;
  cpuTempC: number | null;
}

export interface TvAccessAudit {
  usbDebuggingEnabled: boolean;
  wirelessDebuggingEnabled: boolean;
  tcpPort: number | null;
  authorizedHosts: string[];
  networkExposed: boolean;
}

function parseMem(raw: string): { totalMb: number; availMb: number } {
  const totalMatch = /MemTotal:\s+(\d+)\s+kB/i.exec(raw);
  const availMatch = /MemAvailable:\s+(\d+)\s+kB/i.exec(raw);
  const totalMb = totalMatch ? Math.round(Number(totalMatch[1]) / 1024) : 0;
  const availMb = availMatch ? Math.round(Number(availMatch[1]) / 1024) : 0;
  return { totalMb, availMb };
}

/**
 * Handles both standard POSIX `df -Pk /data` single-line output and wrapped toybox output
 * by locating the explicit `NN%` token dynamically rather than assuming fixed column indices.
 */
export function parseDfData(raw: string): { totalGb: number; availGb: number; usedPercent: number } {
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (const line of lines.slice(1)) {
    const parts = line.split(/\s+/);
    const pctIdx = parts.findIndex((p) => /^\d{1,3}%$/.test(p));
    if (pctIdx < 3) continue;
    const totalKb = Number(parts[pctIdx - 3]);
    const availKb = Number(parts[pctIdx - 1]);
    const usedPercent = Number(parts[pctIdx].slice(0, -1));
    if (Number.isFinite(totalKb) && totalKb > 0 && Number.isFinite(availKb) && Number.isFinite(usedPercent)) {
      return {
        totalGb: Number((totalKb / (1024 * 1024)).toFixed(1)),
        availGb: Number((availKb / (1024 * 1024)).toFixed(1)),
        usedPercent,
      };
    }
  }
  return { totalGb: 0, availGb: 0, usedPercent: 0 };
}

function parseLoadAvg(raw: string): number | null {
  const first = raw.trim().split(/\s+/)[0];
  const n = Number(first);
  return Number.isFinite(n) ? Number(n.toFixed(2)) : null;
}

/** Normalizes millidegrees (48500 -> 48.5), decidegrees (450 -> 45.0), and whole degrees (48 -> 48.0). */
export function parseThermalC(raw: string): number | null {
  const n = Number(raw.trim());
  if (!Number.isFinite(n) || n <= 0) return null;
  const c = n > 1000 ? n / 1000 : n > 150 ? n / 10 : n;
  return c >= 5 && c <= 125 ? Number(c.toFixed(1)) : null;
}

export async function readTvVitals(runner: AdbRunner): Promise<TvVitals> {
  const [memRes, dfRes, loadRes, tempRes] = await Promise.all([
    runner.shell('cat /proc/meminfo'),
    runner.shell('df -Pk /data'),
    runner.shell('cat /proc/loadavg'),
    runner.shell('cat /sys/class/thermal/thermal_zone0/temp'),
  ]);

  const mem = parseMem(memRes.stdout);
  const ramUsedMb = Math.max(0, mem.totalMb - mem.availMb);
  const ramUsedPercent = mem.totalMb > 0 ? Math.round((ramUsedMb / mem.totalMb) * 100) : 0;
  const storage = parseDfData(dfRes.stdout);

  return {
    ramTotalMb: mem.totalMb,
    ramAvailableMb: mem.availMb,
    ramUsedMb,
    ramUsedPercent,
    storageTotalGb: storage.totalGb,
    storageAvailableGb: storage.availGb,
    storageUsedPercent: storage.usedPercent,
    cpuLoad1m: parseLoadAvg(loadRes.stdout),
    cpuTempC: parseThermalC(tempRes.stdout),
  };
}

export async function readAccessAudit(runner: AdbRunner): Promise<TvAccessAudit> {
  const [usbRes, wifiRes, portRes, keysRes] = await Promise.all([
    runner.shell('settings get global adb_enabled'),
    runner.shell('settings get global adb_wifi_enabled'),
    runner.shell('getprop service.adb.tcp.port'),
    runner.shell('cat /data/misc/adb/adb_keys 2>/dev/null'),
  ]);

  const usbDebuggingEnabled = usbRes.stdout.trim() === '1';
  const wirelessDebuggingEnabled = wifiRes.stdout.trim() === '1';
  const parsedPort = Number(portRes.stdout.trim());
  const tcpPort = Number.isInteger(parsedPort) && parsedPort > 0 ? parsedPort : null;

  const authorizedHosts: string[] = [];
  for (const line of keysRes.stdout.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const parts = trimmed.split(/\s+/);
    authorizedHosts.push(parts.length >= 2 ? parts.slice(1).join(' ') : 'unknown-key');
  }

  return {
    usbDebuggingEnabled,
    wirelessDebuggingEnabled,
    tcpPort,
    authorizedHosts,
    networkExposed: wirelessDebuggingEnabled || tcpPort !== null,
  };
}

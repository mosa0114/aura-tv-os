import net from 'node:net';
import os from 'node:os';
import type { AdbRunner } from './runner.js';

export type MdnsServiceType = '_adb-tls-connect._tcp' | '_adb-tls-pairing._tcp';

export interface MdnsEndpoint {
  serviceName: string;
  serviceType: MdnsServiceType;
  host: string;
  port: number;
}

const IPV4_REGEX = /^(?:\d{1,3}\.){3}\d{1,3}$/;
const SAFE_HOST_REGEX = /^[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$/;
const PAIR_CODE_REGEX = /^\d{4,8}$/;

export function isIpv4(host: string): boolean {
  if (!IPV4_REGEX.test(host)) return false;
  return host.split('.').every((octet) => {
    const n = Number(octet);
    return n >= 0 && n <= 255;
  });
}

export function validateAdbTarget(raw: string, requirePort = false): string {
  const target = raw.trim();
  if (!target || target.startsWith('-')) {
    throw new Error(`Invalid ADB target "${raw}"`);
  }
  const colonIdx = target.lastIndexOf(':');
  let host = target;
  let port = 5555;
  if (colonIdx >= 0) {
    host = target.slice(0, colonIdx);
    const portStr = target.slice(colonIdx + 1);
    if (!/^\d{1,5}$/.test(portStr)) {
      throw new Error(`Invalid ADB port in target "${raw}"`);
    }
    port = Number(portStr);
    if (port < 1 || port > 65535) {
      throw new Error(`Invalid ADB port range in target "${raw}"`);
    }
  } else if (requirePort) {
    throw new Error(`Invalid ADB pairing target "${raw}": explicit host:port is required`);
  }

  if (!host || host.startsWith('-') || (!isIpv4(host) && !SAFE_HOST_REGEX.test(host))) {
    throw new Error(`Invalid ADB host in target "${raw}"`);
  }
  return `${host}:${port}`;
}

export function validatePairCode(raw: string): string {
  const code = raw.trim();
  if (!PAIR_CODE_REGEX.test(code)) {
    throw new Error(`Invalid wireless pairing code "${raw}" (expected 4-8 digits)`);
  }
  return code;
}

export function parseMdnsServices(output: string): MdnsEndpoint[] {
  const results: MdnsEndpoint[] = [];
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('List of')) continue;
    // ADB 34+ OpenScreen uses tab-delimited columns where service names can contain spaces
    const tabParts = line.split(/\t+/).map((p) => p.trim()).filter(Boolean);
    const parts = tabParts.length >= 3 ? tabParts : line.split(/\s+/);
    if (parts.length < 3) continue;

    const serviceName = parts[0];
    const rawType = parts[1].replace(/\.local\.?$/i, '').replace(/\.$/, '');
    const addr = parts[2];

    if (rawType !== '_adb-tls-connect._tcp' && rawType !== '_adb-tls-pairing._tcp') {
      continue;
    }
    const lastColon = addr.lastIndexOf(':');
    if (lastColon <= 0) continue;
    const host = addr.slice(0, lastColon).replace(/^\[|\]$/g, '');
    const port = Number(addr.slice(lastColon + 1));
    if (!Number.isInteger(port) || port <= 0 || port > 65535) continue;
    results.push({ serviceName, serviceType: rawType, host, port });
  }
  return results;
}

export function selectConnectEndpoint(
  endpoints: MdnsEndpoint[],
  preferredHost?: string,
): MdnsEndpoint | null {
  const connectOnly = endpoints.filter((e) => e.serviceType === '_adb-tls-connect._tcp');
  if (connectOnly.length === 0) return null;

  if (preferredHost) {
    const exactIpv4 = connectOnly.find((e) => e.host === preferredHost && isIpv4(e.host));
    if (exactIpv4) return exactIpv4;
  }

  const ipv4 = connectOnly.find((e) => isIpv4(e.host));
  return ipv4 ?? null;
}

export async function connectDevice(runner: AdbRunner, target: string): Promise<string> {
  const normalized = validateAdbTarget(target, false);
  const res = await runner.exec(['connect', normalized], 15_000);
  const combined = `${res.stdout}\n${res.stderr}`;
  if (res.exitCode !== 0 || /failed|unable|refused|cannot/i.test(combined)) {
    throw new Error(`ADB connect failed for ${normalized}: ${combined.trim()}`);
  }
  return normalized;
}

export interface PairOptions {
  maxMdnsAttempts?: number;
  retryDelayMs?: number;
}

export async function pairAndConnectWireless(
  runner: AdbRunner,
  pairTarget: string,
  pairCode: string,
  options: PairOptions = {},
): Promise<string> {
  const safeTarget = validateAdbTarget(pairTarget, true);
  const safeCode = validatePairCode(pairCode);
  const pairHost = safeTarget.split(':')[0];

  const pairRes = await runner.exec(['pair', safeTarget, safeCode], 20_000);
  const pairOut = `${pairRes.stdout}\n${pairRes.stderr}`;
  if (pairRes.exitCode !== 0 || !/successfully paired/i.test(pairOut)) {
    throw new Error(`ADB wireless pairing failed: ${pairOut.trim()}`);
  }

  const maxAttempts = options.maxMdnsAttempts ?? 5;
  const retryDelayMs = options.retryDelayMs ?? 1000;
  let chosen: MdnsEndpoint | null = null;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const mdnsRes = await runner.exec(['mdns', 'services'], 10_000);
    if (mdnsRes.exitCode === 0) {
      const endpoints = parseMdnsServices(mdnsRes.stdout);
      chosen = selectConnectEndpoint(endpoints, pairHost);
      if (chosen) break;
    }
    if (attempt + 1 < maxAttempts && retryDelayMs > 0) {
      await new Promise((r) => setTimeout(r, retryDelayMs));
    }
  }

  if (!chosen) {
    throw new Error(
      'Paired successfully, but no IPv4 _adb-tls-connect._tcp service was discovered via adb mdns services. Enter the Wireless Debugging IP:port shown on your TV manually.',
    );
  }

  return connectDevice(runner, `${chosen.host}:${chosen.port}`);
}

export interface ConnectedDevice {
  serial: string;
  state: string;
}

export async function listConnectedDevices(runner: AdbRunner): Promise<ConnectedDevice[]> {
  const res = await runner.exec(['devices'], 10_000);
  if (res.exitCode !== 0) return [];
  const devices: ConnectedDevice[] = [];
  for (const line of res.stdout.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('List of devices')) continue;
    const [serial, state] = trimmed.split(/\s+/);
    if (serial && state) devices.push({ serial, state });
  }
  return devices;
}

function checkTcpPort(host: string, port: number, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
    socket.connect(port, host);
  });
}

export function detectLocalIpv4Subnets(): string[] {
  const subnets = new Set<string>();
  const ifaces = os.networkInterfaces();
  for (const entries of Object.values(ifaces)) {
    if (!entries) continue;
    for (const info of entries) {
      if (info.family === 'IPv4' && !info.internal) {
        const octets = info.address.split('.');
        if (octets.length === 4) {
          subnets.add(`${octets[0]}.${octets[1]}.${octets[2]}`);
        }
      }
    }
  }
  return [...subnets];
}

export async function scanLanPort5555(timeoutMs = 350): Promise<string[]> {
  const subnets = detectLocalIpv4Subnets();
  const candidates: string[] = [];
  for (const subnet of subnets) {
    for (let i = 1; i <= 254; i++) {
      candidates.push(`${subnet}.${i}`);
    }
  }

  const found: string[] = [];
  const batchSize = 48;
  for (let i = 0; i < candidates.length; i += batchSize) {
    const batch = candidates.slice(i, i + batchSize);
    const checks = await Promise.all(
      batch.map(async (ip) => ((await checkTcpPort(ip, 5555, timeoutMs)) ? `${ip}:5555` : null)),
    );
    for (const hit of checks) {
      if (hit) found.push(hit);
    }
  }
  return found;
}

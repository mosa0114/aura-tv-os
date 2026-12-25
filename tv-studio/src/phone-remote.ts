import crypto from 'node:crypto';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { AdbRunner } from '../../tv-engine/src/adb/runner.js';

const PUBLIC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public');

/** Strictly allowlisted Android TV remote keycodes — ZERO arbitrary shell commands. */
export const ALLOWED_REMOTE_KEYS: Readonly<Record<string, number>> = {
  UP: 19,
  DOWN: 20,
  LEFT: 21,
  RIGHT: 22,
  OK: 23,
  BACK: 4,
  HOME: 3,
  MENU: 82,
  PLAY_PAUSE: 85,
  REWIND: 89,
  FAST_FORWARD: 90,
  VOL_UP: 24,
  VOL_DOWN: 25,
  MUTE: 164,
  POWER: 26,
  DEL: 67,
};

const SAFE_TEXT_REGEX = /^[A-Za-z0-9 .,?!@#_:/\-+=()]+$/;
// Allow '&' for standard YouTube/query URLs (?v=...&t=...&list=...), while blocking quotes/control/shell breakers
const UNSAFE_URL_CHARS = /[\x00-\x1f\x7f\s'"`$;|<>\\(){}[\]]/;
const VIRTUAL_IFACE_REGEX = /(vethernet|docker|vbox|vmware|vmnet|tailscale|wireguard|wg\d|utun|br-|wsl|hyper-v|loopback)/i;

export function sanitizeUrlForTvCast(raw: string): string {
  if (typeof raw !== 'string') {
    throw new Error('URL must be a string');
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1024) {
    throw new Error('URL must be 1..1024 characters');
  }
  if (UNSAFE_URL_CHARS.test(trimmed)) {
    throw new Error('URL contains unsafe characters');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Invalid URL format');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs are allowed for TV casting');
  }
  const normalized = parsed.toString();
  if (UNSAFE_URL_CHARS.test(normalized)) {
    throw new Error('Normalized URL contains unsafe characters');
  }
  return normalized;
}

export function buildSafeInputTextCommand(raw: string): string {
  if (typeof raw !== 'string') {
    throw new Error('Text must be a string');
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 160 || !SAFE_TEXT_REGEX.test(trimmed)) {
    throw new Error('Text contains unsupported or unsafe characters (ASCII letters, numbers, and basic punctuation only)');
  }
  const encoded = trimmed.replace(/ /g, '%s');
  return `input text '${encoded}'`;
}

export function detectPrimaryLanIpv4(): string {
  const ifaces = os.networkInterfaces();
  const preferred: string[] = [];
  const fallback: string[] = [];

  for (const [name, entries] of Object.entries(ifaces)) {
    if (!entries || VIRTUAL_IFACE_REGEX.test(name)) continue;
    for (const info of entries) {
      if (info.family === 'IPv4' && !info.internal && !info.address.startsWith('169.254.')) {
        if (info.address.startsWith('192.168.') || info.address.startsWith('10.')) {
          preferred.push(info.address);
        } else {
          fallback.push(info.address);
        }
      }
    }
  }
  return preferred[0] ?? fallback[0] ?? '127.0.0.1';
}

function timingSafeEquals(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

export interface PhoneRemoteHandle {
  host: string;
  lanIp: string;
  port: number;
  pin: string;
  url: string;
  close: () => Promise<void>;
}

export function createPhoneRemoteBridge(deps: {
  getRunner: () => Promise<AdbRunner>;
  bindHost?: string;
  maxFailedAttempts?: number;
  lockoutMs?: number;
}) {
  const app = express();
  const pin = String(crypto.randomInt(100000, 1000000));
  const maxFailedAttempts = deps.maxFailedAttempts ?? 5;
  const lockoutMs = deps.lockoutMs ?? 60_000;

  // Per-IP + global brute-force protection for the 6-digit PIN
  const failuresByIp = new Map<string, { count: number; lockedUntil: number }>();
  let globalFailures = 0;
  let globalLockedUntil = 0;

  app.use(express.json({ limit: '32kb' }));
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'; frame-ancestors 'none'",
    );
    next();
  });

  app.get('/', (_req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, 'remote.html'));
  });
  app.get('/remote.css', (_req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, 'remote.css'));
  });
  app.get('/remote.js', (_req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, 'remote.js'));
  });

  app.use('/remote-api', (req, res, next) => {
    const now = Date.now();
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const ipState = failuresByIp.get(ip) ?? { count: 0, lockedUntil: 0 };

    if (now < globalLockedUntil || now < ipState.lockedUntil) {
      res.status(429).json({ error: 'Too many failed PIN attempts. Remote locked temporarily.' });
      return;
    }

    const provided = typeof req.headers['x-remote-pin'] === 'string' ? req.headers['x-remote-pin'].trim() : '';
    if (!provided || !timingSafeEquals(provided, pin)) {
      ipState.count += 1;
      globalFailures += 1;
      if (ipState.count >= maxFailedAttempts) {
        ipState.lockedUntil = now + lockoutMs;
        ipState.count = 0;
      }
      if (globalFailures >= maxFailedAttempts * 2) {
        globalLockedUntil = now + lockoutMs;
        globalFailures = 0;
      }
      failuresByIp.set(ip, ipState);
      res.status(403).json({ error: 'Invalid or missing 6-digit Remote PIN' });
      return;
    }

    // Reset failure counter on valid PIN
    failuresByIp.delete(ip);
    next();
  });

  app.post('/remote-api/key', async (req, res) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as { key?: unknown };
      const key = typeof body.key === 'string' ? body.key.toUpperCase() : '';
      const code = ALLOWED_REMOTE_KEYS[key];
      if (code === undefined) {
        res.status(400).json({ error: `Unsupported remote key: ${String(body.key)}` });
        return;
      }
      const runner = await deps.getRunner();
      await runner.shell(`input keyevent ${code}`);
      res.json({ ok: true, key, code });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/remote-api/text', async (req, res) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as { text?: unknown };
      const cmd = buildSafeInputTextCommand(typeof body.text === 'string' ? body.text : '');
      const runner = await deps.getRunner();
      await runner.shell(cmd);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/remote-api/cast-url', async (req, res) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as { url?: unknown };
      const safeUrl = sanitizeUrlForTvCast(typeof body.url === 'string' ? body.url : '');
      const runner = await deps.getRunner();
      await runner.shell(`am start -a android.intent.action.VIEW -d '${safeUrl}'`);
      res.json({ ok: true, url: safeUrl });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  const start = (port = 4178): Promise<PhoneRemoteHandle> =>
    new Promise((resolve, reject) => {
      const server = http.createServer(app);
      const bindHost = deps.bindHost ?? '0.0.0.0';
      const lanIp = bindHost === '127.0.0.1' ? '127.0.0.1' : detectPrimaryLanIpv4();
      server.on('error', reject);
      server.listen(port, bindHost, () => {
        const addr = server.address();
        const actualPort = typeof addr === 'object' && addr ? addr.port : port;
        const url = `http://${lanIp}:${actualPort}/#pin=${pin}`;
        resolve({
          host: bindHost,
          lanIp,
          port: actualPort,
          pin,
          url,
          close: () =>
            new Promise<void>((resClose, rejClose) => {
              server.close((e) => (e ? rejClose(e) : resClose()));
              server.closeAllConnections();
            }),
        });
      });
    });

  return { app, pin, start };
}

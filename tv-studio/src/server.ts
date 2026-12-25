import express, { type Express } from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { createLocalSecurityMiddleware, generateSessionToken } from './security.js';
import { bootstrapAdb, ExecAdbRunner } from '../../tv-engine/src/adb/runner.js';
import {
  connectDevice,
  pairAndConnectWireless,
  parseMdnsServices,
  scanLanPort5555,
} from '../../tv-engine/src/adb/discovery.js';
import { loadCatalogManifest } from '../../tv-engine/src/catalog/apk-verifier.js';
import { probeDevice } from '../../tv-engine/src/probe/tv-probe.js';
import { readAccessAudit, readTvVitals } from '../../tv-engine/src/probe/vitals.js';
import { executeRestore } from '../../tv-engine/src/safety/baseline-store.js';
import {
  assertValidDnsProvider,
  assertValidTier,
  runTransform,
  verifyPostReboot,
  type AdblockDnsProvider,
  type SpeedTier,
} from '../../tv-engine/src/optimizer/transform-engine.js';
import {
  createPhoneRemoteBridge,
  type PhoneRemoteHandle,
} from './phone-remote.js';
import {
  connectRemoteV2,
  generateQrSvg,
  loadOrCreateClientIdentity,
  startRemoteV2Pairing,
  type PendingPairingSession,
  type RemoteV2Session,
} from './atv-remote-v2.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PUBLIC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public');
const TOOLS_DIR = path.join(REPO_ROOT, '.tools');
const BACKUPS_DIR = path.join(REPO_ROOT, 'backups');
const CACHE_DIR = path.join(REPO_ROOT, '.cache', 'apks');
const REMOTE_CERTS_DIR = path.join(REPO_ROOT, '.cache', 'remote-certs');

export interface StudioHandle {
  host: '127.0.0.1';
  port: number;
  url: string;
  token: string;
  close: () => Promise<void>;
}

export function createStudioServer() {
  const app: Express = express();
  const token = generateSessionToken();
  let boundPort = 4177;
  let activeMutationOp: string | null = null;
  let activePhoneRemote: { handle: PhoneRemoteHandle; target: string; mode: 'adb' | 'v2'; v2?: RemoteV2Session } | null = null;
  let pendingV2Pair: PendingPairingSession | null = null;

  async function withMutationLock<T>(opName: string, res: express.Response, fn: () => Promise<T>): Promise<void> {
    if (activeMutationOp) {
      res.status(409).json({ error: `Another ADB operation is already in progress (${activeMutationOp}). Please wait.` });
      return;
    }
    activeMutationOp = opName;
    try {
      await fn();
    } finally {
      activeMutationOp = null;
    }
  }

  const logHistory: string[] = [];
  const pushLog = (line: string) => {
    const stamped = `[${new Date().toLocaleTimeString()}] ${line}`;
    logHistory.push(stamped);
    if (logHistory.length > 300) logHistory.shift();
  };

  app.use(express.json({ limit: '256kb' }));

  // Serve static frontend on 127.0.0.1 with Host validation
  app.use((req, res, next) => {
    const expectedHost = `127.0.0.1:${boundPort}`;
    if ((req.headers.host ?? '').trim().toLowerCase() !== expectedHost) {
      res.status(403).send('Forbidden: invalid Host header');
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'",
    );
    next();
  });
  app.use(express.static(PUBLIC_DIR));

  // Protect ALL /api/* routes with Host + Origin + X-Aura-Token
  app.use('/api', createLocalSecurityMiddleware(() => boundPort, token));

  app.get('/api/catalog', async (_req, res) => {
    try {
      const entries = await loadCatalogManifest();
      res.json({ entries });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/logs', (_req, res) => {
    res.json({ logs: logHistory });
  });

  app.post('/api/discover', async (_req, res) => {
    try {
      pushLog('Bootstrapping ADB and scanning LAN + mDNS services...');
      const adbPath = await bootstrapAdb(TOOLS_DIR);
      const runner = new ExecAdbRunner(adbPath);
      const [mdnsRes, port5555] = await Promise.all([
        runner.exec(['mdns', 'services'], 8_000),
        scanLanPort5555(300),
      ]);
      const mdns = parseMdnsServices(mdnsRes.stdout);
      res.json({ mdns, port5555 });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/pair', async (req, res) => {
    await withMutationLock('pair', res, async () => {
      try {
        const { pairTarget, pairCode } = req.body as { pairTarget?: string; pairCode?: string };
        if (!pairTarget || !pairCode) {
          res.status(400).json({ error: 'pairTarget and pairCode are required' });
          return;
        }
        const adbPath = await bootstrapAdb(TOOLS_DIR);
        const connected = await pairAndConnectWireless(new ExecAdbRunner(adbPath), pairTarget.trim(), pairCode.trim());
        pushLog(`Paired & connected to ${connected}`);
        res.json({ target: connected });
      } catch (err) {
        res.status(400).json({ error: (err as Error).message });
      }
    });
  });

  app.post('/api/probe', async (req, res) => {
    try {
      const { target } = req.body as { target?: string };
      if (!target) {
        res.status(400).json({ error: 'target IP[:port] is required' });
        return;
      }
      const adbPath = await bootstrapAdb(TOOLS_DIR);
      const serial = await connectDevice(new ExecAdbRunner(adbPath), target.trim());
      const devRunner = new ExecAdbRunner(adbPath, serial);
      const [report, vitals, accessAudit] = await Promise.all([
        probeDevice(devRunner),
        readTvVitals(devRunner),
        readAccessAudit(devRunner),
      ]);
      pushLog(`Probed ${report.manufacturer} ${report.model} (ID: ${report.deviceId}, RAM: ${vitals.ramUsedPercent}%, Storage: ${vitals.storageUsedPercent}%)`);
      res.json({ serial, report, vitals, accessAudit });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/transform', async (req, res) => {
    await withMutationLock('transform', res, async () => {
      try {
        const { target, tier, adblockDns, launcherId, extraAppIds, moderateOptInPackages, dryRun } = req.body as {
          target?: string;
          tier?: SpeedTier;
          adblockDns?: AdblockDnsProvider;
          launcherId?: string;
          extraAppIds?: string[];
          moderateOptInPackages?: string[];
          dryRun?: boolean;
        };
        if (!target) {
          res.status(400).json({ error: 'target IP[:port] is required' });
          return;
        }
        const validatedTier = assertValidTier(tier ?? 'balanced');
        const validatedDns = assertValidDnsProvider(adblockDns ?? 'none');
        const catalog = await loadCatalogManifest();
        const launcherEntry = launcherId
          ? catalog.find((e) => e.id === launcherId && e.kind === 'launcher')
          : catalog.find((e) => e.kind === 'launcher' && e.defaultSelected);
        if (!launcherEntry) {
          res.status(400).json({ error: `Launcher not found in pinned catalog: ${launcherId ?? 'default'}` });
          return;
        }
        const extraIds = new Set(Array.isArray(extraAppIds) ? extraAppIds : []);
        const extraApps = catalog.filter((e) => e.kind === 'app' && extraIds.has(e.id));

        const adbPath = await bootstrapAdb(TOOLS_DIR);
        const serial = await connectDevice(new ExecAdbRunner(adbPath), target.trim());
        const result = await runTransform(new ExecAdbRunner(adbPath, serial), {
          tier: validatedTier,
          adblockDns: validatedDns,
          launcherEntry,
          extraApps,
          moderateOptInPackages: Array.isArray(moderateOptInPackages) ? moderateOptInPackages : [],
          dryRun: Boolean(dryRun),
          backupsRoot: BACKUPS_DIR,
          cacheDir: CACHE_DIR,
          onLog: pushLog,
        });
        res.json(result);
      } catch (err) {
        pushLog(`[ERROR] ${(err as Error).message}`);
        res.status(400).json({ error: (err as Error).message });
      }
    });
  });

  app.post('/api/verify-reboot', async (req, res) => {
    await withMutationLock('verify-reboot', res, async () => {
      try {
        const { target, launcherPackageName, deviceId } = req.body as {
          target?: string;
          launcherPackageName?: string;
          deviceId?: string;
        };
        if (!target || !launcherPackageName || !deviceId) {
          res.status(400).json({ error: 'target, launcherPackageName, and deviceId are required' });
          return;
        }
        const adbPath = await bootstrapAdb(TOOLS_DIR);
        const serial = await connectDevice(new ExecAdbRunner(adbPath), target.trim());
        const out = await verifyPostReboot(
          new ExecAdbRunner(adbPath, serial),
          launcherPackageName,
          BACKUPS_DIR,
          deviceId,
          pushLog,
        );
        res.json(out);
      } catch (err) {
        res.status(400).json({ error: (err as Error).message });
      }
    });
  });

  app.post('/api/phone-remote/pair-v2-start', async (req, res) => {
    try {
      const { host } = req.body as { host?: string };
      const cleanHost = (host ?? '').trim().split(':')[0];
      if (!cleanHost) {
        res.status(400).json({ error: 'TV IP address is required for Zero-ADB Remote v2 pairing' });
        return;
      }
      if (pendingV2Pair) {
        pendingV2Pair.cancel();
        pendingV2Pair = null;
      }
      const identity = await loadOrCreateClientIdentity(REMOTE_CERTS_DIR, cleanHost);
      pendingV2Pair = await startRemoteV2Pairing(cleanHost, identity);
      pushLog(`Zero-ADB Remote v2 pairing started with ${cleanHost}: check 6-char hex code on TV screen.`);
      res.json({ ok: true, host: cleanHost });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/phone-remote/pair-v2-confirm', async (req, res) => {
    try {
      const { code } = req.body as { code?: string };
      if (!pendingV2Pair || !code) {
        res.status(400).json({ error: 'No active Remote v2 pairing session or missing 6-char code' });
        return;
      }
      const host = pendingV2Pair.host;
      await pendingV2Pair.submitCode(code.trim());
      pendingV2Pair = null;
      pushLog(`Zero-ADB Remote v2 paired permanently with ${host}!`);
      res.json({ ok: true, host });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/phone-remote/start', async (req, res) => {
    try {
      const { target, mode } = req.body as { target?: string; mode?: 'adb' | 'v2' };
      if (!target) {
        res.status(400).json({ error: 'TV target IP[:port] is required to start Phone Remote' });
        return;
      }
      if (activePhoneRemote) {
        activePhoneRemote.v2?.close();
        await activePhoneRemote.handle.close();
        activePhoneRemote = null;
      }

      const chosenMode = mode === 'v2' ? 'v2' : 'adb';
      let v2Session: RemoteV2Session | undefined;
      let targetLabel = target.trim();

      let bridge;
      if (chosenMode === 'v2') {
        const cleanHost = targetLabel.split(':')[0];
        const identity = await loadOrCreateClientIdentity(REMOTE_CERTS_DIR, cleanHost);
        v2Session = await connectRemoteV2(cleanHost, identity);
        targetLabel = `${cleanHost} (Protocol v2 — Zero ADB)`;
        bridge = createPhoneRemoteBridge({
          getRunner: async () => ({
            exec: async () => ({ stdout: '', stderr: '', exitCode: 0 }),
            shell: async (cmd: string) => {
              const keyMatch = /^input keyevent (\d+)$/.exec(cmd);
              if (keyMatch && v2Session) {
                v2Session.sendKey(Number(keyMatch[1]));
                return { stdout: '', stderr: '', exitCode: 0 };
              }
              const viewMatch = /^am start -a android\.intent\.action\.VIEW -d '([^']+)'$/.exec(cmd);
              if (viewMatch && v2Session) {
                v2Session.sendAppLink(viewMatch[1]);
                return { stdout: '', stderr: '', exitCode: 0 };
              }
              throw new Error('Keyboard input in Zero-ADB mode uses URL cast or ADB mode');
            },
          }),
        });
      } else {
        const adbPath = await bootstrapAdb(TOOLS_DIR);
        const serial = await connectDevice(new ExecAdbRunner(adbPath), targetLabel);
        targetLabel = serial;
        bridge = createPhoneRemoteBridge({
          getRunner: async () => new ExecAdbRunner(adbPath, serial),
        });
      }

      const handle = await bridge.start(4178);
      const qrSvg = await generateQrSvg(handle.url);
      activePhoneRemote = { handle, target: targetLabel, mode: chosenMode, v2: v2Session };
      pushLog(`Phone Remote Bridge (${chosenMode}) started at ${handle.url} (PIN: ${handle.pin})`);
      res.json({ running: true, mode: chosenMode, url: handle.url, pin: handle.pin, target: targetLabel, qrSvg });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/phone-remote/stop', async (_req, res) => {
    if (activePhoneRemote) {
      activePhoneRemote.v2?.close();
      await activePhoneRemote.handle.close();
      activePhoneRemote = null;
      pushLog('Phone Remote Bridge stopped.');
    }
    res.json({ running: false });
  });

  app.post('/api/restore', async (req, res) => {
    await withMutationLock('restore', res, async () => {
      try {
        const { target, deviceId, dryRun } = req.body as {
          target?: string;
          deviceId?: string;
          dryRun?: boolean;
        };
        if (!target || !deviceId) {
          res.status(400).json({ error: 'target and deviceId are required' });
          return;
        }
        const adbPath = await bootstrapAdb(TOOLS_DIR);
        const serial = await connectDevice(new ExecAdbRunner(adbPath), target.trim());
        const out = await executeRestore(
          new ExecAdbRunner(adbPath, serial),
          BACKUPS_DIR,
          deviceId,
          Boolean(dryRun),
          pushLog,
        );
        res.json(out);
      } catch (err) {
        res.status(400).json({ error: (err as Error).message });
      }
    });
  });

  app.post('/api/phone-remote/pair-v2-start', async (req, res) => {
    try {
      const { host } = req.body as { host?: string };
      const cleanHost = (host ?? '').trim().split(':')[0];
      if (!cleanHost) {
        res.status(400).json({ error: 'TV IP address is required for Zero-ADB Remote v2 pairing' });
        return;
      }
      if (pendingV2Pair) {
        pendingV2Pair.cancel();
        pendingV2Pair = null;
      }
      const identity = await loadOrCreateClientIdentity(REMOTE_CERTS_DIR, cleanHost);
      pendingV2Pair = await startRemoteV2Pairing(cleanHost, identity);
      pushLog(`Zero-ADB Remote v2 pairing started with ${cleanHost}: check 6-char hex code on TV screen.`);
      res.json({ ok: true, host: cleanHost });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/phone-remote/pair-v2-confirm', async (req, res) => {
    try {
      const { code } = req.body as { code?: string };
      if (!pendingV2Pair || !code) {
        res.status(400).json({ error: 'No active Remote v2 pairing session or missing 6-char code' });
        return;
      }
      const host = pendingV2Pair.host;
      await pendingV2Pair.submitCode(code.trim());
      pendingV2Pair = null;
      pushLog(`Zero-ADB Remote v2 paired permanently with ${host}!`);
      res.json({ ok: true, host });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/phone-remote/start', async (req, res) => {
    try {
      const { target, mode } = req.body as { target?: string; mode?: 'adb' | 'v2' };
      if (!target) {
        res.status(400).json({ error: 'TV target IP[:port] is required to start Phone Remote' });
        return;
      }
      if (activePhoneRemote) {
        activePhoneRemote.v2?.close();
        await activePhoneRemote.handle.close();
        activePhoneRemote = null;
      }

      const chosenMode = mode === 'v2' ? 'v2' : 'adb';
      let v2Session: RemoteV2Session | undefined;
      let targetLabel = target.trim();

      let bridge;
      if (chosenMode === 'v2') {
        const cleanHost = targetLabel.split(':')[0];
        const identity = await loadOrCreateClientIdentity(REMOTE_CERTS_DIR, cleanHost);
        v2Session = await connectRemoteV2(cleanHost, identity);
        targetLabel = `${cleanHost} (Protocol v2 — Zero ADB)`;
        bridge = createPhoneRemoteBridge({
          getRunner: async () => ({
            exec: async () => ({ stdout: '', stderr: '', exitCode: 0 }),
            shell: async (cmd: string) => {
              const keyMatch = /^input keyevent (\d+)$/.exec(cmd);
              if (keyMatch && v2Session) {
                v2Session.sendKey(Number(keyMatch[1]));
                return { stdout: '', stderr: '', exitCode: 0 };
              }
              const viewMatch = /^am start -a android\.intent\.action\.VIEW -d '([^']+)'$/.exec(cmd);
              if (viewMatch && v2Session) {
                v2Session.sendAppLink(viewMatch[1]);
                return { stdout: '', stderr: '', exitCode: 0 };
              }
              throw new Error('Keyboard input in Zero-ADB mode uses URL cast or ADB mode');
            },
          }),
        });
      } else {
        const adbPath = await bootstrapAdb(TOOLS_DIR);
        const serial = await connectDevice(new ExecAdbRunner(adbPath), targetLabel);
        targetLabel = serial;
        bridge = createPhoneRemoteBridge({
          getRunner: async () => new ExecAdbRunner(adbPath, serial),
        });
      }

      const handle = await bridge.start(4178);
      const qrSvg = await generateQrSvg(handle.url);
      activePhoneRemote = { handle, target: targetLabel, mode: chosenMode, v2: v2Session };
      pushLog(`Phone Remote Bridge (${chosenMode}) started at ${handle.url} (PIN: ${handle.pin})`);
      res.json({ running: true, mode: chosenMode, url: handle.url, pin: handle.pin, target: targetLabel, qrSvg });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/phone-remote/stop', async (_req, res) => {
    if (activePhoneRemote) {
      activePhoneRemote.v2?.close();
      await activePhoneRemote.handle.close();
      activePhoneRemote = null;
      pushLog('Phone Remote Bridge stopped.');
    }
    res.json({ running: false });
  });

  const start = (port = 4177): Promise<StudioHandle> =>
    new Promise((resolve, reject) => {
      const server = http.createServer(app);
      server.on('error', reject);
      server.listen(port, '127.0.0.1', () => {
        const addr = server.address();
        boundPort = typeof addr === 'object' && addr ? addr.port : port;
        const url = `http://127.0.0.1:${boundPort}/#token=${token}`;
        resolve({
          host: '127.0.0.1',
          port: boundPort,
          url,
          token,
          close: () =>
            new Promise<void>((resClose, rejClose) =>
              server.close((e) => (e ? rejClose(e) : resClose())),
            ),
        });
      });
    });

  return { app, token, start };
}

function openInBrowser(url: string) {
  if (process.platform === 'win32') {
    execFile('cmd.exe', ['/c', 'start', '', url], { windowsHide: true });
  } else if (process.platform === 'darwin') {
    execFile('open', [url]);
  } else {
    execFile('xdg-open', [url]);
  }
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  const port = Number(process.env.AURATV_PORT ?? 4177);
  const srv = createStudioServer();
  srv.start(port).then((handle) => {
    console.log(`AuraTV Studio running securely on 127.0.0.1:${handle.port}`);
    console.log(`Open: ${handle.url}`);
    if (process.env.AURATV_OPEN_BROWSER === '1') {
      openInBrowser(handle.url);
    }
  });
}

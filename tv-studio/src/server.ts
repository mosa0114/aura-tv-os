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
import {
  AIRPLAY_RECEIVER_PACKAGES,
  GOOGLE_CAST_PACKAGE,
  KNOWN_MIRACAST_PACKAGES,
  probeDevice,
} from '../../tv-engine/src/probe/tv-probe.js';
import {
  AURA_EDITIONS,
  assertValidEdition,
  resolveEditionPlan,
} from '../../tv-engine/src/editions/editions.js';
import {
  applySafeFastForwardUpdate,
  checkForUpdates,
  loadUpdateSettings,
  readLocalVersionAndSha,
  saveUpdateSettings,
} from '../../tv-engine/src/updates/updater.js';
import { readAccessAudit, readTvVitals } from '../../tv-engine/src/probe/vitals.js';
import { executeRestore } from '../../tv-engine/src/safety/baseline-store.js';
import {
  assertValidDnsProvider,
  assertValidTier,
  runTransform,
  verifyPostReboot,
} from '../../tv-engine/src/optimizer/transform-engine.js';
import {
  createPhoneRemoteBridge,
  type PhoneRemoteHandle,
} from './phone-remote.js';
import {
  assertPrivateLanIpv4,
  connectRemoteV2,
  generateQrSvg,
  loadOrCreateClientIdentity,
  saveClientIdentity,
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
const UPDATE_SETTINGS_PATH = path.join(REPO_ROOT, '.cache', 'update-settings.json');

export interface StudioHandle {
  host: '127.0.0.1';
  port: number;
  url: string;
  token: string;
  close: () => Promise<void>;
}

function asTrimmedString(val: unknown): string {
  return typeof val === 'string' ? val.trim() : '';
}

export function createStudioServer() {
  const app: Express = express();
  const token = generateSessionToken();
  let boundPort = 4177;
  let activeMutationOp: string | null = null;
  let activeRemoteOp = false;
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

  async function withRemoteLock<T>(res: express.Response, fn: () => Promise<T>): Promise<void> {
    if (activeRemoteOp) {
      res.status(409).json({ error: 'Another Phone Remote transition is already in progress. Please wait.' });
      return;
    }
    activeRemoteOp = true;
    try {
      await fn();
    } finally {
      activeRemoteOp = false;
    }
  }

  const logHistory: string[] = [];
  const pushLog = (line: string) => {
    const stamped = `[${new Date().toLocaleTimeString()}] ${line}`;
    logHistory.push(stamped);
    if (logHistory.length > 300) logHistory.shift();
  };

  app.use(express.json({ limit: '256kb' }));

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

  app.use('/api', createLocalSecurityMiddleware(() => boundPort, token));

  app.get('/api/ping', (_req, res) => {
    res.json({ ok: true, bridgeVersion: '4.0.0', host: '127.0.0.1', port: boundPort });
  });

  app.get('/api/catalog', async (_req, res) => {
    try {
      const entries = await loadCatalogManifest();
      res.json({ entries });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/editions', (_req, res) => {
    res.json({ editions: AURA_EDITIONS });
  });

  app.get('/api/updates/settings', async (_req, res) => {
    try {
      const [settings, local] = await Promise.all([
        loadUpdateSettings(UPDATE_SETTINGS_PATH),
        readLocalVersionAndSha(REPO_ROOT),
      ]);
      res.json({ settings, currentVersion: local.version, localSha: local.sha });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/updates/settings', async (req, res) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const patch: { autoCheckOnStartup?: boolean; autoApplySafeUpdates?: boolean } = {};
      if (typeof body.autoCheckOnStartup === 'boolean') patch.autoCheckOnStartup = body.autoCheckOnStartup;
      if (typeof body.autoApplySafeUpdates === 'boolean') patch.autoApplySafeUpdates = body.autoApplySafeUpdates;
      const settings = await saveUpdateSettings(UPDATE_SETTINGS_PATH, patch);
      pushLog(
        `Update settings saved: autoCheck=${settings.autoCheckOnStartup}, autoApply=${settings.autoApplySafeUpdates}`,
      );
      res.json({ settings });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/updates/check', async (_req, res) => {
    try {
      const result = await checkForUpdates(REPO_ROOT, UPDATE_SETTINGS_PATH);
      pushLog(
        result.updateAvailable
          ? `[UPDATE] New version available on GitHub (${result.localSha} -> ${result.remoteSha}): ${result.remoteMessage}`
          : `[UPDATE] Up to date (${result.currentVersion} @ ${result.localSha}).`,
      );
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/updates/apply', async (_req, res) => {
    await withMutationLock('update', res, async () => {
      try {
        const result = await applySafeFastForwardUpdate(REPO_ROOT);
        pushLog(`[UPDATE] ${result.message}`);
        res.json(result);
      } catch (err) {
        res.status(400).json({ error: (err as Error).message });
      }
    });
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
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
        const pairTarget = asTrimmedString(body.pairTarget);
        const pairCode = asTrimmedString(body.pairCode);
        if (!pairTarget || !pairCode) {
          res.status(400).json({ error: 'pairTarget and pairCode are required' });
          return;
        }
        const adbPath = await bootstrapAdb(TOOLS_DIR);
        const connected = await pairAndConnectWireless(new ExecAdbRunner(adbPath), pairTarget, pairCode);
        pushLog(`Paired & connected to ${connected}`);
        res.json({ target: connected });
      } catch (err) {
        res.status(400).json({ error: (err as Error).message });
      }
    });
  });

  app.post('/api/probe', async (req, res) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const target = asTrimmedString(body.target);
      if (!target) {
        res.status(400).json({ error: 'target IP[:port] is required' });
        return;
      }
      const adbPath = await bootstrapAdb(TOOLS_DIR);
      const serial = await connectDevice(new ExecAdbRunner(adbPath), target);
      const devRunner = new ExecAdbRunner(adbPath, serial);
      const report = await probeDevice(devRunner);
      const [vitalsRes, auditRes] = await Promise.allSettled([
        readTvVitals(devRunner),
        readAccessAudit(devRunner),
      ]);
      const vitals = vitalsRes.status === 'fulfilled' ? vitalsRes.value : null;
      const accessAudit = auditRes.status === 'fulfilled' ? auditRes.value : null;
      pushLog(`Probed ${report.manufacturer} ${report.model} (ID: ${report.deviceId})`);
      res.json({ serial, report, vitals, accessAudit });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/transform', async (req, res) => {
    await withMutationLock('transform', res, async () => {
      try {
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
        const target = asTrimmedString(body.target);
        if (!target) {
          res.status(400).json({ error: 'target IP[:port] is required' });
          return;
        }
        const rawEdition = asTrimmedString(body.edition);
        const validatedEdition = rawEdition ? assertValidEdition(rawEdition) : undefined;
        const validatedTier = validatedEdition ? undefined : assertValidTier(body.tier ?? 'balanced');
        const validatedDns =
          body.adblockDns !== undefined && body.adblockDns !== ''
            ? assertValidDnsProvider(body.adblockDns)
            : validatedEdition
              ? undefined
              : 'none';
        const launcherId = asTrimmedString(body.launcherId) || undefined;
        const catalog = await loadCatalogManifest();
        if (launcherId && !catalog.find((e) => e.id === launcherId && e.kind === 'launcher')) {
          res.status(400).json({ error: `Launcher not found in pinned catalog: ${launcherId}` });
          return;
        }
        const extraIdsArr = Array.isArray(body.extraAppIds)
          ? body.extraAppIds.filter((v): v is string => typeof v === 'string')
          : [];
        const moderateOptInPackages = Array.isArray(body.moderateOptInPackages)
          ? body.moderateOptInPackages.filter((v): v is string => typeof v === 'string')
          : [];

        const adbPath = await bootstrapAdb(TOOLS_DIR);
        const serial = await connectDevice(new ExecAdbRunner(adbPath), target);
        const devRunner = new ExecAdbRunner(adbPath, serial);

        let result;
        if (validatedEdition) {
          const preProbe = await probeDevice(devRunner);
          const plan = resolveEditionPlan(validatedEdition, preProbe, catalog, {
            launcherId,
            adblockDns: validatedDns,
            includeMirroring: body.includeMirroring !== false,
            extraAppIds: extraIdsArr,
          });
          pushLog(
            `Resolved 1-click edition="${validatedEdition}" -> tier=${plan.tier}, dns=${plan.adblockDns}, mirroring=${plan.mirroringApp?.id ?? 'none'}, extras=[${plan.extraApps.map((a) => a.id).join(', ')}]`,
          );
          result = await runTransform(devRunner, {
            edition: validatedEdition,
            tier: plan.tier,
            adblockDns: plan.adblockDns,
            launcherEntry: plan.launcherEntry,
            extraApps: plan.extraApps,
            moderateOptInPackages,
            dryRun: Boolean(body.dryRun),
            backupsRoot: BACKUPS_DIR,
            cacheDir: CACHE_DIR,
            onLog: pushLog,
          });
        } else {
          const launcherEntry = launcherId
            ? catalog.find((e) => e.id === launcherId && e.kind === 'launcher')
            : catalog.find((e) => e.kind === 'launcher' && e.defaultSelected);
          if (!launcherEntry) {
            res.status(400).json({ error: `Launcher not found in pinned catalog: ${launcherId ?? 'default'}` });
            return;
          }
          const extraIds = new Set(extraIdsArr);
          const extraApps = catalog.filter((e) => e.kind === 'app' && extraIds.has(e.id));
          result = await runTransform(devRunner, {
            tier: validatedTier!,
            adblockDns: validatedDns ?? 'none',
            launcherEntry,
            extraApps,
            moderateOptInPackages,
            dryRun: Boolean(body.dryRun),
            backupsRoot: BACKUPS_DIR,
            cacheDir: CACHE_DIR,
            onLog: pushLog,
          });
        }
        res.json(result);
      } catch (err) {
        pushLog(`[ERROR] ${(err as Error).message}`);
        res.status(400).json({ error: (err as Error).message });
      }
    });
  });

  app.post('/api/mirror/launch', async (req, res) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const target = asTrimmedString(body.target);
      const kind = asTrimmedString(body.kind) || 'airplay';
      if (!target) {
        res.status(400).json({ error: 'target IP[:port] is required' });
        return;
      }
      const adbPath = await bootstrapAdb(TOOLS_DIR);
      const serial = await connectDevice(new ExecAdbRunner(adbPath), target);
      const devRunner = new ExecAdbRunner(adbPath, serial);
      const report = await probeDevice(devRunner);

      const allowedMirrorPkgs = new Set([...AIRPLAY_RECEIVER_PACKAGES, ...KNOWN_MIRACAST_PACKAGES]);
      const chosenPkg =
        kind === 'miracast'
          ? report.mirroring.miracastPackage
          : report.mirroring.airPlayReceiverPackage ?? report.mirroring.miracastPackage;

      if (!chosenPkg || !allowedMirrorPkgs.has(chosenPkg)) {
        res.status(404).json({
          error:
            kind === 'miracast'
              ? 'No built-in Miracast receiver found on this TV. Use Google Cast (Android) or CastBay/LiteCast (iPhone/DLNA).'
              : 'No AirPlay/DLNA receiver installed yet. Run 1-click install first to install CastBay or LiteCast automatically.',
        });
        return;
      }
      const launchRes = await devRunner.shell(
        `monkey -p ${chosenPkg} -c android.intent.category.LEANBACK_LAUNCHER 1`,
      );
      if (launchRes.exitCode !== 0) {
        await devRunner.shell(`monkey -p ${chosenPkg} -c android.intent.category.LAUNCHER 1`);
      }
      pushLog(`Launched screen mirroring receiver (${chosenPkg}) on TV.`);
      res.json({ ok: true, packageName: chosenPkg });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/mirror/fix-google-cast', async (req, res) => {
    await withMutationLock('fix-google-cast', res, async () => {
      try {
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
        const target = asTrimmedString(body.target);
        if (!target) {
          res.status(400).json({ error: 'target IP[:port] is required' });
          return;
        }
        const adbPath = await bootstrapAdb(TOOLS_DIR);
        const serial = await connectDevice(new ExecAdbRunner(adbPath), target);
        const devRunner = new ExecAdbRunner(adbPath, serial);
        const out = await devRunner.shell(`pm enable ${GOOGLE_CAST_PACKAGE}`);
        pushLog(`Re-enabled Android built-in Google Cast (${GOOGLE_CAST_PACKAGE}).`);
        res.json({ ok: out.exitCode === 0, stdout: out.stdout.trim() });
      } catch (err) {
        res.status(400).json({ error: (err as Error).message });
      }
    });
  });

  app.post('/api/verify-reboot', async (req, res) => {
    await withMutationLock('verify-reboot', res, async () => {
      try {
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
        const target = asTrimmedString(body.target);
        const launcherPackageName = asTrimmedString(body.launcherPackageName);
        const deviceId = asTrimmedString(body.deviceId);
        if (!target || !launcherPackageName || !deviceId) {
          res.status(400).json({ error: 'target, launcherPackageName, and deviceId are required' });
          return;
        }
        const adbPath = await bootstrapAdb(TOOLS_DIR);
        const serial = await connectDevice(new ExecAdbRunner(adbPath), target);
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

  app.post('/api/restore', async (req, res) => {
    await withMutationLock('restore', res, async () => {
      try {
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
        const target = asTrimmedString(body.target);
        const deviceId = asTrimmedString(body.deviceId);
        if (!target || !deviceId) {
          res.status(400).json({ error: 'target and deviceId are required' });
          return;
        }
        const adbPath = await bootstrapAdb(TOOLS_DIR);
        const serial = await connectDevice(new ExecAdbRunner(adbPath), target);
        const out = await executeRestore(
          new ExecAdbRunner(adbPath, serial),
          BACKUPS_DIR,
          deviceId,
          Boolean(body.dryRun),
          pushLog,
        );
        res.json(out);
      } catch (err) {
        res.status(400).json({ error: (err as Error).message });
      }
    });
  });

  // Single deduplicated, locked, LAN-IPv4-validated Phone Remote API suite
  app.post('/api/phone-remote/pair-v2-start', async (req, res) => {
    await withRemoteLock(res, async () => {
      try {
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
        const rawHost = asTrimmedString(body.host).split(':')[0];
        const cleanHost = assertPrivateLanIpv4(rawHost);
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
  });

  app.post('/api/phone-remote/pair-v2-confirm', async (req, res) => {
    await withRemoteLock(res, async () => {
      try {
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
        const code = asTrimmedString(body.code);
        if (!pendingV2Pair || !code) {
          res.status(400).json({ error: 'No active Remote v2 pairing session or missing 6-char code' });
          return;
        }
        const host = pendingV2Pair.host;
        const { pinnedServerFingerprint256 } = await pendingV2Pair.submitCode(code);
        pendingV2Pair = null;
        const identity = await loadOrCreateClientIdentity(REMOTE_CERTS_DIR, host);
        identity.pinnedServerFingerprint256 = pinnedServerFingerprint256;
        await saveClientIdentity(REMOTE_CERTS_DIR, host, identity);
        pushLog(`Zero-ADB Remote v2 paired & server certificate pinned for ${host}!`);
        res.json({ ok: true, host, pinnedServerFingerprint256 });
      } catch (err) {
        res.status(400).json({ error: (err as Error).message });
      }
    });
  });

  app.post('/api/phone-remote/start', async (req, res) => {
    await withRemoteLock(res, async () => {
      let v2Session: RemoteV2Session | undefined;
      let startedHandle: PhoneRemoteHandle | undefined;
      try {
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
        const targetRaw = asTrimmedString(body.target);
        if (!targetRaw) {
          res.status(400).json({ error: 'TV target IP[:port] is required to start Phone Remote' });
          return;
        }
        if (activePhoneRemote) {
          activePhoneRemote.v2?.close();
          await activePhoneRemote.handle.close();
          activePhoneRemote = null;
        }

        const chosenMode = body.mode === 'v2' ? 'v2' : 'adb';
        let targetLabel = targetRaw;

        let bridge;
        if (chosenMode === 'v2') {
          const cleanHost = assertPrivateLanIpv4(targetRaw.split(':')[0]);
          const identity = await loadOrCreateClientIdentity(REMOTE_CERTS_DIR, cleanHost);
          v2Session = await connectRemoteV2(cleanHost, identity);
          targetLabel = `${cleanHost} (Protocol v2 — Zero ADB)`;
          const activeV2 = v2Session;
          bridge = createPhoneRemoteBridge({
            getRunner: async () => ({
              exec: async () => ({ stdout: '', stderr: '', exitCode: 0 }),
              shell: async (cmd: string) => {
                const keyMatch = /^input keyevent (\d+)$/.exec(cmd);
                if (keyMatch) {
                  activeV2.sendKey(Number(keyMatch[1]));
                  return { stdout: '', stderr: '', exitCode: 0 };
                }
                const viewMatch = /^am start -a android\.intent\.action\.VIEW -d '([^']+)'$/.exec(cmd);
                if (viewMatch) {
                  activeV2.sendAppLink(viewMatch[1]);
                  return { stdout: '', stderr: '', exitCode: 0 };
                }
                throw new Error('Keyboard input in Zero-ADB mode uses URL cast or ADB mode');
              },
            }),
          });
        } else {
          const adbPath = await bootstrapAdb(TOOLS_DIR);
          const serial = await connectDevice(new ExecAdbRunner(adbPath), targetRaw);
          targetLabel = serial;
          bridge = createPhoneRemoteBridge({
            getRunner: async () => new ExecAdbRunner(adbPath, serial),
          });
        }

        startedHandle = await bridge.start(4178);
        const qrSvg = await generateQrSvg(startedHandle.url);
        activePhoneRemote = { handle: startedHandle, target: targetLabel, mode: chosenMode, v2: v2Session };
        pushLog(`Phone Remote Bridge (${chosenMode}) started at ${startedHandle.url} (PIN: ${startedHandle.pin})`);
        res.json({ running: true, mode: chosenMode, url: startedHandle.url, pin: startedHandle.pin, target: targetLabel, qrSvg });
      } catch (err) {
        v2Session?.close();
        if (startedHandle) await startedHandle.close().catch(() => {});
        res.status(400).json({ error: (err as Error).message });
      }
    });
  });

  app.post('/api/phone-remote/stop', async (_req, res) => {
    await withRemoteLock(res, async () => {
      if (activePhoneRemote) {
        activePhoneRemote.v2?.close();
        await activePhoneRemote.handle.close();
        activePhoneRemote = null;
        pushLog('Phone Remote Bridge stopped.');
      }
      res.json({ running: false });
    });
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
          close: async () => {
            if (pendingV2Pair) {
              pendingV2Pair.cancel();
              pendingV2Pair = null;
            }
            if (activePhoneRemote) {
              activePhoneRemote.v2?.close();
              await activePhoneRemote.handle.close().catch(() => {});
              activePhoneRemote = null;
            }
            await new Promise<void>((resClose, rejClose) => {
              server.close((e) => (e ? rejClose(e) : resClose()));
              server.closeAllConnections();
            });
          },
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
    const webUrl = `https://mosa0114.github.io/aura-tv-os/#bridge=${encodeURIComponent(`http://127.0.0.1:${handle.port}`)}&token=${handle.token}`;
    console.log(`AuraTV Bridge running securely on 127.0.0.1:${handle.port}`);
    console.log(`Web Platform (Direct Probe & Install): ${webUrl}`);
    console.log(`Local Fallback: ${handle.url}`);
    if (process.env.AURATV_OPEN_WEB === '1') {
      openInBrowser(webUrl);
    } else if (process.env.AURATV_OPEN_BROWSER === '1') {
      openInBrowser(handle.url);
    }
  });
}

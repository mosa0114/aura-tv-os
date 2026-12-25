import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bootstrapAdb, ExecAdbRunner } from '../adb/runner.js';
import { connectDevice, pairAndConnectWireless, scanLanPort5555 } from '../adb/discovery.js';
import { loadCatalogManifest } from '../catalog/apk-verifier.js';
import { probeDevice } from '../probe/tv-probe.js';
import { executeRestore } from '../safety/baseline-store.js';
import {
  assertValidDnsProvider,
  assertValidTier,
  runTransform,
  verifyPostReboot,
} from '../optimizer/transform-engine.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const TOOLS_DIR = path.join(REPO_ROOT, '.tools');
const BACKUPS_DIR = path.join(REPO_ROOT, 'backups');
const CACHE_DIR = path.join(REPO_ROOT, '.cache', 'apks');

function getArg(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx >= 0 && idx + 1 < args.length) return args[idx + 1];
  return undefined;
}

function hasFlag(args: string[], flag: string): boolean {
  return args.includes(flag);
}

async function main() {
  const args = process.argv.slice(2);
  const cmd = args[0];

  if (!cmd || cmd === '--help' || cmd === '-h') {
    console.log(`AuraTV CLI
Usage:
  npm run cli -- scan
  npm run cli -- pair --target <IP:PAIR_PORT> --code <6_DIGIT_CODE>
  npm run cli -- probe --target <IP[:PORT]>
  npm run cli -- transform --target <IP[:PORT]> [--tier light|balanced|max] [--launcher <id>] [--apps <id1,id2>] [--moderate <pkg1,pkg2>] [--dry-run]
  npm run cli -- verify-reboot --target <IP[:PORT]> --launcher-pkg <pkg> --device-id <serial>
  npm run cli -- restore --target <IP[:PORT]> --device-id <serial> [--dry-run]`);
    return;
  }

  if (cmd === 'scan') {
    console.log('Scanning local IPv4 subnets for ADB port 5555...');
    const hits = await scanLanPort5555();
    console.log(JSON.stringify({ port5555Devices: hits }, null, 2));
    return;
  }

  const adbPath = await bootstrapAdb(TOOLS_DIR);
  const baseRunner = new ExecAdbRunner(adbPath);

  if (cmd === 'pair') {
    const target = getArg(args, '--target');
    const code = getArg(args, '--code');
    if (!target || !code) throw new Error('pair requires --target <IP:PAIR_PORT> --code <CODE>');
    const connected = await pairAndConnectWireless(baseRunner, target, code);
    console.log(`Paired and connected to ${connected}`);
    return;
  }

  const target = getArg(args, '--target');
  if (!target) throw new Error(`${cmd} requires --target <IP[:PORT]>`);
  const serial = await connectDevice(baseRunner, target);
  const runner = new ExecAdbRunner(adbPath, serial);

  if (cmd === 'probe') {
    const report = await probeDevice(runner);
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  if (cmd === 'transform') {
    const tier = assertValidTier(getArg(args, '--tier') ?? 'balanced');
    const adblockDns = assertValidDnsProvider(getArg(args, '--dns') ?? 'none');
    const dryRun = hasFlag(args, '--dry-run');
    const launcherId = getArg(args, '--launcher');
    const extraIds = (getArg(args, '--apps') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    const moderatePkgs = (getArg(args, '--moderate') ?? '').split(',').map((s) => s.trim()).filter(Boolean);

    const catalog = await loadCatalogManifest();
    const launcherEntry = launcherId
      ? catalog.find((e) => e.id === launcherId && e.kind === 'launcher')
      : catalog.find((e) => e.kind === 'launcher' && e.defaultSelected);
    if (!launcherEntry) throw new Error(`Launcher not found in catalog: ${launcherId ?? '(default)'}`);

    const extraApps = catalog.filter((e) => e.kind === 'app' && extraIds.includes(e.id));

    const result = await runTransform(runner, {
      tier,
      adblockDns,
      launcherEntry,
      extraApps,
      moderateOptInPackages: moderatePkgs,
      dryRun,
      backupsRoot: BACKUPS_DIR,
      cacheDir: CACHE_DIR,
      onLog: (line) => console.log(line),
    });
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  if (cmd === 'verify-reboot') {
    const pkg = getArg(args, '--launcher-pkg');
    const deviceId = getArg(args, '--device-id');
    if (!pkg || !deviceId) throw new Error('verify-reboot requires --launcher-pkg <pkg> --device-id <serial>');
    const res = await verifyPostReboot(runner, pkg, BACKUPS_DIR, deviceId, (l) => console.log(l));
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (cmd === 'restore') {
    const deviceId = getArg(args, '--device-id');
    if (!deviceId) throw new Error('restore requires --device-id <serial>');
    const dryRun = hasFlag(args, '--dry-run');
    const res = await executeRestore(runner, BACKUPS_DIR, deviceId, dryRun, (l) => console.log(l));
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  throw new Error(`Unknown command: ${cmd}`);
}

main().catch((err) => {
  console.error(`[ERROR] ${(err as Error).message}`);
  process.exit(1);
});

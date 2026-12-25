import fs from 'node:fs/promises';
import path from 'node:path';
import type { AdbRunner } from '../adb/runner.js';
import { GOOGLE_TV_SETUPWRAITH, type DeviceProbeReport } from '../probe/tv-probe.js';

const SAFE_DEVICE_ID = /^[A-Za-z0-9._-]{3,128}$/;

export interface BaselineSnapshot {
  schemaVersion: 1;
  createdAt: string;
  deviceId: string;
  serialSource: 'ro.serialno' | 'android_id';
  manufacturer: string;
  model: string;
  androidRelease: string;
  apiLevel: number;
  stockLauncher: string | null;
  hasSetupWraith: boolean;
  setupWraithEnabled: boolean;
  enabledPackages: string[];
  disabledPackages: string[];
  animationScales: {
    window: number;
    transition: number;
    animator: number;
  };
  privateDns?: {
    mode: string;
    specifier: string;
  };
}

export interface ChangelogEntry {
  timestamp: string;
  op: string;
  forwardCmd: string;
  undoCmd: string;
  status: 'pending' | 'applied' | 'failed';
}

function assertSafeDeviceId(deviceId: string): string {
  if (!SAFE_DEVICE_ID.test(deviceId) || deviceId.includes('..')) {
    throw new Error(`Invalid device identifier: "${deviceId}"`);
  }
  return deviceId;
}

export function getDeviceBackupDir(backupsRoot: string, deviceId: string): string {
  const safe = assertSafeDeviceId(deviceId);
  return path.join(backupsRoot, safe);
}

export async function readBaseline(
  backupsRoot: string,
  deviceId: string,
): Promise<BaselineSnapshot | null> {
  const filePath = path.join(getDeviceBackupDir(backupsRoot, deviceId), 'baseline.json');
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw) as BaselineSnapshot;
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
}

export async function ensureImmutableBaseline(
  backupsRoot: string,
  probe: DeviceProbeReport,
): Promise<{ path: string; created: boolean; baseline: BaselineSnapshot }> {
  const dir = getDeviceBackupDir(backupsRoot, probe.deviceId);
  await fs.mkdir(dir, { recursive: true });
  const filePath = path.join(dir, 'baseline.json');

  const snapshot: BaselineSnapshot = {
    schemaVersion: 1,
    createdAt: new Date().toISOString(),
    deviceId: probe.deviceId,
    serialSource: probe.serialSource,
    manufacturer: probe.manufacturer,
    model: probe.model,
    androidRelease: probe.androidRelease,
    apiLevel: probe.apiLevel,
    stockLauncher: probe.stockLauncher,
    hasSetupWraith: probe.hasSetupWraith,
    setupWraithEnabled: probe.setupWraithEnabled,
    enabledPackages: [...probe.enabledPackages],
    disabledPackages: [...probe.disabledPackages],
    animationScales: { ...probe.animationScales },
    privateDns: probe.privateDns ? { ...probe.privateDns } : undefined,
  };

  try {
    // Atomic exclusive creation: NEVER overwrites an existing baseline.json
    const fh = await fs.open(filePath, 'wx');
    try {
      await fh.writeFile(JSON.stringify(snapshot, null, 2), 'utf8');
      await fh.sync();
    } finally {
      await fh.close();
    }
    return { path: filePath, created: true, baseline: snapshot };
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code === 'EEXIST') {
      const existing = await readBaseline(backupsRoot, probe.deviceId);
      if (!existing) {
        throw new Error(`Existing baseline at ${filePath} could not be read`);
      }
      return { path: filePath, created: false, baseline: existing };
    }
    throw err;
  }
}

export async function recordPreAction(
  backupsRoot: string,
  deviceId: string,
  op: string,
  forwardCmd: string,
  undoCmd: string,
): Promise<void> {
  const dir = getDeviceBackupDir(backupsRoot, deviceId);
  await fs.mkdir(dir, { recursive: true });
  const walPath = path.join(dir, 'changelog.jsonl');
  const entry: ChangelogEntry = {
    timestamp: new Date().toISOString(),
    op,
    forwardCmd,
    undoCmd,
    status: 'pending',
  };
  const fh = await fs.open(walPath, 'a');
  try {
    await fh.writeFile(`${JSON.stringify(entry)}\n`, 'utf8');
    await fh.sync();
  } finally {
    await fh.close();
  }
}

export async function markActionStatus(
  backupsRoot: string,
  deviceId: string,
  op: string,
  status: 'applied' | 'failed',
): Promise<void> {
  const dir = getDeviceBackupDir(backupsRoot, deviceId);
  const walPath = path.join(dir, 'changelog.jsonl');
  const entry: ChangelogEntry = {
    timestamp: new Date().toISOString(),
    op,
    forwardCmd: '',
    undoCmd: '',
    status,
  };
  const fh = await fs.open(walPath, 'a');
  try {
    await fh.writeFile(`${JSON.stringify(entry)}\n`, 'utf8');
    await fh.sync();
  } finally {
    await fh.close();
  }
}

const ALLOWED_RESTORE_ENABLE = /^pm enable [a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z0-9_]+)+$/;
const ALLOWED_RESTORE_SCALE = /^settings put global (window_animation_scale|transition_animation_scale|animator_duration_scale) \d+(\.\d+)?$/;
const ALLOWED_RESTORE_DNS_MODE = /^settings put global private_dns_mode (off|opportunistic|hostname)$/;
const ALLOWED_RESTORE_DNS_MODE_DEL = /^settings delete global private_dns_mode$/;
const ALLOWED_RESTORE_DNS_SPEC = /^settings put global private_dns_specifier [a-zA-Z0-9][a-zA-Z0-9._-]{2,252}$/;
const ALLOWED_RESTORE_DNS_DEL = /^settings delete global private_dns_specifier$/;

function isSafeRestoreCommand(cmd: string): boolean {
  if (cmd.includes('..')) return false;
  return (
    ALLOWED_RESTORE_ENABLE.test(cmd) ||
    ALLOWED_RESTORE_SCALE.test(cmd) ||
    ALLOWED_RESTORE_DNS_MODE.test(cmd) ||
    ALLOWED_RESTORE_DNS_MODE_DEL.test(cmd) ||
    ALLOWED_RESTORE_DNS_SPEC.test(cmd) ||
    ALLOWED_RESTORE_DNS_DEL.test(cmd)
  );
}

export async function readChangelog(
  backupsRoot: string,
  deviceId: string,
): Promise<ChangelogEntry[]> {
  const walPath = path.join(getDeviceBackupDir(backupsRoot, deviceId), 'changelog.jsonl');
  try {
    const raw = await fs.readFile(walPath, 'utf8');
    const entries: ChangelogEntry[] = [];
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        entries.push(JSON.parse(trimmed) as ChangelogEntry);
      } catch {
        // Ignore torn/truncated JSONL line left by a mid-write crash so restore still succeeds
      }
    }
    return entries;
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw err;
  }
}

export async function buildRestoreCommands(
  backupsRoot: string,
  deviceId: string,
): Promise<string[]> {
  const baseline = await readBaseline(backupsRoot, deviceId);
  const changelog = await readChangelog(backupsRoot, deviceId);

  if (!baseline && changelog.length === 0) {
    throw new Error(`No baseline or changelog found for device "${deviceId}"`);
  }

  const ordered: string[] = [];
  const seen = new Set<string>();
  const pushSafeUnique = (cmd: string) => {
    const trimmed = cmd.trim();
    if (!trimmed || seen.has(trimmed) || !isSafeRestoreCommand(trimmed)) return;
    seen.add(trimmed);
    ordered.push(trimmed);
  };

  // Priority 1: Re-enable stock launcher & setupwraith FIRST so TV always regains HOME immediately
  if (baseline?.stockLauncher) {
    pushSafeUnique(`pm enable ${baseline.stockLauncher}`);
  }
  if (baseline?.hasSetupWraith && baseline.setupWraithEnabled) {
    pushSafeUnique(`pm enable ${GOOGLE_TV_SETUPWRAITH}`);
  }

  // Priority 2: Replay every validated WAL undo command in reverse order (skip animation scales & DNS when baseline exists)
  for (let i = changelog.length - 1; i >= 0; i--) {
    const entry = changelog[i];
    if (!entry.undoCmd) continue;
    const trimmedUndo = entry.undoCmd.trim();
    if (baseline && ALLOWED_RESTORE_SCALE.test(trimmedUndo)) {
      continue;
    }
    if (
      baseline?.privateDns &&
      (ALLOWED_RESTORE_DNS_MODE.test(trimmedUndo) ||
        ALLOWED_RESTORE_DNS_MODE_DEL.test(trimmedUndo) ||
        ALLOWED_RESTORE_DNS_SPEC.test(trimmedUndo) ||
        ALLOWED_RESTORE_DNS_DEL.test(trimmedUndo))
    ) {
      continue;
    }
    pushSafeUnique(trimmedUndo);
  }

  // Priority 3: Restore exact immutable baseline animation scales & Private DNS (safe ordering!)
  if (baseline) {
    pushSafeUnique(`settings put global window_animation_scale ${baseline.animationScales.window}`);
    pushSafeUnique(`settings put global transition_animation_scale ${baseline.animationScales.transition}`);
    pushSafeUnique(`settings put global animator_duration_scale ${baseline.animationScales.animator}`);
    if (baseline.privateDns) {
      if (baseline.privateDns.mode === 'hostname' && baseline.privateDns.specifier) {
        // Always write specifier BEFORE enabling hostname mode
        pushSafeUnique(`settings put global private_dns_specifier ${baseline.privateDns.specifier}`);
        pushSafeUnique('settings put global private_dns_mode hostname');
      } else {
        // Always disable/switch mode FIRST, then delete or restore specifier
        if (baseline.privateDns.mode) {
          pushSafeUnique(`settings put global private_dns_mode ${baseline.privateDns.mode}`);
        } else {
          pushSafeUnique('settings delete global private_dns_mode');
        }
        if (baseline.privateDns.specifier) {
          pushSafeUnique(`settings put global private_dns_specifier ${baseline.privateDns.specifier}`);
        } else {
          pushSafeUnique('settings delete global private_dns_specifier');
        }
      }
    }
  }

  return ordered;
}

export async function executeRestore(
  runner: AdbRunner,
  backupsRoot: string,
  deviceId: string,
  dryRun = false,
  onLog?: (msg: string) => void,
): Promise<{ commands: string[]; restored: boolean; errors: string[] }> {
  const commands = await buildRestoreCommands(backupsRoot, deviceId);
  if (dryRun) {
    return { commands, restored: false, errors: [] };
  }

  const errors: string[] = [];
  for (const cmd of commands) {
    onLog?.(`[restore] adb shell ${cmd}`);
    const res = await runner.shell(cmd);
    if (res.exitCode !== 0) {
      errors.push(`${cmd}: ${(res.stderr || res.stdout).trim()}`);
    }
  }

  // Trigger HOME so the restored stock launcher takes focus cleanly
  await runner.shell('input keyevent 3');
  return { commands, restored: errors.length === 0, errors };
}

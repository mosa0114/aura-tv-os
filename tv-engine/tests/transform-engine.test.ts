import { describe, it, expect } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { runTransform, verifyPostReboot } from '../src/optimizer/transform-engine.js';
import type { CatalogEntry } from '../src/catalog/apk-verifier.js';

const sampleLauncherEntry: CatalogEntry = {
  id: 'margantcovka-tv',
  name: 'AndroidTV Launcher',
  kind: 'launcher',
  packageName: 'com.example.launcher',
  homeActivity: 'com.example.launcher/.MainActivity',
  version: '0.3.0',
  license: 'MIT',
  openSource: true,
  defaultSelected: true,
  url: 'https://example.com/launcher.apk',
  sha256: 'a'.repeat(64),
  certSha256: 'b'.repeat(64),
  notesAr: '',
  notesEn: '',
};

function makeDeviceShell(opts: {
  homeAfterKeyevent?: string;
  installSucceeds?: boolean;
  launcherCrashes?: boolean;
}) {
  const cmds: string[] = [];
  let keyeventSent = false;

  const runner = {
    exec: async (args: string[]) => {
      cmds.push(args.join(' '));
      if (args[0] === 'install') {
        return opts.installSucceeds === false
          ? { stdout: 'Failure [INSTALL_FAILED_INVALID_APK]', stderr: '', exitCode: 1 }
          : { stdout: 'Success', stderr: '', exitCode: 0 };
      }
      return { stdout: '', stderr: '', exitCode: 0 };
    },
    shell: async (cmd: string) => {
      cmds.push(cmd);
      if (cmd === 'getprop ro.serialno') return { stdout: 'TV001\n', stderr: '', exitCode: 0 };
      if (cmd === 'getprop ro.product.manufacturer') return { stdout: 'TCL\n', stderr: '', exitCode: 0 };
      if (cmd === 'getprop ro.product.model') return { stdout: 'BeyondTV4\n', stderr: '', exitCode: 0 };
      if (cmd === 'getprop ro.build.version.release') return { stdout: '11\n', stderr: '', exitCode: 0 };
      if (cmd === 'getprop ro.build.version.sdk') return { stdout: '30\n', stderr: '', exitCode: 0 };
      if (cmd === 'getprop ro.product.cpu.abi') return { stdout: 'armeabi-v7a\n', stderr: '', exitCode: 0 };
      if (cmd.includes('/proc/meminfo')) return { stdout: 'MemTotal: 2048000 kB\nMemAvailable: 500000 kB\n', stderr: '', exitCode: 0 };
      if (cmd.includes('query-activities')) {
        return {
          stdout: 'packageName=com.google.android.apps.tv.launcherx\npackageName=com.example.launcher\n',
          stderr: '',
          exitCode: 0,
        };
      }
      if (cmd === 'pm list packages -e') {
        return {
          stdout: [
            'package:com.google.android.apps.tv.launcherx',
            'package:com.google.android.tungsten.setupwraith',
            'package:com.google.android.tvrecommendations',
            'package:com.google.android.feedback',
            'package:com.google.android.katniss',
          ].join('\n'),
          stderr: '',
          exitCode: 0,
        };
      }
      if (cmd === 'pm list packages -d') return { stdout: '', stderr: '', exitCode: 0 };
      if (cmd.startsWith('settings get global')) return { stdout: '1.0\n', stderr: '', exitCode: 0 };
      if (cmd === 'input keyevent 3') {
        keyeventSent = true;
        return { stdout: '', stderr: '', exitCode: 0 };
      }
      if (cmd.startsWith('pidof com.example.launcher')) {
        return opts.launcherCrashes
          ? { stdout: '', stderr: '', exitCode: 1 }
          : { stdout: '4321\n', stderr: '', exitCode: 0 };
      }
      if (cmd.includes('dumpsys activity activities')) {
        const active = keyeventSent
          ? opts.homeAfterKeyevent ?? 'com.example.launcher/.MainActivity'
          : 'com.example.launcher/.MainActivity';
        // Realistic AOSP format with trailing task id "t42" and Android 12+ "ResumedActivity:"
        return { stdout: `  mResumedActivity: ActivityRecord{abc123 u0 ${active} t42}\n`, stderr: '', exitCode: 0 };
      }
      return { stdout: '', stderr: '', exitCode: 0 };
    },
  };

  return { runner, cmds };
}

describe('transform-engine safety and optimization invariants', () => {
  it('auto-rolls back stock launcher and setupwraith if keyevent 3 does not land on replacement launcher', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'auratv-rb-'));
    const { runner, cmds } = makeDeviceShell({ homeAfterKeyevent: 'com.android.fallback/.Main' });

    const res = await runTransform(runner, {
      tier: 'balanced',
      launcherEntry: sampleLauncherEntry,
      extraApps: [],
      moderateOptInPackages: [],
      dryRun: false,
      backupsRoot: tmp,
      cacheDir: path.join(tmp, 'cache'),
      resolveApk: async () => path.join(tmp, 'fake.apk'),
      sleep: async () => {},
    });

    expect(res.homeVerified).toBe(false);
    expect(res.rolledBack).toBe(true);
    expect(cmds).toContain('pm disable-user --user 0 com.google.android.tungsten.setupwraith');
    expect(cmds).toContain('pm enable com.google.android.apps.tv.launcherx');
    expect(cmds).toContain('pm enable com.google.android.tungsten.setupwraith');
  });

  it('aborts BEFORE disabling stock launcher if replacement launcher fails alive check', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'auratv-crash-'));
    const { runner, cmds } = makeDeviceShell({ launcherCrashes: true });

    await expect(
      runTransform(runner, {
        tier: 'balanced',
        launcherEntry: sampleLauncherEntry,
        extraApps: [],
        moderateOptInPackages: [],
        dryRun: false,
        backupsRoot: tmp,
        cacheDir: path.join(tmp, 'cache'),
        resolveApk: async () => path.join(tmp, 'fake.apk'),
      }),
    ).rejects.toThrow(/did not stay alive/i);

    expect(cmds.some((c) => c.includes('disable-user'))).toBe(false);
  });

  it('keeps animator_duration_scale at 0.5 in max tier, uses pm trim-caches 999G, and skips moderate packages without opt-in', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'auratv-dry-'));
    const { runner, cmds } = makeDeviceShell({});

    const res = await runTransform(runner, {
      tier: 'max',
      launcherEntry: sampleLauncherEntry,
      extraApps: [],
      moderateOptInPackages: [],
      dryRun: true,
      backupsRoot: tmp,
      cacheDir: path.join(tmp, 'cache'),
    });

    expect(res.dryRun).toBe(true);
    expect(res.plannedCommands).toContain('settings put global window_animation_scale 0.0');
    expect(res.plannedCommands).toContain('settings put global transition_animation_scale 0.0');
    expect(res.plannedCommands).toContain('settings put global animator_duration_scale 0.5');
    expect(res.plannedCommands).toContain('pm trim-caches 999G');
    expect(res.plannedCommands).toContain('pm disable-user --user 0 com.google.android.tvrecommendations');
    expect(res.plannedCommands).not.toContain('pm disable-user --user 0 com.google.android.katniss');
    expect(cmds.some((c) => c.includes('disable-user') || c.includes('put global'))).toBe(false);
  });

  it('verifyPostReboot triggers auto-rollback when stock launcher hijacks HOME after reboot', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'auratv-reboot-'));
    const { runner, cmds } = makeDeviceShell({
      homeAfterKeyevent: 'com.google.android.apps.tv.launcherx/.MainActivity',
    });

    // Run balanced transform first (with a separate passing shell) so baseline exists
    const good = makeDeviceShell({ homeAfterKeyevent: 'com.example.launcher/.MainActivity' });
    await runTransform(good.runner, {
      tier: 'balanced',
      launcherEntry: sampleLauncherEntry,
      extraApps: [],
      moderateOptInPackages: [],
      dryRun: false,
      backupsRoot: tmp,
      cacheDir: path.join(tmp, 'cache'),
      resolveApk: async () => path.join(tmp, 'fake.apk'),
      sleep: async () => {},
    });

    const check = await verifyPostReboot(runner, 'com.example.launcher', tmp, 'TV001', undefined, async () => {});
    expect(check.ok).toBe(false);
    expect(check.rolledBack).toBe(true);
    expect(cmds).toContain('pm enable com.google.android.apps.tv.launcherx');
  });

  it('passes HOME verification on realistic AOSP dumpsys output with trailing t42 task ID without grep pipe (C2, I2)', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'auratv-aosp-'));
    const { runner, cmds } = makeDeviceShell({
      homeAfterKeyevent: 'com.example.launcher/.MainActivity',
    });

    const res = await runTransform(runner, {
      tier: 'balanced',
      launcherEntry: sampleLauncherEntry,
      extraApps: [],
      moderateOptInPackages: [],
      dryRun: false,
      backupsRoot: tmp,
      cacheDir: path.join(tmp, 'cache'),
      resolveApk: async () => path.join(tmp, 'fake.apk'),
      sleep: async () => {},
    });

    expect(res.homeVerified).toBe(true);
    expect(res.rolledBack).toBe(false);
    expect(cmds.some((c) => c.includes('| grep'))).toBe(false);
    expect(cmds.some((c) => c.includes('am start -W -n'))).toBe(true);
  });

  it('rejects invalid tier typos like "lite" and shell metacharacters in homeActivity (C5, I6)', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'auratv-val-'));
    const { runner } = makeDeviceShell({});

    await expect(
      runTransform(runner, {
        tier: 'lite' as any,
        launcherEntry: sampleLauncherEntry,
        extraApps: [],
        moderateOptInPackages: [],
        dryRun: true,
        backupsRoot: tmp,
        cacheDir: path.join(tmp, 'cache'),
      }),
    ).rejects.toThrow(/invalid tier/i);

    await expect(
      runTransform(runner, {
        tier: 'balanced',
        launcherEntry: { ...sampleLauncherEntry, homeActivity: 'com.example.launcher/.Main; id' },
        extraApps: [],
        moderateOptInPackages: [],
        dryRun: true,
        backupsRoot: tmp,
        cacheDir: path.join(tmp, 'cache'),
      }),
    ).rejects.toThrow(/invalid homeActivity/i);
  });

  it('applies reversible AdGuard Private DNS specifier BEFORE mode on API >= 28 and auto-reverts if port 853 ping fails', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'auratv-dns-'));
    const { runner } = makeDeviceShell({});

    const dry = await runTransform(runner, {
      tier: 'balanced',
      adblockDns: 'adguard',
      launcherEntry: sampleLauncherEntry,
      extraApps: [],
      moderateOptInPackages: [],
      dryRun: true,
      backupsRoot: tmp,
      cacheDir: path.join(tmp, 'cache'),
    });
    const specIdx = dry.plannedCommands.indexOf('settings put global private_dns_specifier dns.adguard-dns.com');
    const modeIdx = dry.plannedCommands.indexOf('settings put global private_dns_mode hostname');
    expect(specIdx).toBeGreaterThan(-1);
    expect(modeIdx).toBeGreaterThan(specIdx);

    // Live run where ISP blocks DoT port 853 (ping fails) -> must auto-revert DNS cleanly
    const base = makeDeviceShell({});
    const dnsCmds: string[] = [];
    const dnsFailRunner = {
      exec: base.runner.exec,
      shell: async (cmd: string) => {
        dnsCmds.push(cmd);
        if (cmd.startsWith('settings get global private_dns_')) {
          return { stdout: 'null\n', stderr: '', exitCode: 0 };
        }
        if (cmd.startsWith('ping -c 1 -W 3')) {
          return { stdout: '', stderr: 'bad address', exitCode: 1 };
        }
        return base.runner.shell(cmd);
      },
    };
    const res = await runTransform(dnsFailRunner, {
      tier: 'balanced',
      adblockDns: 'adguard',
      launcherEntry: sampleLauncherEntry,
      extraApps: [],
      moderateOptInPackages: [],
      dryRun: false,
      backupsRoot: tmp,
      cacheDir: path.join(tmp, 'cache'),
      resolveApk: async () => path.join(tmp, 'fake.apk'),
      sleep: async () => {},
    });
    expect(res.homeVerified).toBe(true);
    const liveSpecIdx = dnsCmds.indexOf('settings put global private_dns_specifier dns.adguard-dns.com');
    const liveModeIdx = dnsCmds.indexOf('settings put global private_dns_mode hostname');
    const delModeIdx = dnsCmds.indexOf('settings delete global private_dns_mode');
    const delSpecIdx = dnsCmds.indexOf('settings delete global private_dns_specifier');
    expect(liveSpecIdx).toBeGreaterThan(-1);
    expect(liveModeIdx).toBeGreaterThan(liveSpecIdx);
    expect(delModeIdx).toBeGreaterThan(liveModeIdx);
    expect(delSpecIdx).toBeGreaterThan(delModeIdx);
    expect(dnsCmds).not.toContain('am kill-all');
  });

  it('reports homeVerified=false in light tier since stock launcher is kept enabled', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'auratv-light-'));
    const { runner, cmds } = makeDeviceShell({});
    const res = await runTransform(runner, {
      tier: 'light',
      launcherEntry: sampleLauncherEntry,
      extraApps: [],
      moderateOptInPackages: [],
      dryRun: false,
      backupsRoot: tmp,
      cacheDir: path.join(tmp, 'cache'),
      resolveApk: async () => path.join(tmp, 'fake.apk'),
      sleep: async () => {},
    });
    expect(res.homeVerified).toBe(false);
    expect(res.rolledBack).toBe(false);
    expect(cmds.some((c) => c.includes('disable-user'))).toBe(false);
  });
});

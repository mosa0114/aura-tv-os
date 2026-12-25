import { describe, it, expect } from 'vitest';
import { probeDevice } from '../src/probe/tv-probe.js';

describe('tv-probe read-only inspection', () => {
  it('falls back to android_id when ro.serialno is unknown and never executes write commands', async () => {
    const executed: string[] = [];
    const mockRunner = {
      exec: async () => ({ stdout: '', stderr: '', exitCode: 0 }),
      shell: async (cmd: string) => {
        executed.push(cmd);
        if (cmd === 'getprop ro.serialno') return { stdout: 'unknown\n', stderr: '', exitCode: 0 };
        if (cmd === 'settings get secure android_id') return { stdout: 'a1b2c3d4e5f67890\n', stderr: '', exitCode: 0 };
        if (cmd === 'getprop ro.product.manufacturer') return { stdout: 'TCL\n', stderr: '', exitCode: 0 };
        if (cmd === 'getprop ro.product.model') return { stdout: 'BeyondTV4\n', stderr: '', exitCode: 0 };
        if (cmd === 'getprop ro.build.version.release') return { stdout: '11\n', stderr: '', exitCode: 0 };
        if (cmd === 'getprop ro.build.version.sdk') return { stdout: '30\n', stderr: '', exitCode: 0 };
        if (cmd === 'getprop ro.product.cpu.abi') return { stdout: 'armeabi-v7a\n', stderr: '', exitCode: 0 };
        if (cmd.includes('/proc/meminfo')) return { stdout: 'MemTotal: 1843200 kB\nMemAvailable: 512000 kB\n', stderr: '', exitCode: 0 };
        if (cmd.includes('query-activities')) {
          return { stdout: 'packageName=com.google.android.apps.tv.launcherx\n', stderr: '', exitCode: 0 };
        }
        if (cmd === 'pm list packages -e') {
          return {
            stdout: [
              'package:com.google.android.apps.tv.launcherx',
              'package:com.google.android.tungsten.setupwraith',
              'package:com.google.android.tvrecommendations',
              'package:com.google.android.feedback',
              'package:com.google.android.katniss',
              'package:com.tcl.partnercustomizer',
            ].join('\n'),
            stderr: '',
            exitCode: 0,
          };
        }
        if (cmd === 'pm list packages -d') return { stdout: '', stderr: '', exitCode: 0 };
        if (cmd.startsWith('settings get global')) return { stdout: '1.0\n', stderr: '', exitCode: 0 };
        return { stdout: '', stderr: '', exitCode: 0 };
      },
    };

    const report = await probeDevice(mockRunner);
    expect(report.deviceId).toBe('a1b2c3d4e5f67890');
    expect(report.serialSource).toBe('android_id');
    expect(report.manufacturer).toBe('TCL');
    expect(report.ramTotalMb).toBe(1800);
    expect(report.hasSetupWraith).toBe(true);
    expect(report.setupWraithEnabled).toBe(true);
    expect(report.stockLauncher).toBe('com.google.android.apps.tv.launcherx');
    expect(report.matchedSafePackages.some((p) => p.packageName === 'com.google.android.feedback')).toBe(true);
    expect(report.matchedSafePackages.some((p) => p.packageName === 'com.tcl.partnercustomizer')).toBe(true);
    expect(report.matchedModeratePackages.some((p) => p.packageName === 'com.google.android.katniss')).toBe(true);
    expect(executed.some((c) => /\b(disable-user|enable|put|install|uninstall|trim-caches)\b/.test(c))).toBe(false);
  });

  it('throws descriptive error when both ro.serialno and android_id are empty or placeholder', async () => {
    const mockRunner = {
      exec: async () => ({ stdout: '', stderr: '', exitCode: 0 }),
      shell: async (cmd: string) => {
        if (cmd === 'getprop ro.serialno') return { stdout: '0123456789ABCDEF\n', stderr: '', exitCode: 0 };
        if (cmd === 'settings get secure android_id') return { stdout: 'null\n', stderr: '', exitCode: 0 };
        return { stdout: '', stderr: '', exitCode: 0 };
      },
    };

    await expect(probeDevice(mockRunner)).rejects.toThrow(/device identifier/i);
  });

  it('throws if pm list packages -e fails or returns empty so incomplete probes never poison baseline.json (I5)', async () => {
    const mockRunner = {
      exec: async () => ({ stdout: '', stderr: '', exitCode: 0 }),
      shell: async (cmd: string) => {
        if (cmd === 'getprop ro.serialno') return { stdout: 'REALSER01\n', stderr: '', exitCode: 0 };
        if (cmd === 'pm list packages -e') return { stdout: '', stderr: 'device offline', exitCode: 1 };
        return { stdout: '', stderr: '', exitCode: 0 };
      },
    };
    await expect(probeDevice(mockRunner)).rejects.toThrow(/package list/i);
  });
});

import { describe, it, expect } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import {
  AURA_EDITIONS,
  assertValidEdition,
  recommendEdition,
  resolveEditionPlan,
} from '../src/editions/editions.js';
import { loadCatalogManifest } from '../src/catalog/apk-verifier.js';
import { runTransform } from '../src/optimizer/transform-engine.js';
import { GOOGLE_CAST_PACKAGE } from '../src/probe/tv-probe.js';

describe('Unified 3-Edition Suite (Standard / Medium / Lite) & Phone Screen Mirroring', () => {
  it('exposes exactly 3 curated editions and rejects invalid edition names', () => {
    expect(AURA_EDITIONS.map((e) => e.id)).toEqual(['standard', 'medium', 'lite']);
    expect(assertValidEdition('standard')).toBe('standard');
    expect(assertValidEdition('medium')).toBe('medium');
    expect(assertValidEdition('lite')).toBe('lite');
    expect(() => assertValidEdition('ultra')).toThrow(/invalid edition/i);
  });

  it('auto-recommends the ideal edition from TV RAM and Android API level', () => {
    expect(recommendEdition(1024, 30)).toBe('lite');
    expect(recommendEdition(1500, 29)).toBe('lite');
    expect(recommendEdition(2048, 22)).toBe('lite'); // Android 5.1 -> LiteCast required
    expect(recommendEdition(1800, 29)).toBe('medium');
    expect(recommendEdition(2048, 30)).toBe('medium');
    expect(recommendEdition(3072, 31)).toBe('standard');
  });

  it('auto-adapts CastBay vs LiteCast by API level and LocalSend 32/64-bit by ABI, keeping SmartTube opt-in', async () => {
    const catalog = await loadCatalogManifest();

    const std64 = resolveEditionPlan('standard', { apiLevel: 30, abi: 'arm64-v8a' }, catalog);
    expect(std64.tier).toBe('balanced');
    expect(std64.adblockDns).toBe('adguard');
    expect(std64.extraApps.map((a) => a.id)).toEqual(['castbay', 'localsend-arm64']);
    expect(std64.extraApps.some((a) => a.id === 'smarttube')).toBe(false);

    const std32 = resolveEditionPlan('standard', { apiLevel: 29, abi: 'armeabi-v7a' }, catalog);
    expect(std32.extraApps.map((a) => a.id)).toEqual(['castbay', 'localsend-arm32']);

    // Android 5.1 (API 22) must auto-fallback from CastBay (API 23+) to LiteCast (API 21+)
    const medApi22 = resolveEditionPlan('medium', { apiLevel: 22, abi: 'armeabi-v7a' }, catalog);
    expect(medApi22.extraApps.map((a) => a.id)).toEqual(['litecast']);

    const litePlan = resolveEditionPlan('lite', { apiLevel: 28, abi: 'armeabi-v7a' }, catalog);
    expect(litePlan.tier).toBe('max');
    expect(litePlan.adblockDns).toBe('none');
    expect(litePlan.extraApps.map((a) => a.id)).toEqual(['litecast']);
  });

  it('auto-heals disabled Google Cast, configures CastBay overlay/whitelist, and passes aura_edition extra', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'auratv-ed4-'));
    const catalog = await loadCatalogManifest();
    const plan = resolveEditionPlan('standard', { apiLevel: 30, abi: 'arm64-v8a' }, catalog);
    const cmds: string[] = [];

    const runner = {
      exec: async (args: string[]) => {
        cmds.push(args.join(' '));
        return { stdout: 'Success', stderr: '', exitCode: 0 };
      },
      shell: async (cmd: string) => {
        cmds.push(cmd);
        if (cmd === 'getprop ro.serialno') return { stdout: 'TV-MIRROR-01\n', stderr: '', exitCode: 0 };
        if (cmd === 'getprop ro.product.manufacturer') return { stdout: 'TCL\n', stderr: '', exitCode: 0 };
        if (cmd === 'getprop ro.product.model') return { stdout: 'C735\n', stderr: '', exitCode: 0 };
        if (cmd === 'getprop ro.build.version.release') return { stdout: '11\n', stderr: '', exitCode: 0 };
        if (cmd === 'getprop ro.build.version.sdk') return { stdout: '30\n', stderr: '', exitCode: 0 };
        if (cmd === 'getprop ro.product.cpu.abi') return { stdout: 'arm64-v8a\n', stderr: '', exitCode: 0 };
        if (cmd.includes('/proc/meminfo')) return { stdout: 'MemTotal: 3072000 kB\nMemAvailable: 1600000 kB\n', stderr: '', exitCode: 0 };
        if (cmd.includes('query-activities')) {
          return { stdout: `packageName=com.google.android.apps.tv.launcherx\npackageName=${plan.launcherEntry.packageName}\n`, stderr: '', exitCode: 0 };
        }
        if (cmd === 'pm list packages -e') {
          return { stdout: 'package:com.google.android.apps.tv.launcherx\n', stderr: '', exitCode: 0 };
        }
        if (cmd === 'pm list packages -d') {
          return { stdout: `package:${GOOGLE_CAST_PACKAGE}\n`, stderr: '', exitCode: 0 };
        }
        if (cmd.startsWith('settings get global')) return { stdout: '1.0\n', stderr: '', exitCode: 0 };
        if (cmd.startsWith(`pidof ${plan.launcherEntry.packageName}`)) return { stdout: '5555\n', stderr: '', exitCode: 0 };
        if (cmd.includes('dumpsys activity activities')) {
          return { stdout: `  mResumedActivity: ActivityRecord{abc u0 ${plan.launcherEntry.homeActivity} t9}\n`, stderr: '', exitCode: 0 };
        }
        return { stdout: '', stderr: '', exitCode: 0 };
      },
    };

    const res = await runTransform(runner, {
      edition: 'standard',
      tier: plan.tier,
      adblockDns: plan.adblockDns,
      launcherEntry: plan.launcherEntry,
      extraApps: plan.extraApps,
      moderateOptInPackages: [],
      dryRun: false,
      backupsRoot: tmp,
      cacheDir: path.join(tmp, 'cache'),
      resolveApk: async () => path.join(tmp, 'fake.apk'),
      sleep: async () => {},
    });

    expect(res.homeVerified).toBe(true);
    expect(cmds.some((c) => c.includes('--es aura_edition standard'))).toBe(true);
    expect(cmds).toContain(`pm enable ${GOOGLE_CAST_PACKAGE}`);
    expect(cmds).toContain('appops set com.weenas.castbay SYSTEM_ALERT_WINDOW allow');
    expect(cmds).toContain('dumpsys deviceidle whitelist +com.weenas.castbay');
  });
});

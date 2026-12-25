import { describe, it, expect } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import {
  ensureImmutableBaseline,
  recordPreAction,
  buildRestoreCommands,
  executeRestore,
} from '../src/safety/baseline-store.js';
import type { DeviceProbeReport } from '../src/probe/tv-probe.js';

function makeProbe(overrides: Partial<DeviceProbeReport> = {}): DeviceProbeReport {
  return {
    deviceId: 'SER12345',
    serialSource: 'ro.serialno',
    manufacturer: 'TCL',
    model: 'BeyondTV4',
    androidRelease: '11',
    apiLevel: 30,
    abi: 'armeabi-v7a',
    ramTotalMb: 1800,
    ramAvailableMb: 500,
    homeCandidates: ['com.google.android.apps.tv.launcherx'],
    stockLauncher: 'com.google.android.apps.tv.launcherx',
    hasSetupWraith: true,
    setupWraithEnabled: true,
    enabledPackages: [
      'com.google.android.apps.tv.launcherx',
      'com.google.android.tungsten.setupwraith',
      'com.google.android.feedback',
    ],
    disabledPackages: [],
    matchedProfileIds: ['google_tv', 'tcl'],
    matchedSafePackages: [],
    matchedModeratePackages: [],
    animationScales: { window: 1, transition: 1, animator: 1 },
    mirroring: {
      googleCastInstalled: true,
      googleCastEnabled: true,
      miracastPackage: null,
      airPlayReceiverPackage: null,
      recommendedEdition: 'medium',
    },
    ...overrides,
  };
}

describe('immutable baseline and WAL changelog', () => {
  it('never overwrites baseline.json on a second transform run', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'auratv-base-'));
    const probe1 = makeProbe();
    const probe2 = makeProbe({
      enabledPackages: ['com.auratv.launcher'],
      disabledPackages: ['com.google.android.apps.tv.launcherx', 'com.google.android.tungsten.setupwraith'],
      animationScales: { window: 0.5, transition: 0.5, animator: 0.5 },
    });

    const first = await ensureImmutableBaseline(tmp, probe1);
    const second = await ensureImmutableBaseline(tmp, probe2);

    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.baseline.enabledPackages).toContain('com.google.android.apps.tv.launcherx');
    expect(second.baseline.animationScales.window).toBe(1);
  });

  it('recovers undo commands from pre-action WAL entries even if process crashed before applied status', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'auratv-wal-'));
    const probe = makeProbe({ deviceId: 'SER999' });
    await ensureImmutableBaseline(tmp, probe);
    await recordPreAction(
      tmp,
      'SER999',
      'disable-setupwraith',
      'pm disable-user --user 0 com.google.android.tungsten.setupwraith',
      'pm enable com.google.android.tungsten.setupwraith',
    );
    await recordPreAction(
      tmp,
      'SER999',
      'disable-stock',
      'pm disable-user --user 0 com.google.android.apps.tv.launcherx',
      'pm enable com.google.android.apps.tv.launcherx',
    );

    const cmds = await buildRestoreCommands(tmp, 'SER999');
    expect(cmds[0]).toBe('pm enable com.google.android.apps.tv.launcherx');
    expect(cmds).toContain('pm enable com.google.android.tungsten.setupwraith');
    expect(cmds).toContain('settings put global window_animation_scale 1');
    expect(cmds).toContain('settings put global transition_animation_scale 1');
    expect(cmds).toContain('settings put global animator_duration_scale 1');
  });

  it('rejects path-traversal device IDs', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'auratv-sec-'));
    await expect(
      ensureImmutableBaseline(tmp, makeProbe({ deviceId: '../../etc' })),
    ).rejects.toThrow(/invalid device identifier/i);
  });

  it('executes restore commands against runner and supports dryRun', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'auratv-exec-'));
    await ensureImmutableBaseline(tmp, makeProbe({ deviceId: 'SER777' }));
    await recordPreAction(
      tmp,
      'SER777',
      'disable-feedback',
      'pm disable-user --user 0 com.google.android.feedback',
      'pm enable com.google.android.feedback',
    );

    const ran: string[] = [];
    const runner = {
      exec: async () => ({ stdout: '', stderr: '', exitCode: 0 }),
      shell: async (cmd: string) => {
        ran.push(cmd);
        return { stdout: '', stderr: '', exitCode: 0 };
      },
    };

    const dry = await executeRestore(runner, tmp, 'SER777', true);
    expect(dry.restored).toBe(false);
    expect(ran).toEqual([]);
    expect(dry.commands).toContain('pm enable com.google.android.feedback');

    const live = await executeRestore(runner, tmp, 'SER777', false);
    expect(live.restored).toBe(true);
    expect(ran).toContain('pm enable com.google.android.feedback');
  });

  it('tolerates truncated JSONL line, restores baseline animation scales after multi-run, and blocks unsafe WAL commands (C5, I4)', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'auratv-corrupt-'));
    await ensureImmutableBaseline(tmp, makeProbe({ deviceId: 'SER888', animationScales: { window: 1, transition: 1, animator: 1 } }));
    const walPath = path.join(tmp, 'SER888', 'changelog.jsonl');
    await fs.appendFile(
      walPath,
      [
        JSON.stringify({ timestamp: 't1', op: 's1', forwardCmd: '', undoCmd: 'settings put global window_animation_scale 1', status: 'applied' }),
        JSON.stringify({ timestamp: 't2', op: 's2', forwardCmd: '', undoCmd: 'settings put global window_animation_scale 0.5', status: 'applied' }),
        JSON.stringify({ timestamp: 't3', op: 'evil', forwardCmd: '', undoCmd: 'pm enable com.foo; rm -rf /data', status: 'pending' }),
        '{"timestamp":"t4","op":"truncated-crash',
      ].join('\n') + '\n',
      'utf8',
    );

    const cmds = await buildRestoreCommands(tmp, 'SER888');
    // Must not throw on truncated line, must drop injected command, and must ONLY emit baseline scale 1 (not 0.5)
    expect(cmds.some((c) => c.includes('rm -rf'))).toBe(false);
    expect(cmds.filter((c) => c.startsWith('settings put global window_animation_scale'))).toEqual([
      'settings put global window_animation_scale 1',
    ]);
  });

  it('restores original Private DNS mode and specifier cleanly from baseline', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'auratv-dns-rb-'));
    await ensureImmutableBaseline(
      tmp,
      makeProbe({
        deviceId: 'SERDNS1',
        privateDns: { mode: 'off', specifier: '' },
      }),
    );
    await recordPreAction(
      tmp,
      'SERDNS1',
      'adblock-dns-mode',
      'settings put global private_dns_mode hostname',
      'settings put global private_dns_mode off',
    );
    const cmds = await buildRestoreCommands(tmp, 'SERDNS1');
    expect(cmds).toContain('settings put global private_dns_mode off');
    expect(cmds).toContain('settings delete global private_dns_specifier');
  });
});

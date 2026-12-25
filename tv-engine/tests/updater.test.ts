import { describe, it, expect } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import {
  applySafeFastForwardUpdate,
  checkForUpdates,
  loadUpdateSettings,
  saveUpdateSettings,
} from '../src/updates/updater.js';

describe('Automatic & Manual Update Settings and Safe Fast-Forward Updater', () => {
  it('persists autoCheckOnStartup and autoApplySafeUpdates settings cleanly', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'auratv-upd-'));
    const cfg = path.join(tmp, 'update-settings.json');

    const defaults = await loadUpdateSettings(cfg);
    expect(defaults.autoCheckOnStartup).toBe(true);
    expect(defaults.autoApplySafeUpdates).toBe(false);

    const saved = await saveUpdateSettings(cfg, {
      autoCheckOnStartup: false,
      autoApplySafeUpdates: true,
    });
    expect(saved.autoCheckOnStartup).toBe(false);
    expect(saved.autoApplySafeUpdates).toBe(true);

    const reloaded = await loadUpdateSettings(cfg);
    expect(reloaded.autoCheckOnStartup).toBe(false);
    expect(reloaded.autoApplySafeUpdates).toBe(true);
  });

  it('detects remote update availability from GitHub commits API and records lastCheckedAt', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'auratv-upd-chk-'));
    await fs.writeFile(path.join(tmp, 'package.json'), JSON.stringify({ version: '4.0.0' }), 'utf8');
    const cfg = path.join(tmp, 'update-settings.json');

    const res = await checkForUpdates(tmp, cfg, {
      gitRunner: async () => ({ stdout: 'abc1234', stderr: '' }),
      fetchFn: (async () =>
        new Response(
          JSON.stringify({
            sha: 'def5678901234567890',
            commit: { message: 'feat: v4.1 release\n\ndetails', committer: { date: '2026-12-25T20:00:00Z' } },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )) as typeof fetch,
    });

    expect(res.currentVersion).toBe('4.0.0');
    expect(res.localSha).toBe('abc1234');
    expect(res.remoteSha).toBe('def5678');
    expect(res.updateAvailable).toBe(true);
    expect(res.remoteMessage).toBe('feat: v4.1 release');

    const stored = await loadUpdateSettings(cfg);
    expect(stored.lastRemoteSha).toBe('def5678');
    expect(stored.lastCheckedAt).toBeTruthy();
  });

  it('refuses fast-forward update on dirty tree and applies ff-only update on clean tree', async () => {
    await expect(
      applySafeFastForwardUpdate('/tmp/repo', async (args) => {
        if (args[0] === 'rev-parse') return { stdout: 'abc1234', stderr: '' };
        if (args[0] === 'status') return { stdout: ' M dirty.ts', stderr: '' };
        return { stdout: '', stderr: '' };
      }),
    ).rejects.toThrow(/uncommitted changes/i);

    let pulled = false;
    const ok = await applySafeFastForwardUpdate('/tmp/repo', async (args) => {
      if (args[0] === 'rev-parse') return { stdout: pulled ? 'def5678' : 'abc1234', stderr: '' };
      if (args[0] === 'status') return { stdout: '', stderr: '' };
      if (args[0] === 'pull' && args.includes('--ff-only')) {
        pulled = true;
        return { stdout: 'Fast-forward', stderr: '' };
      }
      return { stdout: '', stderr: '' };
    });

    expect(ok.updated).toBe(true);
    expect(ok.previousSha).toBe('abc1234');
    expect(ok.currentSha).toBe('def5678');
  });
});

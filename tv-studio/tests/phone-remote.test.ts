import { describe, it, expect } from 'vitest';
import {
  createPhoneRemoteBridge,
  sanitizeUrlForTvCast,
  buildSafeInputTextCommand,
} from '../src/phone-remote.js';

describe('Phone Remote & Quick-Cast Bridge', () => {
  it('allows only http/https URLs and rejects shell metacharacters or file:// URLs', () => {
    expect(sanitizeUrlForTvCast('https://youtu.be/dQw4w9WgXcQ')).toBe('https://youtu.be/dQw4w9WgXcQ');
    expect(() => sanitizeUrlForTvCast('file:///etc/passwd')).toThrow(/http/i);
    expect(() => sanitizeUrlForTvCast('https://example.com/$(rm -rf /)')).toThrow(/unsafe/i);
    expect(() => sanitizeUrlForTvCast('https://example.com/;id')).toThrow(/unsafe/i);
  });

  it('safely encodes keyboard text for adb shell input text without shell injection', () => {
    const cmd = buildSafeInputTextCommand('hello world');
    expect(cmd).toBe("input text 'hello%sworld'");
    expect(() => buildSafeInputTextCommand("bad'; rm -rf /")).toThrow(/unsupported/i);
  });

  it('requires valid 6-digit PIN and only dispatches allowlisted remote keys', async () => {
    const sent: string[] = [];
    const mockRunner = {
      exec: async () => ({ stdout: '', stderr: '', exitCode: 0 }),
      shell: async (cmd: string) => {
        sent.push(cmd);
        return { stdout: '', stderr: '', exitCode: 0 };
      },
    };

    const bridge = createPhoneRemoteBridge({
      getRunner: async () => mockRunner,
      bindHost: '127.0.0.1',
    });
    const handle = await bridge.start(0);
    try {
      expect(handle.pin).toMatch(/^\d{6}$/);
      expect(handle.url).toContain(`http://`);

      // Reject missing/wrong PIN
      const denied = await fetch(`http://127.0.0.1:${handle.port}/remote-api/key`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Remote-Pin': '000000' },
        body: JSON.stringify({ key: 'HOME' }),
      });
      expect(denied.status).toBe(403);

      // Reject unknown key name
      const badKey = await fetch(`http://127.0.0.1:${handle.port}/remote-api/key`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Remote-Pin': handle.pin },
        body: JSON.stringify({ key: 'EVIL;id' }),
      });
      expect(badKey.status).toBe(400);

      // Accept allowlisted key
      const okKey = await fetch(`http://127.0.0.1:${handle.port}/remote-api/key`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Remote-Pin': handle.pin },
        body: JSON.stringify({ key: 'HOME' }),
      });
      expect(okKey.status).toBe(200);
      expect(sent).toContain('input keyevent 3');

      // Accept safe URL cast
      const okCast = await fetch(`http://127.0.0.1:${handle.port}/remote-api/cast-url`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Remote-Pin': handle.pin },
        body: JSON.stringify({ url: 'https://www.youtube.com/watch?v=abc123' }),
      });
      expect(okCast.status).toBe(200);
      expect(sent.some((c) => c.includes('android.intent.action.VIEW'))).toBe(true);
    } finally {
      await handle.close();
    }
  });
});

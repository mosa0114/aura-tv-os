import { describe, it, expect } from 'vitest';
import {
  parseMdnsServices,
  selectConnectEndpoint,
  pairAndConnectWireless,
} from '../src/adb/discovery.js';

describe('mDNS wireless debugging discovery', () => {
  it('ignores _adb-tls-pairing._tcp and selects IPv4 _adb-tls-connect._tcp port', () => {
    const sample = [
      'List of discovered mdns services',
      'adb-XYZ123-abc\t_adb-tls-pairing._tcp\t192.168.1.45:37123',
      'adb-XYZ123-def\t_adb-tls-connect._tcp\tfe80::1:41289',
      'adb-XYZ123-def\t_adb-tls-connect._tcp\t192.168.1.45:41289',
    ].join('\n');

    const endpoints = parseMdnsServices(sample);
    const chosen = selectConnectEndpoint(endpoints);

    expect(chosen).toEqual({
      serviceName: 'adb-XYZ123-def',
      serviceType: '_adb-tls-connect._tcp',
      host: '192.168.1.45',
      port: 41289,
    });
  });

  it('pairs on pair port then discovers connect port via adb mdns services', async () => {
    const calls: string[][] = [];
    const mockRunner = {
      exec: async (args: string[]) => {
        calls.push(args);
        if (args[0] === 'pair') {
          return { stdout: 'Successfully paired to 192.168.1.45:37123', stderr: '', exitCode: 0 };
        }
        if (args[0] === 'mdns') {
          return {
            stdout: 'adb-1\t_adb-tls-connect._tcp\t192.168.1.45:41289\n',
            stderr: '',
            exitCode: 0,
          };
        }
        if (args[0] === 'connect') {
          return { stdout: 'connected to 192.168.1.45:41289', stderr: '', exitCode: 0 };
        }
        return { stdout: '', stderr: '', exitCode: 1 };
      },
      shell: async () => ({ stdout: '', stderr: '', exitCode: 0 }),
    };

    const target = await pairAndConnectWireless(mockRunner, '192.168.1.45:37123', '482910');
    expect(target).toBe('192.168.1.45:41289');
    expect(calls.map((c) => c[0])).toEqual(['pair', 'mdns', 'connect']);
  });

  it('returns null when only pairing services are advertised', () => {
    const sample = 'adb-XYZ-1\t_adb-tls-pairing._tcp\t192.168.1.45:37123\n';
    expect(selectConnectEndpoint(parseMdnsServices(sample))).toBeNull();
  });

  it('handles ADB 34+ trailing dot _adb-tls-connect._tcp. and retries mDNS before failing (I3)', async () => {
    let mdnsCalls = 0;
    const mockRunner = {
      exec: async (args: string[]) => {
        if (args[0] === 'pair') return { stdout: 'Successfully paired to 192.168.1.45:37123', stderr: '', exitCode: 0 };
        if (args[0] === 'mdns') {
          mdnsCalls++;
          if (mdnsCalls < 3) return { stdout: 'List of discovered mdns services\n', stderr: '', exitCode: 0 };
          return {
            stdout: 'Living Room TV\t_adb-tls-connect._tcp.\t192.168.1.45:43210\n',
            stderr: '',
            exitCode: 0,
          };
        }
        if (args[0] === 'connect') return { stdout: 'connected to 192.168.1.45:43210', stderr: '', exitCode: 0 };
        return { stdout: '', stderr: '', exitCode: 1 };
      },
      shell: async () => ({ stdout: '', stderr: '', exitCode: 0 }),
    };

    const target = await pairAndConnectWireless(mockRunner, '192.168.1.45:37123', '482910', { retryDelayMs: 0 });
    expect(target).toBe('192.168.1.45:43210');
    expect(mdnsCalls).toBe(3);
  });

  it('rejects leading-dash ADB flag injection in target, pairTarget, and pairCode (I7)', async () => {
    const mockRunner = {
      exec: async () => ({ stdout: 'connected', stderr: '', exitCode: 0 }),
      shell: async () => ({ stdout: '', stderr: '', exitCode: 0 }),
    };
    const { connectDevice } = await import('../src/adb/discovery.js');
    await expect(connectDevice(mockRunner, '-e')).rejects.toThrow(/invalid/i);
    await expect(pairAndConnectWireless(mockRunner, '--help:5555', '123456')).rejects.toThrow(/invalid/i);
    await expect(pairAndConnectWireless(mockRunner, '192.168.1.45:37123', '--code')).rejects.toThrow(/invalid/i);
  });
});

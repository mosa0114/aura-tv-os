import { describe, it, expect } from 'vitest';
import { readTvVitals, readAccessAudit } from '../src/probe/vitals.js';

describe('P3 Live TV Vitals and Access Security Audit', () => {
  it('parses RAM, /data storage, CPU load, and thermal temperature cleanly (read-only)', async () => {
    const executed: string[] = [];
    const mockRunner = {
      exec: async () => ({ stdout: '', stderr: '', exitCode: 0 }),
      shell: async (cmd: string) => {
        executed.push(cmd);
        if (cmd === 'cat /proc/meminfo') {
          return { stdout: 'MemTotal: 2048000 kB\nMemAvailable: 1024000 kB\n', stderr: '', exitCode: 0 };
        }
        if (cmd === 'df -k /data') {
          return {
            stdout: 'Filesystem 1K-blocks Used Available Use% Mounted on\n/dev/block/dm-5 8388608 4194304 4194304 50% /data\n',
            stderr: '',
            exitCode: 0,
          };
        }
        if (cmd === 'cat /proc/loadavg') {
          return { stdout: '0.85 0.62 0.44 1/312 4512\n', stderr: '', exitCode: 0 };
        }
        if (cmd === 'cat /sys/class/thermal/thermal_zone0/temp') {
          return { stdout: '48500\n', stderr: '', exitCode: 0 };
        }
        return { stdout: '', stderr: '', exitCode: 0 };
      },
    };

    const v = await readTvVitals(mockRunner);
    expect(v.ramTotalMb).toBe(2000);
    expect(v.ramAvailableMb).toBe(1000);
    expect(v.ramUsedPercent).toBe(50);
    expect(v.storageTotalGb).toBe(8);
    expect(v.storageUsedPercent).toBe(50);
    expect(v.cpuLoad1m).toBe(0.85);
    expect(v.cpuTempC).toBe(48.5);
    expect(executed.some((c) => /\b(put|disable|enable|rm|kill)\b/.test(c))).toBe(false);
  });

  it('audits ADB exposure state (adb_enabled, adb_wifi_enabled, tcp port) and authorized keys', async () => {
    const mockRunner = {
      exec: async () => ({ stdout: '', stderr: '', exitCode: 0 }),
      shell: async (cmd: string) => {
        if (cmd === 'settings get global adb_enabled') return { stdout: '1\n', stderr: '', exitCode: 0 };
        if (cmd === 'settings get global adb_wifi_enabled') return { stdout: '1\n', stderr: '', exitCode: 0 };
        if (cmd === 'getprop service.adb.tcp.port') return { stdout: '5555\n', stderr: '', exitCode: 0 };
        if (cmd === 'cat /data/misc/adb/adb_keys 2>/dev/null') {
          return { stdout: 'AAAAB3Nza... user@my-pc\nAAAAB3Nza... phone@pixel\n', stderr: '', exitCode: 0 };
        }
        return { stdout: '', stderr: '', exitCode: 0 };
      },
    };

    const audit = await readAccessAudit(mockRunner);
    expect(audit.usbDebuggingEnabled).toBe(true);
    expect(audit.wirelessDebuggingEnabled).toBe(true);
    expect(audit.tcpPort).toBe(5555);
    expect(audit.authorizedHosts).toEqual(['user@my-pc', 'phone@pixel']);
    expect(audit.networkExposed).toBe(true);
  });
});

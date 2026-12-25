import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import path from 'node:path';
import https from 'node:https';

const execFileAsync = promisify(execFile);

export interface AdbResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

export interface AdbRunner {
  serial?: string;
  exec(args: string[], timeoutMs?: number): Promise<AdbResult>;
  shell(cmd: string, timeoutMs?: number): Promise<AdbResult>;
}

export class ExecAdbRunner implements AdbRunner {
  public readonly adbPath: string;
  public serial?: string;

  constructor(adbPath: string, serial?: string) {
    this.adbPath = adbPath;
    this.serial = serial;
  }

  async exec(args: string[], timeoutMs = 20_000): Promise<AdbResult> {
    const fullArgs = this.serial ? ['-s', this.serial, ...args] : args;
    try {
      const { stdout, stderr } = await execFileAsync(this.adbPath, fullArgs, {
        timeout: timeoutMs,
        windowsHide: true,
        maxBuffer: 10 * 1024 * 1024,
      });
      return { stdout: String(stdout), stderr: String(stderr), exitCode: 0 };
    } catch (err: unknown) {
      const e = err as { stdout?: string; stderr?: string; code?: number | string; message?: string };
      return {
        stdout: String(e.stdout ?? ''),
        stderr: String(e.stderr ?? e.message ?? ''),
        exitCode: typeof e.code === 'number' ? e.code : 1,
      };
    }
  }

  async shell(cmd: string, timeoutMs = 20_000): Promise<AdbResult> {
    return this.exec(['shell', cmd], timeoutMs);
  }
}

async function fileExists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

export function getPlatformToolsUrl(): string {
  if (process.platform === 'win32') {
    return 'https://dl.google.com/android/repository/platform-tools-latest-windows.zip';
  }
  if (process.platform === 'darwin') {
    return 'https://dl.google.com/android/repository/platform-tools-latest-darwin.zip';
  }
  return 'https://dl.google.com/android/repository/platform-tools-latest-linux.zip';
}

export async function resolveAdbBinary(toolsDir: string): Promise<string | null> {
  const binName = process.platform === 'win32' ? 'adb.exe' : 'adb';
  const localCandidate = path.join(toolsDir, 'platform-tools', binName);
  if (await fileExists(localCandidate)) {
    return localCandidate;
  }

  const whichCmd = process.platform === 'win32' ? 'where.exe' : 'which';
  try {
    const { stdout } = await execFileAsync(whichCmd, [binName], { windowsHide: true, timeout: 5_000 });
    const first = stdout.split(/\r?\n/).map((s) => s.trim()).find(Boolean);
    if (first && (await fileExists(first))) {
      return first;
    }
  } catch {
    // not in PATH
  }
  return null;
}

function downloadFile(url: string, dest: string, maxRedirects = 5, timeoutMs = 45_000): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = https.get(url, (res) => {
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400 && res.headers.location && maxRedirects > 0) {
        res.resume();
        const nextUrl = new URL(res.headers.location, url).toString();
        downloadFile(nextUrl, dest, maxRedirects - 1, timeoutMs).then(resolve, reject);
        return;
      }
      if (status !== 200) {
        res.resume();
        reject(new Error(`HTTP ${status} downloading ${url}`));
        return;
      }
      const ws = createWriteStream(dest);
      res.on('error', (err) => {
        ws.destroy();
        reject(err);
      });
      res.pipe(ws);
      ws.on('finish', () => ws.close(() => resolve()));
      ws.on('error', (err) => {
        ws.destroy();
        reject(err);
      });
    });
    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error(`Timeout after ${timeoutMs}ms downloading ${url}`));
    });
    req.on('error', reject);
  });
}

export async function bootstrapAdb(toolsDir: string): Promise<string> {
  const existing = await resolveAdbBinary(toolsDir);
  if (existing) {
    return existing;
  }

  await fs.mkdir(toolsDir, { recursive: true });
  const zipPath = path.join(toolsDir, 'platform-tools-latest.zip');
  try {
    await downloadFile(getPlatformToolsUrl(), zipPath);
    if (process.platform === 'win32') {
      await execFileAsync(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${toolsDir.replace(/'/g, "''")}' -Force`,
        ],
        { windowsHide: true, timeout: 120_000 },
      );
    } else {
      await execFileAsync('unzip', ['-o', zipPath, '-d', toolsDir], { timeout: 120_000 });
    }
  } finally {
    await fs.rm(zipPath, { force: true });
  }

  const binPath = await resolveAdbBinary(toolsDir);
  if (!binPath) {
    throw new Error(`ADB bootstrap failed: binary not found under ${toolsDir}`);
  }
  const verify = await new ExecAdbRunner(binPath).exec(['version'], 10_000);
  if (verify.exitCode !== 0) {
    throw new Error(`ADB binary verification failed: ${verify.stderr || verify.stdout}`);
  }
  return binPath;
}

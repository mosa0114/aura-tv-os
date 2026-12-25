import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export const GITHUB_REPO_SLUG = 'mosa0114/aura-tv-os';
export const GITHUB_RELEASES_URL = `https://github.com/${GITHUB_REPO_SLUG}/releases`;
export const GITHUB_COMMITS_API = `https://api.github.com/repos/${GITHUB_REPO_SLUG}/commits/main`;

export interface UpdateSettings {
  autoCheckOnStartup: boolean;
  autoApplySafeUpdates: boolean;
  channel: 'stable';
  lastCheckedAt: string | null;
  lastRemoteSha: string | null;
}

export interface UpdateCheckResult {
  currentVersion: string;
  localSha: string;
  remoteSha: string;
  remoteMessage: string;
  remoteDate: string | null;
  updateAvailable: boolean;
  checkedAt: string;
  releaseUrl: string;
}

export interface UpdateApplyResult {
  updated: boolean;
  previousSha: string;
  currentSha: string;
  message: string;
}

export const DEFAULT_UPDATE_SETTINGS: UpdateSettings = {
  autoCheckOnStartup: true,
  autoApplySafeUpdates: false,
  channel: 'stable',
  lastCheckedAt: null,
  lastRemoteSha: null,
};

export async function loadUpdateSettings(settingsPath: string): Promise<UpdateSettings> {
  try {
    const raw = await fs.readFile(settingsPath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<UpdateSettings>;
    return {
      autoCheckOnStartup:
        typeof parsed.autoCheckOnStartup === 'boolean'
          ? parsed.autoCheckOnStartup
          : DEFAULT_UPDATE_SETTINGS.autoCheckOnStartup,
      autoApplySafeUpdates:
        typeof parsed.autoApplySafeUpdates === 'boolean'
          ? parsed.autoApplySafeUpdates
          : DEFAULT_UPDATE_SETTINGS.autoApplySafeUpdates,
      channel: 'stable',
      lastCheckedAt: typeof parsed.lastCheckedAt === 'string' ? parsed.lastCheckedAt : null,
      lastRemoteSha: typeof parsed.lastRemoteSha === 'string' ? parsed.lastRemoteSha : null,
    };
  } catch {
    return { ...DEFAULT_UPDATE_SETTINGS };
  }
}

export async function saveUpdateSettings(
  settingsPath: string,
  patch: Partial<Pick<UpdateSettings, 'autoCheckOnStartup' | 'autoApplySafeUpdates' | 'lastCheckedAt' | 'lastRemoteSha'>>,
): Promise<UpdateSettings> {
  const current = await loadUpdateSettings(settingsPath);
  const next: UpdateSettings = {
    ...current,
    ...(typeof patch.autoCheckOnStartup === 'boolean' ? { autoCheckOnStartup: patch.autoCheckOnStartup } : {}),
    ...(typeof patch.autoApplySafeUpdates === 'boolean' ? { autoApplySafeUpdates: patch.autoApplySafeUpdates } : {}),
    ...(patch.lastCheckedAt !== undefined ? { lastCheckedAt: patch.lastCheckedAt } : {}),
    ...(patch.lastRemoteSha !== undefined ? { lastRemoteSha: patch.lastRemoteSha } : {}),
  };
  await fs.mkdir(path.dirname(settingsPath), { recursive: true });
  await fs.writeFile(settingsPath, JSON.stringify(next, null, 2), 'utf8');
  return next;
}

export type GitRunner = (args: string[], cwd: string) => Promise<{ stdout: string; stderr: string }>;

const defaultGitRunner: GitRunner = async (args, cwd) => {
  const { stdout, stderr } = await execFileAsync('git', args, { cwd, timeout: 15_000 });
  return { stdout: stdout.trim(), stderr: stderr.trim() };
};

export async function readLocalVersionAndSha(
  repoRoot: string,
  gitRunner: GitRunner = defaultGitRunner,
): Promise<{ version: string; sha: string }> {
  let version = '4.0.0';
  try {
    const pkgRaw = await fs.readFile(path.join(repoRoot, 'package.json'), 'utf8');
    const pkg = JSON.parse(pkgRaw) as { version?: string };
    if (pkg.version) version = pkg.version;
  } catch {
    // fallback version
  }
  let sha = 'unknown';
  try {
    const res = await gitRunner(['rev-parse', '--short=7', 'HEAD'], repoRoot);
    if (/^[0-9a-f]{7,40}$/i.test(res.stdout)) {
      sha = res.stdout.slice(0, 7).toLowerCase();
    }
  } catch {
    // non-git distribution
  }
  return { version, sha };
}

export async function checkForUpdates(
  repoRoot: string,
  settingsPath: string,
  deps?: {
    fetchFn?: typeof fetch;
    gitRunner?: GitRunner;
  },
): Promise<UpdateCheckResult> {
  const fetchFn = deps?.fetchFn ?? fetch;
  const gitRunner = deps?.gitRunner ?? defaultGitRunner;
  const { version, sha: localSha } = await readLocalVersionAndSha(repoRoot, gitRunner);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    const res = await fetchFn(GITHUB_COMMITS_API, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'AuraTV-Studio-Updater/4.0',
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`GitHub update check returned HTTP ${res.status}`);
    }
    const payload = (await res.json()) as {
      sha?: string;
      commit?: { message?: string; committer?: { date?: string } };
    };
    const fullRemoteSha = String(payload.sha ?? '').toLowerCase();
    if (!/^[0-9a-f]{7,40}$/.test(fullRemoteSha)) {
      throw new Error('Unexpected commit SHA received from GitHub API');
    }
    const remoteSha = fullRemoteSha.slice(0, 7);
    const remoteMessage = String(payload.commit?.message ?? '').split('\n')[0].trim();
    const remoteDate = payload.commit?.committer?.date ?? null;
    const checkedAt = new Date().toISOString();
    const updateAvailable = localSha !== 'unknown' && remoteSha !== localSha;

    await saveUpdateSettings(settingsPath, {
      lastCheckedAt: checkedAt,
      lastRemoteSha: remoteSha,
    });

    return {
      currentVersion: version,
      localSha,
      remoteSha,
      remoteMessage,
      remoteDate,
      updateAvailable,
      checkedAt,
      releaseUrl: GITHUB_RELEASES_URL,
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Safely fast-forwards a clean git checkout of AuraTV Studio from origin/main.
 * Refuses to run on a dirty working tree and never uses force/merge/rebase.
 */
export async function applySafeFastForwardUpdate(
  repoRoot: string,
  gitRunner: GitRunner = defaultGitRunner,
): Promise<UpdateApplyResult> {
  const before = await readLocalVersionAndSha(repoRoot, gitRunner);
  if (before.sha === 'unknown') {
    throw new Error('Auto-update requires a git clone of aura-tv-os.');
  }

  const status = await gitRunner(['status', '--porcelain'], repoRoot);
  if (status.stdout.length > 0) {
    throw new Error('Working directory has local uncommitted changes. Refusing to overwrite local files.');
  }

  await gitRunner(['fetch', 'origin', 'main'], repoRoot);
  await gitRunner(['pull', '--ff-only', 'origin', 'main'], repoRoot);
  const after = await readLocalVersionAndSha(repoRoot, gitRunner);

  return {
    updated: after.sha !== before.sha,
    previousSha: before.sha,
    currentSha: after.sha,
    message:
      after.sha !== before.sha
        ? `Updated cleanly from ${before.sha} to ${after.sha}. Restart AuraTV Studio if server code changed.`
        : `Already up to date (${after.sha}).`,
  };
}

import type { AdbRunner } from '../adb/runner.js';
import {
  downloadAndVerifyApk,
  type CatalogEntry,
} from '../catalog/apk-verifier.js';
import {
  AIRPLAY_RECEIVER_PACKAGES,
  GOOGLE_CAST_PACKAGE,
  GOOGLE_TV_SETUPWRAITH,
  probeDevice,
  type DeviceProbeReport,
} from '../probe/tv-probe.js';
import {
  ensureImmutableBaseline,
  executeRestore,
  markActionStatus,
  recordPreAction,
} from '../safety/baseline-store.js';

export type SpeedTier = 'light' | 'balanced' | 'max';
export type OptimizationTier = SpeedTier;
export type AdblockDnsProvider = 'none' | 'adguard' | 'mullvad';

export const ADBLOCK_DNS_HOSTNAMES: Record<Exclude<AdblockDnsProvider, 'none'>, string> = {
  adguard: 'dns.adguard-dns.com',
  mullvad: 'adblock.dns.mullvad.net',
};

export interface TransformOptions {
  tier: SpeedTier;
  edition?: 'standard' | 'medium' | 'lite';
  adblockDns?: AdblockDnsProvider;
  launcherEntry: CatalogEntry;
  extraApps: CatalogEntry[];
  moderateOptInPackages: string[];
  dryRun: boolean;
  backupsRoot: string;
  cacheDir: string;
  profilesDir?: string;
  resolveApk?: (entry: CatalogEntry, cacheDir: string) => Promise<string>;
  sleep?: (ms: number) => Promise<void>;
  onLog?: (line: string) => void;
}

export interface TransformResult {
  dryRun: boolean;
  deviceId: string;
  probe: DeviceProbeReport;
  plannedCommands: string[];
  homeVerified: boolean;
  rolledBack: boolean;
  disabledPackages: string[];
  installedApps: string[];
  rebootCheckRecommended: boolean;
  securityReminder: string;
}

const VALID_TIERS: ReadonlySet<string> = new Set(['light', 'balanced', 'max']);
const VALID_DNS_PROVIDERS: ReadonlySet<string> = new Set(['none', 'adguard', 'mullvad']);
const VALID_PKG_REGEX = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z0-9_]+)+$/;
const VALID_COMPONENT_REGEX = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z0-9_]+)+\/[a-zA-Z0-9_.$]+$/;
const TV_RECOMMENDATIONS_PKG = 'com.google.android.tvrecommendations';

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function assertValidTier(tier: unknown): SpeedTier {
  if (typeof tier !== 'string' || !VALID_TIERS.has(tier)) {
    throw new Error(`Invalid tier "${String(tier)}" (must be one of: light, balanced, max)`);
  }
  return tier as SpeedTier;
}

export function assertValidDnsProvider(provider: unknown): AdblockDnsProvider {
  const val = provider ?? 'none';
  if (typeof val !== 'string' || !VALID_DNS_PROVIDERS.has(val)) {
    throw new Error(`Invalid adblockDns provider "${String(val)}" (must be: none, adguard, mullvad)`);
  }
  return val as AdblockDnsProvider;
}

function assertPackageName(pkg: string): string {
  if (!VALID_PKG_REGEX.test(pkg)) {
    throw new Error(`Invalid Android package name: "${pkg}"`);
  }
  return pkg;
}

function assertHomeActivity(component: string | undefined): string | undefined {
  if (component === undefined) return undefined;
  if (!VALID_COMPONENT_REGEX.test(component)) {
    throw new Error(`Invalid homeActivity component: "${component}"`);
  }
  return component;
}

function getAnimationTargets(tier: SpeedTier): { window: string; transition: string; animator: string } {
  if (tier === 'max') {
    // Keep animator_duration_scale at 0.5 so Compose focus animations remain smooth
    return { window: '0.0', transition: '0.0', animator: '0.5' };
  }
  return { window: '0.5', transition: '0.5', animator: '0.5' };
}

export function parseForegroundActivity(dumpsysOutput: string): string {
  // Explicitly match <package>/<activity> even when followed by AOSP task tokens (e.g., "t42}" or "t42 f}")
  const patterns = [
    /(?:m?ResumedActivity:|topResumedActivity=)\s*ActivityRecord\{[^}]*\s+([a-zA-Z0-9._]+\/[a-zA-Z0-9._$]+)(?:\s|\})/i,
    /mCurrentFocus=Window\{[^}]*\s+([a-zA-Z0-9._]+\/[a-zA-Z0-9._$]+)(?:\s|\})/i,
  ];
  for (const re of patterns) {
    const m = re.exec(dumpsysOutput);
    if (m?.[1]) return m[1];
  }
  return '';
}

function isLauncherForeground(activeComponent: string, launcherPkg: string): boolean {
  return activeComponent.startsWith(`${launcherPkg}/`);
}

async function queryHomeCandidates(runner: AdbRunner): Promise<string[]> {
  let res = await runner.shell(
    'cmd package query-activities -a android.intent.action.MAIN -c android.intent.category.HOME',
  );
  if (res.exitCode !== 0 || !res.stdout.trim()) {
    res = await runner.shell(
      'pm query-intent-activities -a android.intent.action.MAIN -c android.intent.category.HOME',
    );
  }
  const found = new Set<string>();
  for (const m of res.stdout.matchAll(/packageName=([a-zA-Z0-9._]+)/g)) {
    found.add(m[1]);
  }
  for (const m of res.stdout.matchAll(/\b([a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_]+)+)\/[a-zA-Z0-9_.$]+/g)) {
    found.add(m[1]);
  }
  return [...found];
}

async function getForegroundActivity(runner: AdbRunner): Promise<string> {
  // Never pipe through shell grep (missing/limited on some stripped AOSP TVs); parse in TypeScript
  const actRes = await runner.shell('dumpsys activity activities');
  const parsed = parseForegroundActivity(actRes.stdout);
  if (parsed) return parsed;
  const winRes = await runner.shell('dumpsys window displays');
  return parseForegroundActivity(winRes.stdout);
}

async function pollForegroundAfterHome(
  runner: AdbRunner,
  launcherPkg: string,
  sleepFn: (ms: number) => Promise<void>,
): Promise<{ matched: boolean; activeActivity: string }> {
  await sleepFn(500);
  let lastActive = '';
  for (let attempt = 0; attempt < 5; attempt++) {
    lastActive = await getForegroundActivity(runner);
    if (isLauncherForeground(lastActive, launcherPkg)) {
      return { matched: true, activeActivity: lastActive };
    }
    if (attempt < 4) await sleepFn(500);
  }
  return { matched: false, activeActivity: lastActive };
}

async function runLoggedDisable(
  runner: AdbRunner,
  backupsRoot: string,
  deviceId: string,
  op: string,
  pkg: string,
  onLog?: (line: string) => void,
): Promise<boolean> {
  const safePkg = assertPackageName(pkg);
  const forwardCmd = `pm disable-user --user 0 ${safePkg}`;
  const undoCmd = `pm enable ${safePkg}`;
  await recordPreAction(backupsRoot, deviceId, op, forwardCmd, undoCmd);
  onLog?.(`[exec] adb shell ${forwardCmd}`);
  const res = await runner.shell(forwardCmd);
  const ok = res.exitCode === 0;
  await markActionStatus(backupsRoot, deviceId, op, ok ? 'applied' : 'failed');
  return ok;
}

export async function runTransform(
  runner: AdbRunner,
  opts: TransformOptions,
): Promise<TransformResult> {
  const tier = assertValidTier(opts.tier);
  const adblockDns = assertValidDnsProvider(opts.adblockDns);
  const launcherPkg = assertPackageName(opts.launcherEntry.packageName);
  const safeHomeActivity = assertHomeActivity(opts.launcherEntry.homeActivity);
  const log = opts.onLog;
  const resolveApk = opts.resolveApk ?? downloadAndVerifyApk;
  const sleepFn = opts.sleep ?? defaultSleep;

  log?.('[1/6] Running read-only probe on TV...');
  const probe = await probeDevice(runner, opts.profilesDir);

  const scales = getAnimationTargets(tier);
  const disableStock =
    tier !== 'light' &&
    Boolean(probe.stockLauncher) &&
    probe.stockLauncher !== launcherPkg;

  const disableSetupWraith =
    disableStock && probe.hasSetupWraith && probe.setupWraithEnabled;

  const bloatToDisable: string[] = [];
  if (tier === 'balanced' || tier === 'max') {
    for (const p of probe.matchedSafePackages) {
      if (p.packageName !== launcherPkg && p.packageName !== probe.stockLauncher) {
        bloatToDisable.push(assertPackageName(p.packageName));
      }
    }
  }
  if (
    tier === 'max' &&
    probe.enabledPackages.includes(TV_RECOMMENDATIONS_PKG) &&
    !bloatToDisable.includes(TV_RECOMMENDATIONS_PKG)
  ) {
    bloatToDisable.push(TV_RECOMMENDATIONS_PKG);
  }
  const allowedModerate = new Set(probe.matchedModeratePackages.map((m) => m.packageName));
  for (const modPkg of opts.moderateOptInPackages) {
    if (allowedModerate.has(modPkg) && !bloatToDisable.includes(modPkg)) {
      bloatToDisable.push(assertPackageName(modPkg));
    }
  }

  const editionExtra =
    opts.edition === 'standard' || opts.edition === 'medium' || opts.edition === 'lite'
      ? ` --es aura_edition ${opts.edition}`
      : '';
  const startCmd = safeHomeActivity
    ? `am start -W -n ${safeHomeActivity}${editionExtra}`
    : `monkey -p ${launcherPkg} -c android.intent.category.LEANBACK_LAUNCHER 1`;

  const plannedCommands: string[] = [
    `adb install -r <verified:${opts.launcherEntry.id}@${opts.launcherEntry.version}>`,
    `cmd package query-activities -a android.intent.action.MAIN -c android.intent.category.HOME (verify ${launcherPkg})`,
    startCmd,
    `pidof ${launcherPkg} + foreground activity check (verify alive before disabling stock launcher)`,
  ];

  if (disableSetupWraith) {
    plannedCommands.push(`pm disable-user --user 0 ${GOOGLE_TV_SETUPWRAITH}`);
  }
  if (disableStock && probe.stockLauncher) {
    plannedCommands.push(`pm disable-user --user 0 ${probe.stockLauncher}`);
    plannedCommands.push('input keyevent 3 (settle + verify replacement launcher is foreground; auto-rollback on fail)');
  }
  for (const pkg of bloatToDisable) {
    plannedCommands.push(`pm disable-user --user 0 ${pkg}`);
  }
  plannedCommands.push(`settings put global window_animation_scale ${scales.window}`);
  plannedCommands.push(`settings put global transition_animation_scale ${scales.transition}`);
  plannedCommands.push(`settings put global animator_duration_scale ${scales.animator}`);
  const applyAdblockDns = adblockDns !== 'none' && probe.apiLevel >= 28;
  if (applyAdblockDns) {
    const dnsHost = ADBLOCK_DNS_HOSTNAMES[adblockDns];
    // Always write specifier BEFORE switching private_dns_mode to hostname
    plannedCommands.push(`settings put global private_dns_specifier ${dnsHost}`);
    plannedCommands.push('settings put global private_dns_mode hostname');
  }
  plannedCommands.push('pm trim-caches 999G');
  plannedCommands.push(`cmd package compile -m speed-profile -f ${launcherPkg}`);
  if (probe.mirroring.googleCastInstalled && !probe.mirroring.googleCastEnabled) {
    plannedCommands.push(`pm enable ${GOOGLE_CAST_PACKAGE} (restore Android built-in screen cast)`);
  }
  for (const app of opts.extraApps) {
    plannedCommands.push(`adb install -r <verified:${app.id}@${app.version}>`);
    if (AIRPLAY_RECEIVER_PACKAGES.includes(app.packageName)) {
      plannedCommands.push(`appops set ${app.packageName} SYSTEM_ALERT_WINDOW allow`);
      plannedCommands.push(`dumpsys deviceidle whitelist +${app.packageName}`);
    }
  }

  const securityReminder =
    'Turn off Network/USB Debugging in TV Developer Options after verifying your new launcher.';

  if (opts.dryRun) {
    return {
      dryRun: true,
      deviceId: probe.deviceId,
      probe,
      plannedCommands,
      homeVerified: false,
      rolledBack: false,
      disabledPackages: [],
      installedApps: [],
      rebootCheckRecommended: disableStock,
      securityReminder,
    };
  }

  // Step 2: Immutable baseline snapshot BEFORE any mutation
  log?.(`[2/6] Ensuring immutable baseline for device ${probe.deviceId}...`);
  const baseRes = await ensureImmutableBaseline(opts.backupsRoot, probe);
  log?.(baseRes.created ? `Created new baseline at ${baseRes.path}` : `Preserved original baseline at ${baseRes.path}`);

  // Step 3: Download, verify SHA-256 + signing certificate, and install replacement launcher
  log?.(`[3/6] Downloading & verifying ${opts.launcherEntry.name} (${opts.launcherEntry.version})...`);
  const launcherApkPath = await resolveApk(opts.launcherEntry, opts.cacheDir);
  const installRes = await runner.exec(['install', '-r', launcherApkPath], 120_000);
  if (installRes.exitCode !== 0 || !/success/i.test(installRes.stdout)) {
    throw new Error(`Launcher APK installation failed: ${installRes.stderr || installRes.stdout}`);
  }

  // Pre-disable verification 1: replacement launcher declares MAIN/HOME
  const candidates = await queryHomeCandidates(runner);
  if (!candidates.includes(launcherPkg)) {
    throw new Error(
      `Safety abort: "${launcherPkg}" is NOT registered as a MAIN/HOME candidate after install. Stock launcher was NOT touched.`,
    );
  }

  // Pre-disable verification 2: launch replacement & verify process AND foreground activity alive
  await runner.shell(startCmd);
  const pidRes = await runner.shell(`pidof ${launcherPkg}`);
  const fgBefore = await getForegroundActivity(runner);
  if (pidRes.exitCode !== 0 || !pidRes.stdout.trim() || !isLauncherForeground(fgBefore, launcherPkg)) {
    throw new Error(
      `Safety abort: "${launcherPkg}" did not stay alive in foreground after launch (pid="${pidRes.stdout.trim()}", fg="${fgBefore}"). Stock launcher was NOT touched.`,
    );
  }

  // Step 4: Disable setupwraith + stock launcher (Balanced / Max) & verify with keyevent 3 + settle poll
  const disabledPackages: string[] = [];
  let homeVerified = false;

  if (disableStock && probe.stockLauncher) {
    log?.('[4/6] Disabling stock launcher (+ setupwraith if present) and verifying HOME...');
    if (disableSetupWraith) {
      const okWraith = await runLoggedDisable(
        runner,
        opts.backupsRoot,
        probe.deviceId,
        'disable-setupwraith',
        GOOGLE_TV_SETUPWRAITH,
        log,
      );
      if (okWraith) disabledPackages.push(GOOGLE_TV_SETUPWRAITH);
    }

    const okStock = await runLoggedDisable(
      runner,
      opts.backupsRoot,
      probe.deviceId,
      'disable-stock-launcher',
      probe.stockLauncher,
      log,
    );
    if (!okStock) {
      log?.('[ROLLBACK] Failed to disable stock launcher cleanly; restoring baseline...');
      await executeRestore(runner, opts.backupsRoot, probe.deviceId, false, log);
      return {
        dryRun: false,
        deviceId: probe.deviceId,
        probe,
        plannedCommands,
        homeVerified: false,
        rolledBack: true,
        disabledPackages: [],
        installedApps: [opts.launcherEntry.id],
        rebootCheckRecommended: false,
        securityReminder,
      };
    }
    disabledPackages.push(probe.stockLauncher);

    await runner.shell('input keyevent 3');
    const settled = await pollForegroundAfterHome(runner, launcherPkg, sleepFn);
    if (!settled.matched) {
      log?.(
        `[ROLLBACK] HOME verification failed (expected "${launcherPkg}/...", observed "${settled.activeActivity}"). Rolling back automatically...`,
      );
      await executeRestore(runner, opts.backupsRoot, probe.deviceId, false, log);
      return {
        dryRun: false,
        deviceId: probe.deviceId,
        probe,
        plannedCommands,
        homeVerified: false,
        rolledBack: true,
        disabledPackages: [],
        installedApps: [opts.launcherEntry.id],
        rebootCheckRecommended: false,
        securityReminder,
      };
    }
    homeVerified = true;
  } else {
    log?.('[4/6] Light tier selected: stock launcher kept enabled (optional AccessibilityService can intercept HOME).');
  }

  // Step 5: Safe bloat disabling, animation scales, cache trim (999G), AOT compile
  log?.('[5/6] Applying safe debloat, animation tuning, and AOT compilation...');
  for (const pkg of bloatToDisable) {
    const ok = await runLoggedDisable(runner, opts.backupsRoot, probe.deviceId, `disable-${pkg}`, pkg, log);
    if (ok) disabledPackages.push(pkg);
  }

  const scaleOps: Array<[string, string, number]> = [
    ['window_animation_scale', scales.window, probe.animationScales.window],
    ['transition_animation_scale', scales.transition, probe.animationScales.transition],
    ['animator_duration_scale', scales.animator, probe.animationScales.animator],
  ];
  for (const [key, nextVal, origVal] of scaleOps) {
    const fwd = `settings put global ${key} ${nextVal}`;
    const undo = `settings put global ${key} ${origVal}`;
    await recordPreAction(opts.backupsRoot, probe.deviceId, `scale-${key}`, fwd, undo);
    const res = await runner.shell(fwd);
    await markActionStatus(opts.backupsRoot, probe.deviceId, `scale-${key}`, res.exitCode === 0 ? 'applied' : 'failed');
  }

  if (applyAdblockDns) {
    const dnsHost = ADBLOCK_DNS_HOSTNAMES[adblockDns];
    const origMode = probe.privateDns?.mode || '';
    const origSpec = probe.privateDns?.specifier || '';
    const undoMode = origMode
      ? `settings put global private_dns_mode ${origMode}`
      : 'settings delete global private_dns_mode';
    const undoSpec = origSpec
      ? `settings put global private_dns_specifier ${origSpec}`
      : 'settings delete global private_dns_specifier';

    // Always write specifier BEFORE enabling strict DoT hostname mode
    await recordPreAction(
      opts.backupsRoot,
      probe.deviceId,
      'adblock-dns-specifier',
      `settings put global private_dns_specifier ${dnsHost}`,
      undoSpec,
    );
    const sRes = await runner.shell(`settings put global private_dns_specifier ${dnsHost}`);
    await markActionStatus(opts.backupsRoot, probe.deviceId, 'adblock-dns-specifier', sRes.exitCode === 0 ? 'applied' : 'failed');

    await recordPreAction(
      opts.backupsRoot,
      probe.deviceId,
      'adblock-dns-mode',
      'settings put global private_dns_mode hostname',
      undoMode,
    );
    const mRes = await runner.shell('settings put global private_dns_mode hostname');
    await markActionStatus(opts.backupsRoot, probe.deviceId, 'adblock-dns-mode', mRes.exitCode === 0 ? 'applied' : 'failed');

    // Verify DoT port 853 connectivity works on this ISP/network; auto-revert DNS if blocked!
    const pingRes = await runner.shell('ping -c 1 -W 3 connectivitycheck.gstatic.com');
    if (pingRes.exitCode !== 0) {
      log?.('[warn] Private DNS connectivity check failed (port 853 may be blocked by ISP/router). Reverting Private DNS automatically...');
      await runner.shell(undoMode);
      await runner.shell(undoSpec);
    }
  }

  await runner.shell('pm trim-caches 999G');
  await runner.shell(`cmd package compile -m speed-profile -f ${launcherPkg}`, 60_000);

  // Ensure Android built-in Chromecast screen mirroring is healthy if present on TV
  if (probe.mirroring.googleCastInstalled && !probe.mirroring.googleCastEnabled) {
    log?.('[mirror] Re-enabling built-in Google Cast receiver for Android screen mirroring...');
    await recordPreAction(
      opts.backupsRoot,
      probe.deviceId,
      'enable-google-cast',
      `pm enable ${GOOGLE_CAST_PACKAGE}`,
      `pm disable-user --user 0 ${GOOGLE_CAST_PACKAGE}`,
    );
    const castRes = await runner.shell(`pm enable ${GOOGLE_CAST_PACKAGE}`);
    await markActionStatus(opts.backupsRoot, probe.deviceId, 'enable-google-cast', castRes.exitCode === 0 ? 'applied' : 'failed');
  }

  // Step 6: Optional extra verified apps (incl. AirPlay/DLNA Mirroring & LocalSend) + AOT speed-profile compile
  const installedApps = [opts.launcherEntry.id];
  if (opts.extraApps.length > 0) {
    log?.(`[6/6] Installing ${opts.extraApps.length} verified extra app(s)...`);
    for (const app of opts.extraApps) {
      const apkPath = await resolveApk(app, opts.cacheDir);
      const res = await runner.exec(['install', '-r', apkPath], 120_000);
      if (res.exitCode === 0 && /success/i.test(res.stdout)) {
        installedApps.push(app.id);
        const safeAppPkg = assertPackageName(app.packageName);
        await runner.shell(`cmd package compile -m speed-profile -f ${safeAppPkg}`, 60_000);
        if (AIRPLAY_RECEIVER_PACKAGES.includes(safeAppPkg)) {
          log?.(`[mirror] Configuring auto-popup overlay & background AirPlay/DLNA listener for ${safeAppPkg}...`);
          await runner.shell(`appops set ${safeAppPkg} SYSTEM_ALERT_WINDOW allow`);
          await runner.shell(`dumpsys deviceidle whitelist +${safeAppPkg}`);
          await runner.shell(`monkey -p ${safeAppPkg} -c android.intent.category.LEANBACK_LAUNCHER 1`);
          await sleepFn(600);
          await runner.shell('input keyevent 3');
        }
      } else {
        log?.(`[warn] Extra app ${app.id} failed to install: ${res.stderr || res.stdout}`);
      }
    }
  }

  log?.(`[DONE] ${securityReminder}`);

  return {
    dryRun: false,
    deviceId: probe.deviceId,
    probe,
    plannedCommands,
    homeVerified,
    rolledBack: false,
    disabledPackages,
    installedApps,
    rebootCheckRecommended: disableStock,
    securityReminder,
  };
}

export async function verifyPostReboot(
  runner: AdbRunner,
  expectedLauncherPkg: string,
  backupsRoot: string,
  deviceId: string,
  onLog?: (line: string) => void,
  sleepFn: (ms: number) => Promise<void> = defaultSleep,
): Promise<{ ok: boolean; rolledBack: boolean; activeActivity: string }> {
  const pkg = assertPackageName(expectedLauncherPkg);
  await runner.shell('input keyevent 3');
  const settled = await pollForegroundAfterHome(runner, pkg, sleepFn);
  if (settled.matched) {
    onLog?.(`[verify-reboot] PASS: "${pkg}" persisted after reboot (${settled.activeActivity}).`);
    return { ok: true, rolledBack: false, activeActivity: settled.activeActivity };
  }
  onLog?.(
    `[verify-reboot] FAIL: expected "${pkg}/...", got "${settled.activeActivity}". Triggering automatic rollback...`,
  );
  await executeRestore(runner, backupsRoot, deviceId, false, onLog);
  return { ok: false, rolledBack: true, activeActivity: settled.activeActivity };
}

import type { AdbRunner } from '../adb/runner.js';
import { loadProfilesForDevice, type DebloatEntry } from './profiles.js';

export const GOOGLE_TV_LAUNCHER = 'com.google.android.apps.tv.launcherx';
export const ANDROID_TV_LAUNCHER = 'com.google.android.tvlauncher';
export const GOOGLE_TV_SETUPWRAITH = 'com.google.android.tungsten.setupwraith';
export const GOOGLE_CAST_PACKAGE = 'com.google.android.apps.mediashell';

export const AIRPLAY_RECEIVER_PACKAGES = [
  'com.weenas.castbay',
  'io.github.litecast',
  'io.github.jqssun.airplay',
];

export const KNOWN_MIRACAST_PACKAGES = [
  'com.hisilicon.miracast',
  'com.amlogic.miracast',
  'com.droidlogic.miracast',
  'com.realtek.wfd',
  'com.mediatek.wfd',
  'com.tcl.wfd',
  'com.xiaomi.mitv.wfd',
  'com.sony.dtv.wfd',
  'com.android.wifidisplay',
];

const KNOWN_STOCK_LAUNCHERS = [
  GOOGLE_TV_LAUNCHER,
  ANDROID_TV_LAUNCHER,
  'com.mitv.tvhome',
  'com.mitv.tvhome.atv',
  'com.tcl.home',
  'com.android.launcher3',
];

const PLACEHOLDER_SERIALS = new Set([
  '',
  'unknown',
  'null',
  'none',
  '0123456789abcdef',
  '0000000000000000',
  '1234567890abcdef',
]);

export interface DeviceProbeReport {
  deviceId: string;
  serialSource: 'ro.serialno' | 'android_id';
  manufacturer: string;
  model: string;
  androidRelease: string;
  apiLevel: number;
  abi: string;
  ramTotalMb: number;
  ramAvailableMb: number;
  homeCandidates: string[];
  stockLauncher: string | null;
  hasSetupWraith: boolean;
  setupWraithEnabled: boolean;
  enabledPackages: string[];
  disabledPackages: string[];
  matchedProfileIds: string[];
  matchedSafePackages: DebloatEntry[];
  matchedModeratePackages: DebloatEntry[];
  animationScales: {
    window: number;
    transition: number;
    animator: number;
  };
  privateDns?: {
    mode: string;
    specifier: string;
  };
  mirroring: {
    googleCastInstalled: boolean;
    googleCastEnabled: boolean;
    miracastPackage: string | null;
    airPlayReceiverPackage: string | null;
    recommendedEdition: 'standard' | 'medium' | 'lite';
  };
}

function cleanProp(raw: string): string {
  return raw.trim().replace(/\r/g, '');
}

function isValidDeviceId(candidate: string): boolean {
  const normalized = candidate.trim().toLowerCase();
  if (PLACEHOLDER_SERIALS.has(normalized)) return false;
  return /^[a-z0-9._-]{4,128}$/i.test(candidate.trim());
}

function parsePackageList(output: string): string[] {
  const pkgs: string[] = [];
  for (const line of output.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.startsWith('package:')) {
      pkgs.push(trimmed.slice('package:'.length).trim());
    }
  }
  return pkgs.sort();
}

function parseHomeCandidates(output: string): string[] {
  const found = new Set<string>();
  const pkgRegex = /packageName=([a-zA-Z0-9._]+)/g;
  for (const match of output.matchAll(pkgRegex)) {
    found.add(match[1]);
  }
  const compRegex = /\b([a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_]+)+)\/[a-zA-Z0-9_.$]+/g;
  for (const match of output.matchAll(compRegex)) {
    found.add(match[1]);
  }
  return [...found];
}

function parseMemInfo(output: string): { totalMb: number; availableMb: number } {
  const totalMatch = /MemTotal:\s+(\d+)\s+kB/i.exec(output);
  const availMatch = /MemAvailable:\s+(\d+)\s+kB/i.exec(output);
  const totalKb = totalMatch ? Number(totalMatch[1]) : 0;
  const availKb = availMatch ? Number(availMatch[1]) : 0;
  return {
    totalMb: Math.round(totalKb / 1024),
    availableMb: Math.round(availKb / 1024),
  };
}

function parseScale(raw: string): number {
  const trimmed = cleanProp(raw);
  if (!trimmed || trimmed === 'null') return 1.0;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : 1.0;
}

export async function probeDevice(
  runner: AdbRunner,
  profilesDir?: string,
): Promise<DeviceProbeReport> {
  const serialRaw = cleanProp((await runner.shell('getprop ro.serialno')).stdout);
  let deviceId = '';
  let serialSource: 'ro.serialno' | 'android_id' = 'ro.serialno';

  if (isValidDeviceId(serialRaw)) {
    deviceId = serialRaw;
  } else {
    const androidIdRaw = cleanProp((await runner.shell('settings get secure android_id')).stdout);
    if (isValidDeviceId(androidIdRaw)) {
      deviceId = androidIdRaw;
      serialSource = 'android_id';
    } else {
      throw new Error(
        `Could not determine a stable device identifier (ro.serialno="${serialRaw}", android_id="${androidIdRaw}"). Refusing to key backups by IP.`,
      );
    }
  }

  const [
    mfgRes,
    modelRes,
    relRes,
    sdkRes,
    abiRes,
    memRes,
    homeRes,
    enabledRes,
    disabledRes,
    winScaleRes,
    transScaleRes,
    animScaleRes,
    dnsModeRes,
    dnsSpecRes,
  ] = await Promise.all([
    runner.shell('getprop ro.product.manufacturer'),
    runner.shell('getprop ro.product.model'),
    runner.shell('getprop ro.build.version.release'),
    runner.shell('getprop ro.build.version.sdk'),
    runner.shell('getprop ro.product.cpu.abi'),
    runner.shell('cat /proc/meminfo'),
    runner.shell('cmd package query-activities -a android.intent.action.MAIN -c android.intent.category.HOME'),
    runner.shell('pm list packages -e'),
    runner.shell('pm list packages -d'),
    runner.shell('settings get global window_animation_scale'),
    runner.shell('settings get global transition_animation_scale'),
    runner.shell('settings get global animator_duration_scale'),
    runner.shell('settings get global private_dns_mode'),
    runner.shell('settings get global private_dns_specifier'),
  ]);

  let homeCandidates = parseHomeCandidates(homeRes.stdout);
  if (homeCandidates.length === 0) {
    const fallbackHome = await runner.shell(
      'pm query-intent-activities -a android.intent.action.MAIN -c android.intent.category.HOME',
    );
    homeCandidates = parseHomeCandidates(fallbackHome.stdout);
  }

  const manufacturer = cleanProp(mfgRes.stdout) || 'Unknown';
  const model = cleanProp(modelRes.stdout) || 'Unknown';
  const androidRelease = cleanProp(relRes.stdout) || 'Unknown';
  const apiLevel = Number(cleanProp(sdkRes.stdout)) || 0;
  const abi = cleanProp(abiRes.stdout) || 'unknown';
  const mem = parseMemInfo(memRes.stdout);

  if (enabledRes.exitCode !== 0 || disabledRes.exitCode !== 0) {
    throw new Error(
      `Failed to read TV package list cleanly (enabled exit=${enabledRes.exitCode}, disabled exit=${disabledRes.exitCode}). Aborting to avoid incomplete baseline.`,
    );
  }
  const enabledPackages = parsePackageList(enabledRes.stdout);
  if (enabledPackages.length === 0) {
    throw new Error(
      'TV package list returned 0 enabled packages. Aborting to prevent poisoning baseline.json.',
    );
  }
  const disabledPackages = parsePackageList(disabledRes.stdout);
  const enabledSet = new Set(enabledPackages);
  const allKnownPackages = new Set([...enabledPackages, ...disabledPackages]);

  const stockLauncher =
    KNOWN_STOCK_LAUNCHERS.find((pkg) => allKnownPackages.has(pkg)) ??
    homeCandidates[0] ??
    null;

  const hasSetupWraith = allKnownPackages.has(GOOGLE_TV_SETUPWRAITH);
  const setupWraithEnabled = enabledSet.has(GOOGLE_TV_SETUPWRAITH);

  const { profileIds, entries } = await loadProfilesForDevice(
    manufacturer,
    allKnownPackages.has(GOOGLE_TV_LAUNCHER),
    profilesDir,
  );

  const matchedSafePackages = entries.filter(
    (e) => e.tier === 'safe' && enabledSet.has(e.packageName) && e.packageName !== GOOGLE_CAST_PACKAGE,
  );
  const matchedModeratePackages = entries.filter(
    (e) => e.tier === 'moderate' && enabledSet.has(e.packageName) && e.packageName !== GOOGLE_CAST_PACKAGE,
  );

  const googleCastInstalled = allKnownPackages.has(GOOGLE_CAST_PACKAGE);
  const googleCastEnabled = enabledSet.has(GOOGLE_CAST_PACKAGE);
  const miracastPackage = KNOWN_MIRACAST_PACKAGES.find((p) => enabledSet.has(p)) ?? null;
  const airPlayReceiverPackage = AIRPLAY_RECEIVER_PACKAGES.find((p) => enabledSet.has(p)) ?? null;
  const recommendedEdition: 'standard' | 'medium' | 'lite' =
    (mem.totalMb > 0 && mem.totalMb <= 1536) || (apiLevel > 0 && apiLevel < 23)
      ? 'lite'
      : mem.totalMb >= 2200 && (apiLevel === 0 || apiLevel >= 28)
        ? 'standard'
        : 'medium';

  return {
    deviceId,
    serialSource,
    manufacturer,
    model,
    androidRelease,
    apiLevel,
    abi,
    ramTotalMb: mem.totalMb,
    ramAvailableMb: mem.availableMb,
    homeCandidates,
    stockLauncher,
    hasSetupWraith,
    setupWraithEnabled,
    enabledPackages,
    disabledPackages,
    matchedProfileIds: profileIds,
    matchedSafePackages,
    matchedModeratePackages,
    animationScales: {
      window: parseScale(winScaleRes.stdout),
      transition: parseScale(transScaleRes.stdout),
      animator: parseScale(animScaleRes.stdout),
    },
    privateDns:
      apiLevel >= 28
        ? {
            mode: (() => {
              const v = cleanProp(dnsModeRes.stdout);
              return !v || v === 'null' ? '' : v;
            })(),
            specifier: (() => {
              const v = cleanProp(dnsSpecRes.stdout);
              return !v || v === 'null' ? '' : v;
            })(),
          }
        : undefined,
    mirroring: {
      googleCastInstalled,
      googleCastEnabled,
      miracastPackage,
      airPlayReceiverPackage,
      recommendedEdition,
    },
  };
}

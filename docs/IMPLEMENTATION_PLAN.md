# AuraTV OS Suite Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build `aura-tv-os` — a standalone, security-hardened, 4-stage Smart TV transformation suite combining a read-only TV probe (`tv-probe`), a reversible Anti-Brick ADB optimization CLI (`tv-cli`), an offline Apple TV-style launcher forked from `margantcovka/androidtv-launcher` (`launcher-tv`), and a hardened local 1-click web studio (`tv-studio`).

**Architecture:** A standalone Git repository (`aura-tv-os/`) organized into three clean layers built in 4 verifiable phases: (1) `tv-engine/` (Node.js + TypeScript) providing Auto-ADB, mDNS discovery, read-only probing, immutable serial-keyed baselines with pre-execution WAL changelogs, pinned SHA-256 + signing-certificate APK verification, and a post-disable `keyevent 3` + reboot verification loop with automatic rollback; (2) `launcher-tv/` (Kotlin + Jetpack Compose using standard `androidx.compose.foundation` + `androidx.tv:tv-material`) forked from `margantcovka/androidtv-launcher` with weather/`INTERNET` stripped, Arabic RTL + Frosted Glass Dock + `resolveActivity`-guarded Control Center + Stock/Settings escape hatch added, and fail-fast release signing in GitHub Actions; (3) `tv-studio/` wrapping `tv-engine/` over a `127.0.0.1`-only HTTP server with `Host`/`Origin` enforcement and per-session CSRF tokens.

**Tech Stack:** Node.js 20+, TypeScript 5+, Vitest, Express (local `127.0.0.1` only), ADB (`platform-tools`), Kotlin, Jetpack Compose (`androidx.compose.foundation` 1.7+, `androidx.tv:tv-material`, DataStore Preferences, `TvInputManager`), GitHub Actions CI.

**Spec:** [docs/superpowers/specs/2026-12-25-auratv-suite-design.md](file:///c:/Users/rfgrt/Downloads/project-bolt-sb1-nkhtybuz/docs/superpowers/specs/2026-12-25-auratv-suite-design.md)

## Global Constraints

- Standalone public Git/GitHub repository at `aura-tv-os/` (its own `.git` root so `.github/workflows/*.yml` executes on GitHub Actions).
- Target Android TV / Google TV / AOSP Smart TV API 26–34+ without Root, Bootloader unlock, or ROM flashing.
- `AuraTV Launcher` v1 is **100% offline**: zero `android.permission.INTERNET`, zero weather widgets or telemetry.
- No deprecated `androidx.tv:tv-foundation` lazy list components; use standard `androidx.compose.foundation` (`1.7.0+`) + `androidx.tv:tv-material`.
- Zero committed signing keystores in the repository; release CI MUST fail fast if `KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, or `KEY_PASSWORD` is missing; debug CI builds MUST use `applicationIdSuffix ".debug"`.
- Zero "fetch latest APK" downloads; every catalog entry in `presets/catalog-manifest.json` MUST pin `version`, `url`, `sha256`, `certSha256`, `license`, and `defaultSelected`. `SmartTube` MUST be `defaultSelected: false`; `Projectivy` MUST be labeled `closed-source/freemium` and `defaultSelected: false`.
- Backups MUST be keyed by stable device ID (`ro.serialno` with `android_id` fallback, never IP), with one immutable `baseline.json` per device and a pre-execution `changelog.jsonl`.
- Anti-Brick verification loop: pre-disable `pm query-intent-activities` + `am start` alive check; disable stock launcher AND `com.google.android.tungsten.setupwraith` (when present); post-disable `input keyevent 3` foreground check + post-reboot verification with automatic rollback on failure.
- `pm trim-caches 999G` MUST include size; Max Speed MUST keep `animator_duration_scale` at `0.5` (only window/transition go to `0.0`); `moderate` packages NEVER disable automatically without explicit per-package opt-in.
- Local web server (`tv-studio`) MUST bind strictly to `127.0.0.1`, validate `Host` and `Origin`, require per-session `X-Aura-Token`, and display a post-success reminder to disable TV Network/USB Debugging.

## Review Focus

1. **Missing/placeholder `ro.serialno` on budget AOSP TVs (`""`, `"unknown"`, `"0123456789ABCDEF"`):** Must fall back deterministically to `settings get secure android_id` (and reject empty IDs) instead of colliding backups under `"unknown"` or IP — pinned in **Task 2** and **Task 3**.
2. **Mid-transform ADB/Wi-Fi drop after disabling stock launcher before verification completes:** Pre-execution WAL entries in `changelog.jsonl` must enable `restore` to re-enable stock launcher + `setupwraith` cleanly on reconnect — pinned in **Task 3** and **Task 5**.
3. **Browser CSRF / DNS rebinding attacks against `http://127.0.0.1:4177`:** Requests with foreign `Host`, foreign/missing `Origin`, or invalid `X-Aura-Token` must return `403 Forbidden` before touching ADB — pinned in **Task 9**.
4. **Compromised APK (wrong SHA-256 or swapped signing certificate like SmartTube incident):** Verifier must fail before `adb install` and unlink the unverified file — pinned in **Task 4**.
5. **Android 11+ Wireless Debugging ephemeral port mismatch (`adb pair` port != connect port):** mDNS parser must isolate `_adb-tls-connect._tcp` IPv4 `host:port` and ignore `_adb-tls-pairing._tcp` — pinned in **Task 1**.

---

## File Structure

```text
aura-tv-os/                                  # Standalone Git/GitHub repo root
├── .gitignore
├── package.json                             # Workspace scripts (build, test, probe, cli, studio)
├── tsconfig.json
├── vitest.config.ts
├── README.md
├── Start-AuraTV-Studio.bat                  # Windows 1-click launcher opening 127.0.0.1 + token
├── .github/
│   └── workflows/
│       └── build-apk.yml                    # PR debug APK + strict fail-fast signed Release APK
├── docs/
│   └── SIGNING_AND_BENCHMARK.md             # Offline keystore guide + real-TV RAM/boot benchmarks
├── presets/
│   ├── catalog-manifest.json                # Pinned APKs (version, sha256, certSha256, license)
│   └── debloat-profiles/
│       ├── google_tv.json
│       ├── android_tv_generic.json
│       ├── tcl.json
│       ├── xiaomi.json
│       ├── sony.json
│       ├── philips.json
│       ├── hisense_android.json
│       └── aosp_generic.json
├── tv-engine/
│   ├── src/
│   │   ├── adb/
│   │   │   ├── runner.ts                    # AdbRunner interface, ExecAdbRunner, bootstrapAdb()
│   │   │   └── discovery.ts                 # parseMdnsServices(), pairDevice(), connectDevice()
│   │   ├── probe/
│   │   │   ├── profiles.ts                  # Load & match brand debloat profiles (safe/moderate)
│   │   │   └── tv-probe.ts                  # Read-only device probe + dry-run matcher
│   │   ├── safety/
│   │   │   └── baseline-store.ts            # Immutable baseline.json + WAL changelog.jsonl + restore
│   │   ├── catalog/
│   │   │   └── apk-verifier.ts              # SHA-256 + APK v1/v2/v3 signing cert fingerprint check
│   │   ├── optimizer/
│   │   │   └── transform-engine.ts          # Anti-Brick loop, setupwraith, tiers, dry-run, rollback
│   │   └── cli/
│   │       └── index.ts                     # CLI: probe | transform | verify-reboot | restore
│   └── tests/
│       ├── adb-discovery.test.ts
│       ├── tv-probe.test.ts
│       ├── baseline-store.test.ts
│       ├── apk-verifier.test.ts
│       └── transform-engine.test.ts
├── tv-studio/
│   ├── src/
│   │   ├── security.ts                      # 127.0.0.1 bind, Host/Origin validator, session token
│   │   └── server.ts                        # Hardened Express API + SSE logs over tv-engine
│   ├── public/
│   │   ├── index.html                       # Bilingual Arabic RTL / English LTR 1-click UI
│   │   ├── styles.css                       # Apple TV dark glass styling
│   │   └── app.js                           # Token-authenticated client + dry-run + debug-off reminder
│   └── tests/
│       └── server-security.test.ts
└── launcher-tv/                             # Audited Fork of margantcovka/androidtv-launcher
    ├── app/build.gradle.kts                 # No tv-foundation, .debug suffix, strict release signing
    ├── app/src/main/AndroidManifest.xml     # Zero INTERNET, <queries>, HOME intent, optional Light A11y
    ├── app/src/main/res/
    │   ├── values/strings.xml               # English strings
    │   └── values-ar/strings.xml            # Full Arabic RTL strings
    └── app/src/main/java/com/auratv/launcher/
        ├── data/PrefsStore.kt               # DataStore: pinned dock, hidden apps, theme, language
        ├── data/AppRepository.kt            # Leanback + Sideloaded apps + TvInputManager HDMI inputs
        ├── ui/TopShelf.kt                   # Offline dynamic backdrop + clock + date
        ├── ui/GlassDock.kt                  # Apple TV Frosted Glass Dock (1.08x focus + glow)
        ├── ui/ControlCenter.kt              # resolveActivity-guarded settings, RAM meter, themes, RTL
        ├── ui/EscapeHatch.kt                # On-TV Stock Launcher / System Settings safe fallback
        └── service/LightHomeAccessibilityService.kt  # Opt-in Light-mode HOME intercept only
```

---

## Phase 1: Standalone Repo Scaffold & Read-Only TV Probe (`tv-probe`)

### Task 1: Repository Scaffold, Auto-ADB Bootstrap & mDNS Discovery

**Files:**
- Create: `aura-tv-os/package.json`
- Create: `aura-tv-os/tsconfig.json`
- Create: `aura-tv-os/vitest.config.ts`
- Create: `aura-tv-os/.gitignore`
- Create: `aura-tv-os/tv-engine/src/adb/runner.ts`
- Create: `aura-tv-os/tv-engine/src/adb/discovery.ts`
- Test: `aura-tv-os/tv-engine/tests/adb-discovery.test.ts`

**Interfaces:**
- Consumes: Node.js `child_process`, `fs`, `crypto`, `https`
- Produces:
  - `AdbResult = { stdout: string; stderr: string; exitCode: number }`
  - `AdbRunner = { exec(args: string[], timeoutMs?: number): Promise<AdbResult>; shell(cmd: string, timeoutMs?: number): Promise<AdbResult>; serial?: string }`
  - `ExecAdbRunner` class + `resolveAdbBinary(toolsDir?: string): Promise<string>` + `bootstrapAdb(toolsDir: string): Promise<string>`
  - `MdnsEndpoint = { serviceName: string; serviceType: '_adb-tls-connect._tcp' | '_adb-tls-pairing._tcp'; host: string; port: number }`
  - `parseMdnsServices(output: string): MdnsEndpoint[]`
  - `selectConnectEndpoint(endpoints: MdnsEndpoint[]): MdnsEndpoint | null`
  - `pairAndConnectWireless(runner: AdbRunner, pairTarget: string, pairCode: string): Promise<string>`

- [ ] **Step 1: Initialize standalone repo & Node/TypeScript/Vitest config**

Initialize `git init` inside `aura-tv-os/`, create `package.json` (TypeScript, Vitest, Express, tsx), `tsconfig.json` (ESM/NodeNext, strict mode), `vitest.config.ts`, and `.gitignore` (ignoring `node_modules/`, `dist/`, `.tools/`, `.cache/`, `backups/`, `*.jks`, `*.keystore`).

- [ ] **Step 2: Write failing tests for mDNS connect-port selection & pairing flow (Review Focus #5)**

```ts
// aura-tv-os/tv-engine/tests/adb-discovery.test.ts
import { describe, it, expect } from 'vitest';
import { parseMdnsServices, selectConnectEndpoint, pairAndConnectWireless } from '../src/adb/discovery.js';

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
        if (args[0] === 'pair') return { stdout: 'Successfully paired to 192.168.1.45:37123', stderr: '', exitCode: 0 };
        if (args[0] === 'mdns') return { stdout: 'adb-1\t_adb-tls-connect._tcp\t192.168.1.45:41289', stderr: '', exitCode: 0 };
        if (args[0] === 'connect') return { stdout: 'connected to 192.168.1.45:41289', stderr: '', exitCode: 0 };
        return { stdout: '', stderr: '', exitCode: 1 };
      },
      shell: async () => ({ stdout: '', stderr: '', exitCode: 0 }),
    };
    const target = await pairAndConnectWireless(mockRunner, '192.168.1.45:37123', '482910');
    expect(target).toBe('192.168.1.45:41289');
    expect(calls.map(c => c[0])).toEqual(['pair', 'mdns', 'connect']);
  });
});
```

- [ ] **Step 3: Run tests to verify they fail**

Run: `npm --prefix aura-tv-os test -- tv-engine/tests/adb-discovery.test.ts`
Expected: FAIL (module not found)

- [ ] **Step 4: Implement `runner.ts` and `discovery.ts`**

- In `runner.ts`: implement `AdbRunner`, `ExecAdbRunner` (uses `execFile` with explicit arg arrays — never shell string interpolation!), `resolveAdbBinary` (checks `PATH`, then `.tools/platform-tools/adb.exe`), and `bootstrapAdb` (downloads `https://dl.google.com/android/repository/platform-tools-latest-windows.zip` on Windows or OS-matched zip, extracts to `.tools/platform-tools/`, verifies `adb version` exits 0).
- In `discovery.ts`: implement `parseMdnsServices`, `selectConnectEndpoint` (strictly prefers IPv4 `_adb-tls-connect._tcp`), `pairAndConnectWireless`, and `connectDevice(runner, target)`.

- [ ] **Step 5: Run tests to verify they pass**

Run: `npm --prefix aura-tv-os test -- tv-engine/tests/adb-discovery.test.ts`
Expected: PASS (2/2)

- [ ] **Step 6: Commit**

```bash
git -C aura-tv-os add .
git -C aura-tv-os commit -m "feat(adb): scaffold repo, auto-adb bootstrap, and mDNS discovery"
```

---

### Task 2: Brand Debloat Profiles & Read-Only TV Probe (`tv-probe`)

**Files:**
- Create: `aura-tv-os/presets/debloat-profiles/google_tv.json`
- Create: `aura-tv-os/presets/debloat-profiles/android_tv_generic.json`
- Create: `aura-tv-os/presets/debloat-profiles/tcl.json`
- Create: `aura-tv-os/presets/debloat-profiles/xiaomi.json`
- Create: `aura-tv-os/presets/debloat-profiles/sony.json`
- Create: `aura-tv-os/presets/debloat-profiles/philips.json`
- Create: `aura-tv-os/presets/debloat-profiles/hisense_android.json`
- Create: `aura-tv-os/presets/debloat-profiles/aosp_generic.json`
- Create: `aura-tv-os/tv-engine/src/probe/profiles.ts`
- Create: `aura-tv-os/tv-engine/src/probe/tv-probe.ts`
- Test: `aura-tv-os/tv-engine/tests/tv-probe.test.ts`

**Interfaces:**
- Consumes: `AdbRunner` from Task 1
- Produces:
  - `DebloatEntry = { packageName: string; tier: 'safe' | 'moderate'; labelAr: string; labelEn: string; warningAr?: string; warningEn?: string }`
  - `DeviceProbeReport = { deviceId: string; serialSource: 'ro.serialno' | 'android_id'; manufacturer: string; model: string; androidRelease: string; apiLevel: number; abi: string; ramTotalMb: number; ramAvailableMb: number; homeCandidates: string[]; stockLauncher: string | null; hasSetupWraith: boolean; setupWraithEnabled: boolean; enabledPackages: string[]; disabledPackages: string[]; matchedProfileIds: string[]; matchedSafePackages: DebloatEntry[]; matchedModeratePackages: DebloatEntry[]; animationScales: { window: number; transition: number; animator: number } }`
  - `probeDevice(runner: AdbRunner, profilesDir?: string): Promise<DeviceProbeReport>`
  - `loadProfilesForDevice(manufacturer: string, hasLauncherX: boolean, profilesDir?: string): { profileIds: string[]; entries: DebloatEntry[] }`

- [ ] **Step 1: Write failing tests for read-only probe, serial fallback (Review Focus #1), and `setupwraith` detection**

```ts
// aura-tv-os/tv-engine/tests/tv-probe.test.ts
import { describe, it, expect } from 'vitest';
import { probeDevice } from '../src/probe/tv-probe.js';

describe('tv-probe read-only inspection', () => {
  it('falls back to android_id when ro.serialno is unknown and never executes write commands', async () => {
    const executed: string[] = [];
    const mockRunner = {
      exec: async () => ({ stdout: '', stderr: '', exitCode: 0 }),
      shell: async (cmd: string) => {
        executed.push(cmd);
        if (cmd === 'getprop ro.serialno') return { stdout: 'unknown\n', stderr: '', exitCode: 0 };
        if (cmd === 'settings get secure android_id') return { stdout: 'a1b2c3d4e5f67890\n', stderr: '', exitCode: 0 };
        if (cmd === 'getprop ro.product.manufacturer') return { stdout: 'TCL\n', stderr: '', exitCode: 0 };
        if (cmd === 'getprop ro.product.model') return { stdout: 'BeyondTV4\n', stderr: '', exitCode: 0 };
        if (cmd === 'getprop ro.build.version.release') return { stdout: '11\n', stderr: '', exitCode: 0 };
        if (cmd === 'getprop ro.build.version.sdk') return { stdout: '30\n', stderr: '', exitCode: 0 };
        if (cmd === 'getprop ro.product.cpu.abi') return { stdout: 'armeabi-v7a\n', stderr: '', exitCode: 0 };
        if (cmd.includes('/proc/meminfo')) return { stdout: 'MemTotal: 1843200 kB\nMemAvailable: 512000 kB\n', stderr: '', exitCode: 0 };
        if (cmd.includes('query-activities')) return { stdout: 'packageName=com.google.android.apps.tv.launcherx\n', stderr: '', exitCode: 0 };
        if (cmd === 'pm list packages -e') return { stdout: 'package:com.google.android.apps.tv.launcherx\npackage:com.google.android.tungsten.setupwraith\npackage:com.google.android.tvrecommendations\n', stderr: '', exitCode: 0 };
        if (cmd === 'pm list packages -d') return { stdout: '', stderr: '', exitCode: 0 };
        if (cmd.startsWith('settings get global')) return { stdout: '1.0\n', stderr: '', exitCode: 0 };
        return { stdout: '', stderr: '', exitCode: 0 };
      },
    };
    const report = await probeDevice(mockRunner);
    expect(report.deviceId).toBe('a1b2c3d4e5f67890');
    expect(report.serialSource).toBe('android_id');
    expect(report.hasSetupWraith).toBe(true);
    expect(report.setupWraithEnabled).toBe(true);
    expect(report.stockLauncher).toBe('com.google.android.apps.tv.launcherx');
    expect(executed.some(c => /\b(disable-user|enable|put|install|uninstall)\b/.test(c))).toBe(false);
  });

  it('throws descriptive error when both ro.serialno and android_id are empty/placeholder', async () => {
    const mockRunner = {
      exec: async () => ({ stdout: '', stderr: '', exitCode: 0 }),
      shell: async () => ({ stdout: 'unknown\n', stderr: '', exitCode: 0 }),
    };
    await expect(probeDevice(mockRunner)).rejects.toThrow(/device identifier/i);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm --prefix aura-tv-os test -- tv-engine/tests/tv-probe.test.ts`
Expected: FAIL

- [ ] **Step 3: Create brand debloat profile JSON files and implement `profiles.ts` & `tv-probe.ts`**

- Author the 8 profile JSON files in `presets/debloat-profiles/` with strictly verified `safe` vs `moderate` classifications (never including Settings, Wi-Fi, Bluetooth, HDMI/TV Input, Play Services core, or Remote Pairing; explicitly tagging Google Assistant/Voice Search and optional OEM utilities as `moderate` with Arabic + English warnings).
- Implement `tv-probe.ts`: strictly read-only commands; reject placeholder serials (`""`, `"unknown"`, `"0123456789ABCDEF"`, `"null"`); fallback to `settings get secure android_id`; query HOME candidates via `cmd package query-activities -a android.intent.action.MAIN -c android.intent.category.HOME` (with `pm` fallback); detect `com.google.android.apps.tv.launcherx`, `com.google.android.tvlauncher`, and `com.google.android.tungsten.setupwraith`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm --prefix aura-tv-os test -- tv-engine/tests/tv-probe.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git -C aura-tv-os add presets/debloat-profiles tv-engine/src/probe tv-engine/tests/tv-probe.test.ts
git -C aura-tv-os commit -m "feat(probe): add read-only TV probe and brand-aware safe/moderate profiles"
```

---

## Phase 2: Safe Reversible Transformation Engine (`tv-cli`)

### Task 3: Immutable Baseline Snapshot & Pre-Execution WAL Changelog (`safety-store`)

**Files:**
- Create: `aura-tv-os/tv-engine/src/safety/baseline-store.ts`
- Test: `aura-tv-os/tv-engine/tests/baseline-store.test.ts`

**Interfaces:**
- Consumes: `AdbRunner` (Task 1), `DeviceProbeReport` (Task 2)
- Produces:
  - `BaselineSnapshot` (immutable schema saved once to `backups/<deviceId>/baseline.json`)
  - `ChangelogEntry = { timestamp: string; op: string; forwardCmd: string; undoCmd: string; status: 'pending' | 'applied' | 'failed' }`
  - `ensureImmutableBaseline(backupsRoot: string, probe: DeviceProbeReport): Promise<{ path: string; created: boolean; baseline: BaselineSnapshot }>`
  - `recordPreAction(backupsRoot: string, deviceId: string, op: string, forwardCmd: string, undoCmd: string): Promise<void>`
  - `markActionStatus(backupsRoot: string, deviceId: string, op: string, status: 'applied' | 'failed'): Promise<void>`
  - `buildRestoreCommands(backupsRoot: string, deviceId: string): Promise<string[]>`
  - `executeRestore(runner: AdbRunner, backupsRoot: string, deviceId: string, dryRun?: boolean): Promise<{ commands: string[]; restored: boolean }>`

- [ ] **Step 1: Write failing tests for immutable baseline & mid-run crash recovery (Review Focus #1 & #2)**

```ts
// aura-tv-os/tv-engine/tests/baseline-store.test.ts
import { describe, it, expect } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { ensureImmutableBaseline, recordPreAction, buildRestoreCommands } from '../src/safety/baseline-store.js';

describe('immutable baseline and WAL changelog', () => {
  it('never overwrites baseline.json on a second transform run', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'auratv-'));
    const probe1 = { deviceId: 'SER123', enabledPackages: ['com.google.android.apps.tv.launcherx'], disabledPackages: [], animationScales: { window: 1, transition: 1, animator: 1 }, stockLauncher: 'com.google.android.apps.tv.launcherx', hasSetupWraith: true, setupWraithEnabled: true } as any;
    const probe2 = { ...probe1, enabledPackages: [], disabledPackages: ['com.google.android.apps.tv.launcherx'], animationScales: { window: 0.5, transition: 0.5, animator: 0.5 } };
    const first = await ensureImmutableBaseline(tmp, probe1);
    const second = await ensureImmutableBaseline(tmp, probe2);
    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.baseline.enabledPackages).toEqual(['com.google.android.apps.tv.launcherx']);
    expect(second.baseline.animationScales.window).toBe(1);
  });

  it('recovers undo commands from pre-action WAL entries even if process crashed before applied status', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'auratv-'));
    const probe = { deviceId: 'SER999', enabledPackages: ['com.google.android.apps.tv.launcherx', 'com.google.android.tungsten.setupwraith'], disabledPackages: [], animationScales: { window: 1, transition: 1, animator: 1 }, stockLauncher: 'com.google.android.apps.tv.launcherx', hasSetupWraith: true, setupWraithEnabled: true } as any;
    await ensureImmutableBaseline(tmp, probe);
    await recordPreAction(tmp, 'SER999', 'disable-setupwraith', 'pm disable-user --user 0 com.google.android.tungsten.setupwraith', 'pm enable com.google.android.tungsten.setupwraith');
    await recordPreAction(tmp, 'SER999', 'disable-stock', 'pm disable-user --user 0 com.google.android.apps.tv.launcherx', 'pm enable com.google.android.apps.tv.launcherx');
    const cmds = await buildRestoreCommands(tmp, 'SER999');
    expect(cmds).toContain('pm enable com.google.android.apps.tv.launcherx');
    expect(cmds).toContain('pm enable com.google.android.tungsten.setupwraith');
    expect(cmds).toContain('settings put global window_animation_scale 1');
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm --prefix aura-tv-os test -- tv-engine/tests/baseline-store.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement `baseline-store.ts`**

Sanitize `deviceId` (strict `[A-Za-z0-9._-]+`, rejecting path traversal), write `baseline.json` using atomic `wx` flag so existing baselines can never be overwritten, append JSONL entries to `changelog.jsonl` with `fsync`, and compute deduplicated reverse-order restore commands (re-enabling stock launcher + `setupwraith` first, then all baseline packages, then restoring original animation scales).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm --prefix aura-tv-os test -- tv-engine/tests/baseline-store.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git -C aura-tv-os add tv-engine/src/safety tv-engine/tests/baseline-store.test.ts
git -C aura-tv-os commit -m "feat(safety): add immutable serial-keyed baseline and pre-action WAL restore"
```

---

### Task 4: Pinned Supply-Chain Catalog & APK Signature Verifier (`catalog-verifier`)

**Files:**
- Create: `aura-tv-os/presets/catalog-manifest.json`
- Create: `aura-tv-os/tv-engine/src/catalog/apk-verifier.ts`
- Test: `aura-tv-os/tv-engine/tests/apk-verifier.test.ts`

**Interfaces:**
- Consumes: Node `crypto`, `fs`, `https`
- Produces:
  - `CatalogEntry = { id: string; name: string; kind: 'launcher' | 'app'; packageName: string; homeActivity?: string; version: string; license: string; openSource: boolean; defaultSelected: boolean; url: string; sha256: string; certSha256: string; notesAr: string; notesEn: string }`
  - `loadCatalogManifest(manifestPath?: string): Promise<CatalogEntry[]>`
  - `computeFileSha256(filePath: string): Promise<string>`
  - `extractApkCertSha256(apkPath: string): Promise<string>` (parses APK Signing Block v2/v3 first, falls back to JAR `META-INF/*.RSA|DSA|EC` PKCS#7 certificate DER SHA-256 — zero Android SDK dependency!)
  - `verifyApkIntegrity(apkPath: string, expectedSha256: string, expectedCertSha256: string): Promise<{ ok: boolean; actualSha256: string; actualCertSha256: string; error?: string }>`
  - `downloadAndVerifyApk(entry: CatalogEntry, cacheDir: string, fetcher?: (url: string, dest: string) => Promise<void>): Promise<string>`

- [ ] **Step 1: Write failing tests for SHA-256 mismatch, cert-fingerprint mismatch, cleanup of unverified files, and catalog policy rules (Review Focus #4)**

```ts
// aura-tv-os/tv-engine/tests/apk-verifier.test.ts
import { describe, it, expect } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { loadCatalogManifest, downloadAndVerifyApk } from '../src/catalog/apk-verifier.js';

describe('supply-chain catalog and APK verifier', () => {
  it('enforces pinned hashes, SmartTube unchecked by default, and Projectivy labeled closed-source', async () => {
    const entries = await loadCatalogManifest();
    for (const e of entries) {
      expect(e.url).not.toContain('/releases/latest');
      expect(e.sha256).toMatch(/^[a-f0-9]{64}$/);
      expect(e.certSha256).toMatch(/^[a-f0-9]{64}$/);
    }
    const smartTube = entries.find(e => e.id === 'smarttube');
    expect(smartTube?.defaultSelected).toBe(false);
    const projectivy = entries.find(e => e.id === 'projectivy');
    if (projectivy) {
      expect(projectivy.openSource).toBe(false);
      expect(projectivy.defaultSelected).toBe(false);
    }
  });

  it('rejects tampered APK and deletes unverified temp file before returning', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'auratv-apk-'));
    const entry = {
      id: 'test-app', name: 'Test', kind: 'launcher' as const, packageName: 'com.test',
      version: '1.0.0', license: 'MIT', openSource: true, defaultSelected: false,
      url: 'https://example.com/test.apk',
      sha256: 'a'.repeat(64),
      certSha256: 'b'.repeat(64),
      notesAr: '', notesEn: '',
    };
    const fakeFetcher = async (_url: string, dest: string) => { await fs.writeFile(dest, 'tampered-bytes'); };
    await expect(downloadAndVerifyApk(entry, tmp, fakeFetcher)).rejects.toThrow(/SHA-256 mismatch/i);
    const remaining = await fs.readdir(tmp);
    expect(remaining).toEqual([]);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm --prefix aura-tv-os test -- tv-engine/tests/apk-verifier.test.ts`
Expected: FAIL

- [ ] **Step 3: Populate `presets/catalog-manifest.json` with verified real GitHub Release assets and implement `apk-verifier.ts`**

- During implementation, download/inspect the exact pinned releases (`FLauncher`, `margantcovka/androidtv-launcher` v0.2.0 or v0.1.x, `LocalSend`, post-breach `SmartTube` >= 30.56 with new signing key) to record exact verified `sha256` and `certSha256` values in `presets/catalog-manifest.json`. Set Phase-2 temporary default launcher to pinned open-source `FLauncher` (or `margantcovka`), `SmartTube` to `defaultSelected: false`, and `Projectivy` (if included) to `openSource: false, license: "Proprietary / Freemium", defaultSelected: false`.
- Implement pure-Node APK Signing Block v2 (`0x7109871a`) / v3 (`0xf05368c0`) certificate parser with v1 PKCS#7 fallback in `apk-verifier.ts`, plus atomic temp-file download that deletes the temp file on any hash or certificate mismatch.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm --prefix aura-tv-os test -- tv-engine/tests/apk-verifier.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git -C aura-tv-os add presets/catalog-manifest.json tv-engine/src/catalog tv-engine/tests/apk-verifier.test.ts
git -C aura-tv-os commit -m "feat(catalog): add pinned manifest with SHA-256 and APK cert fingerprint verification"
```

---

### Task 5: Safe Launcher Swap, Anti-Brick Verification Loop & Optimizer CLI (`tv-cli`)

**Files:**
- Create: `aura-tv-os/tv-engine/src/optimizer/transform-engine.ts`
- Create: `aura-tv-os/tv-engine/src/cli/index.ts`
- Test: `aura-tv-os/tv-engine/tests/transform-engine.test.ts`

**Interfaces:**
- Consumes: `AdbRunner` (Task 1), `probeDevice` (Task 2), `ensureImmutableBaseline`, `recordPreAction`, `markActionStatus`, `executeRestore` (Task 3), `downloadAndVerifyApk` (Task 4)
- Produces:
  - `SpeedTier = 'light' | 'balanced' | 'max'`
  - `TransformOptions = { tier: SpeedTier; launcherEntry: CatalogEntry; extraApps: CatalogEntry[]; moderateOptInPackages: string[]; dryRun: boolean; backupsRoot: string; cacheDir: string; resolveApk?: (entry: CatalogEntry, cacheDir: string) => Promise<string>; onLog?: (line: string) => void }`
  - `TransformResult = { dryRun: boolean; deviceId: string; plannedCommands: string[]; homeVerified: boolean; rolledBack: boolean; disabledPackages: string[]; rebootCheckRecommended: boolean }`
  - `runTransform(runner: AdbRunner, opts: TransformOptions): Promise<TransformResult>`
  - `verifyPostReboot(runner: AdbRunner, expectedLauncherPkg: string, backupsRoot: string, deviceId: string): Promise<{ ok: boolean; rolledBack: boolean; activeActivity: string }>`

- [ ] **Step 1: Write failing tests for Anti-Brick loop, `setupwraith`, auto-rollback on `keyevent 3` failure, `pm trim-caches 999G`, `animator_duration_scale 0.5` in Max, and `--dry-run`**

```ts
// aura-tv-os/tv-engine/tests/transform-engine.test.ts
import { describe, it, expect } from 'vitest';
import { runTransform, verifyPostReboot } from '../src/optimizer/transform-engine.js';

describe('transform-engine safety and optimization invariants', () => {
  it('auto-rolls back stock launcher and setupwraith if keyevent 3 does not land on replacement launcher', async () => {
    const cmds: string[] = [];
    const mockRunner = {
      exec: async (args: string[]) => {
        cmds.push(args.join(' '));
        if (args[0] === 'install') return { stdout: 'Success', stderr: '', exitCode: 0 };
        return { stdout: '', stderr: '', exitCode: 0 };
      },
      shell: async (cmd: string) => {
        cmds.push(cmd);
        if (cmd === 'getprop ro.serialno') return { stdout: 'TV001\n', stderr: '', exitCode: 0 };
        if (cmd === 'getprop ro.product.manufacturer') return { stdout: 'TCL\n', stderr: '', exitCode: 0 };
        if (cmd === 'getprop ro.product.model') return { stdout: 'TV\n', stderr: '', exitCode: 0 };
        if (cmd === 'getprop ro.build.version.release') return { stdout: '11\n', stderr: '', exitCode: 0 };
        if (cmd === 'getprop ro.build.version.sdk') return { stdout: '30\n', stderr: '', exitCode: 0 };
        if (cmd === 'getprop ro.product.cpu.abi') return { stdout: 'armeabi-v7a\n', stderr: '', exitCode: 0 };
        if (cmd.includes('/proc/meminfo')) return { stdout: 'MemTotal: 2048000 kB\nMemAvailable: 500000 kB\n', stderr: '', exitCode: 0 };
        if (cmd.includes('query-activities')) return { stdout: 'packageName=com.google.android.apps.tv.launcherx\npackageName=com.example.launcher\n', stderr: '', exitCode: 0 };
        if (cmd === 'pm list packages -e') return { stdout: 'package:com.google.android.apps.tv.launcherx\npackage:com.google.android.tungsten.setupwraith\n', stderr: '', exitCode: 0 };
        if (cmd === 'pm list packages -d') return { stdout: '', stderr: '', exitCode: 0 };
        if (cmd.startsWith('settings get global')) return { stdout: '1.0\n', stderr: '', exitCode: 0 };
        if (cmd.startsWith('pidof com.example.launcher')) return { stdout: '4321\n', stderr: '', exitCode: 0 };
        if (cmd.includes('dumpsys activity activities') && cmds.includes('input keyevent 3')) {
          return { stdout: 'mResumedActivity: ActivityRecord{u0 com.android.fallback/.Main}\n', stderr: '', exitCode: 0 };
        }
        if (cmd.includes('dumpsys activity activities')) {
          return { stdout: 'mResumedActivity: ActivityRecord{u0 com.example.launcher/.MainActivity}\n', stderr: '', exitCode: 0 };
        }
        return { stdout: '', stderr: '', exitCode: 0 };
      },
    };
    const res = await runTransform(mockRunner, {
      tier: 'balanced',
      launcherEntry: { id: 'test', name: 'Test', kind: 'launcher', packageName: 'com.example.launcher', version: '1.0', license: 'MIT', openSource: true, defaultSelected: true, url: 'https://example.com/a.apk', sha256: 'a'.repeat(64), certSha256: 'b'.repeat(64), notesAr: '', notesEn: '' },
      extraApps: [], moderateOptInPackages: [], dryRun: false,
      backupsRoot: '/tmp/auratv-test-rb', cacheDir: '/tmp/auratv-cache',
      resolveApk: async () => '/tmp/auratv-cache/test.apk',
    });
    expect(res.homeVerified).toBe(false);
    expect(res.rolledBack).toBe(true);
    expect(cmds).toContain('pm disable-user --user 0 com.google.android.tungsten.setupwraith');
    expect(cmds).toContain('pm enable com.google.android.apps.tv.launcherx');
    expect(cmds).toContain('pm enable com.google.android.tungsten.setupwraith');
  });

  it('keeps animator_duration_scale at 0.5 in max tier, uses pm trim-caches 999G, and skips moderate packages without opt-in', async () => {
    const res = await runTransform(mockDryRunner, {
      tier: 'max',
      launcherEntry: sampleLauncherEntry,
      extraApps: [], moderateOptInPackages: [], dryRun: true,
      backupsRoot: '/tmp/auratv-dry', cacheDir: '/tmp/auratv-cache',
    });
    expect(res.dryRun).toBe(true);
    expect(res.plannedCommands).toContain('settings put global window_animation_scale 0.0');
    expect(res.plannedCommands).toContain('settings put global transition_animation_scale 0.0');
    expect(res.plannedCommands).toContain('settings put global animator_duration_scale 0.5');
    expect(res.plannedCommands).toContain('pm trim-caches 999G');
    expect(res.plannedCommands).not.toContain('pm disable-user --user 0 com.google.android.katniss');
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm --prefix aura-tv-os test -- tv-engine/tests/transform-engine.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement `transform-engine.ts` and `cli/index.ts`**

- Implement the exact 3-stage Anti-Brick loop in `transform-engine.ts`:
  1. Probe + `ensureImmutableBaseline` (skipped on write when `dryRun: true`).
  2. Verify & install launcher APK -> check `pm query-intent-activities` includes `launcherEntry.packageName` -> `am start` -> verify `pidof` & foreground activity alive.
  3. In `balanced`/`max`: WAL-record & disable stock launcher + `com.google.android.tungsten.setupwraith` (if present) -> send `input keyevent 3` -> verify foreground activity matches `launcherEntry.packageName` -> if NOT, immediately run `executeRestore` and return `rolledBack: true`.
  4. Apply tier-specific `safe` packages (+ explicitly opted-in `moderateOptInPackages` only), animation scales (`light`/`balanced`: `0.5/0.5/0.5`, `max`: `0.0/0.0/0.5`), `pm trim-caches 999G`, and `cmd package compile -m speed-profile -f <launcherPkg>`.
- Implement `verifyPostReboot` (sends `input keyevent 3` after reboot, checks foreground launcher, auto-rolls back if stock launcher hijacked Home).
- Implement CLI commands in `cli/index.ts`: `probe`, `transform [--tier light|balanced|max] [--dry-run] [--moderate pkg1,pkg2]`, `verify-reboot`, `restore`, printing a clear reminder to disable Network/USB Debugging when done.

- [ ] **Step 4: Run full `tv-engine` test suite**

Run: `npm --prefix aura-tv-os test`
Expected: ALL PASS

- [ ] **Step 5: Commit**

```bash
git -C aura-tv-os add tv-engine/src/optimizer tv-engine/src/cli tv-engine/tests/transform-engine.test.ts
git -C aura-tv-os commit -m "feat(cli): implement anti-brick transform engine, setupwraith handling, and CLI"
```

---

## Phase 3: AuraTV Launcher (Audited Fork of `margantcovka/androidtv-launcher`) & Strict CI

### Task 6: Fork `margantcovka/androidtv-launcher`, Audit, Strip Weather/`INTERNET`, Add `<queries>`

**Files:**
- Create/Import: `aura-tv-os/launcher-tv/` (from pinned commit of `https://github.com/margantcovka/androidtv-launcher`)
- Modify: `aura-tv-os/launcher-tv/app/build.gradle.kts`
- Modify: `aura-tv-os/launcher-tv/app/src/main/AndroidManifest.xml`
- Modify/Delete: Weather files & network dependencies inside `aura-tv-os/launcher-tv/`

**Interfaces:**
- Produces: Clean offline Kotlin/Compose Android TV module (`applicationId = "com.auratv.launcher"`, `debug` buildType with `applicationIdSuffix = ".debug"`, `minSdk = 26`, `targetSdk = 34`, zero `INTERNET` permission, zero `tv-foundation`, `<queries>` declared).

- [ ] **Step 1: Import pinned commit of `margantcovka/androidtv-launcher` into `aura-tv-os/launcher-tv/` and record upstream commit + license**

Clone at a specific verified commit hash (e.g. latest audited commit on `main`), remove nested `.git`, preserve upstream `LICENSE` and add `UPSTREAM_NOTICE.md` recording repo URL, commit SHA, and modifications.

- [ ] **Step 2: Strip weather, `INTERNET` permission, and any deprecated `tv-foundation` usage**

- Remove all weather repositories, HTTP clients, location/IP lookup logic, and `android.permission.INTERNET` / `ACCESS_NETWORK_STATE` from `AndroidManifest.xml` and `build.gradle.kts`.
- Verify zero references to `androidx.tv:tv-foundation` or `TvLazy*`; migrate any found to standard `androidx.compose.foundation.lazy.*` (`1.7.0+`).
- Add `<queries>` block in `AndroidManifest.xml` declaring `ACTION_MAIN` with `CATEGORY_LEANBACK_LAUNCHER`, `CATEGORY_LAUNCHER`, and `android.media.tv.TvInputService`.
- Set `applicationId = "com.auratv.launcher"`, `debug { applicationIdSuffix = ".debug" }`, and strict release `signingConfigs` reading `KEYSTORE_PATH`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD` from env (throwing a Gradle `GradleException` during `assembleRelease` if any env var is absent).

- [ ] **Step 3: Static verification checks on `launcher-tv/`**

Run PowerShell check confirming:
- Zero occurrences of `android.permission.INTERNET`, `tv-foundation`, `TvLazy`, `open-meteo`, `met.no`, or `*.jks`/`*.keystore` inside `aura-tv-os/launcher-tv/`.
- `<queries>` block present in `AndroidManifest.xml`.
- `applicationIdSuffix = ".debug"` present in `app/build.gradle.kts`.

- [ ] **Step 4: Commit**

```bash
git -C aura-tv-os add launcher-tv
git -C aura-tv-os commit -m "feat(launcher): fork margantcovka/androidtv-launcher, strip weather/INTERNET, harden manifest"
```

---

### Task 7: Arabic RTL, Frosted Glass Dock, `resolveActivity`-Guarded Control Center & Escape Hatch

**Files:**
- Create: `aura-tv-os/launcher-tv/app/src/main/res/values-ar/strings.xml`
- Modify: `aura-tv-os/launcher-tv/app/src/main/res/values/strings.xml`
- Create/Modify: `aura-tv-os/launcher-tv/app/src/main/java/com/auratv/launcher/data/PrefsStore.kt`
- Create/Modify: `aura-tv-os/launcher-tv/app/src/main/java/com/auratv/launcher/ui/GlassDock.kt`
- Create/Modify: `aura-tv-os/launcher-tv/app/src/main/java/com/auratv/launcher/ui/ControlCenter.kt`
- Create/Modify: `aura-tv-os/launcher-tv/app/src/main/java/com/auratv/launcher/ui/EscapeHatch.kt`
- Create: `aura-tv-os/launcher-tv/app/src/main/java/com/auratv/launcher/service/LightHomeAccessibilityService.kt`
- Test: `aura-tv-os/launcher-tv/app/src/test/java/com/auratv/launcher/IntentGuardTest.kt`

**Interfaces:**
- Consumes: `TvInputManager` sources loader & pre-rendered bitmap tile renderer from Task 6 fork
- Produces:
  - `PrefsStore`: DataStore persistence for `dockPackages: List<String>`, `hiddenPackages: Set<String>`, `theme: AuraTheme` (`MIDNIGHT_GLASS | OLED_BLACK | LIGHT_FROST`), `language: AuraLanguage` (`AR | EN`).
  - `SafeSystemIntents.resolveOrNull(pm: PackageManager, intent: Intent): Intent?` (used for Wi-Fi, Bluetooth, Dream/Sleep, System Settings, App Info, and Stock Launcher).
  - `GlassDock` composable (Apple TV top pinned row, `1.08x` spring focus scale + subtle `1.5.dp` glow border, long-press `OK` action sheet for Pin/Unpin/Move Left/Move Right/Hide/App Info).
  - `ControlCenter` slide-over drawer (RTL-aware, live `ActivityManager.MemoryInfo` RAM bar, theme switcher, AR/EN toggle, `resolveActivity`-guarded Wi-Fi / Bluetooth / Screensaver / Settings shortcuts, and **Escape Hatch button**: opens stock launcher directly if enabled, else opens System Settings + displays restore guidance).
  - `LightHomeAccessibilityService`: opt-in only for Light mode when user does not disable stock launcher (off by default, zero RAM overhead when disabled).

- [ ] **Step 1: Add unit test `IntentGuardTest.kt` for `resolveActivity` hiding missing OEM settings and Escape Hatch fallback**

Verify `SafeSystemIntents.availableShortcuts(pm)` omits Bluetooth/Dream buttons when `resolveActivity` returns `null`, and `EscapeHatchResolver.resolve(pm, stockLauncherPkg)` returns Stock Launcher intent when enabled vs `ACTION_SETTINGS` fallback when disabled.

- [ ] **Step 2: Implement `PrefsStore.kt`, `GlassDock.kt`, `ControlCenter.kt`, `EscapeHatch.kt`, `LightHomeAccessibilityService.kt`, and full `values-ar/strings.xml` + `values/strings.xml`**

Wire `CompositionLocalProvider(LocalLayoutDirection provides if (lang == AR) LayoutDirection.Rtl else LayoutDirection.Ltr)` at the root so switching between Arabic and English flips the entire Apple TV layout (Top Shelf, Glass Dock, App Grid, Control Center) cleanly without restart. Keep HDMI/Sources section backed by `TvInputManager` and hidden automatically when empty.

- [ ] **Step 3: Commit**

```bash
git -C aura-tv-os add launcher-tv
git -C aura-tv-os commit -m "feat(launcher): add Arabic RTL, Apple TV Glass Dock, guarded Control Center, and Escape Hatch"
```

---

### Task 8: Strict Fail-Fast Signing GitHub Actions CI & Real-Device Benchmark Guide

**Files:**
- Create: `aura-tv-os/.github/workflows/build-apk.yml`
- Create: `aura-tv-os/docs/SIGNING_AND_BENCHMARK.md`

**Interfaces:**
- Produces:
  - GitHub Actions workflow with two jobs:
    1. `build-debug` (runs on PRs & pushes to `main`): runs `./gradlew testDebugUnitTest lintDebug assembleDebug` (`.debug` package ID) and uploads debug artifact + verifies zero `INTERNET` permission in merged manifest via `aapt2 dump permissions`.
    2. `build-release` (runs on tags `v*` or manual `workflow_dispatch` with `release=true`): **fails fast** if any of `KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD` is empty; decodes keystore to runner temp dir (deleted in `always()` step); runs `./gradlew assembleRelease`; extracts APK `SHA-256` and signing cert `SHA-256` via `apksigner verify --print-certs`; publishes signed `AuraTV-Launcher-<tag>.apk` + `checksums.txt` to GitHub Release.
  - `docs/SIGNING_AND_BENCHMARK.md`: step-by-step offline `keytool` command to create the permanent release keystore, off-GitHub backup checklist, GitHub Secrets setup, and exact real-TV ADB benchmark commands (`adb shell dumpsys meminfo com.auratv.launcher`, `adb shell am start -W com.auratv.launcher/.MainActivity`, `adb shell dumpsys gfxinfo com.auratv.launcher`).

- [ ] **Step 1: Write `.github/workflows/build-apk.yml` and `docs/SIGNING_AND_BENCHMARK.md`**

Include an automated CI manifest-audit step (`aapt2 dump permissions`) that fails the build if `android.permission.INTERNET` ever sneaks back into `AuraTV-Launcher`.

- [ ] **Step 2: Validate YAML syntax and workflow structure**

Run: `python -c "import yaml; yaml.safe_load(open('aura-tv-os/.github/workflows/build-apk.yml'))"`
Expected: Exit code 0 with no errors.

- [ ] **Step 3: Commit**

```bash
git -C aura-tv-os add .github/workflows/build-apk.yml docs/SIGNING_AND_BENCHMARK.md
git -C aura-tv-os commit -m "ci(launcher): add fail-fast signed release workflow, permission audit, and benchmark docs"
```

---

## Phase 4: Hardened Local Web UI (`tv-studio`) & End-to-End Verification

### Task 9: Hardened Local HTTP Server (`127.0.0.1`, Host/Origin, Per-Session Token)

**Files:**
- Create: `aura-tv-os/tv-studio/src/security.ts`
- Create: `aura-tv-os/tv-studio/src/server.ts`
- Test: `aura-tv-os/tv-studio/tests/server-security.test.ts`

**Interfaces:**
- Consumes: `tv-engine` modules (`discovery`, `tv-probe`, `baseline-store`, `apk-verifier`, `transform-engine`)
- Produces:
  - `createStudioServer(deps?: StudioDeps): { app: Express; token: string; start(port?: number): Promise<{ url: string; close: () => Promise<void> }> }`
  - `validateLocalRequest(req, expectedPort, sessionToken): { allowed: boolean; reason?: string }`

- [ ] **Step 1: Write failing security tests for CSRF, DNS rebinding, and missing/wrong token (Review Focus #3)**

```ts
// aura-tv-os/tv-studio/tests/server-security.test.ts
import { describe, it, expect } from 'vitest';
import { createStudioServer } from '../src/server.js';

describe('tv-studio local server security', () => {
  it('binds strictly to 127.0.0.1 and rejects bad Host, bad Origin, or missing X-Aura-Token', async () => {
    const srv = createStudioServer();
    const handle = await srv.start(0); // ephemeral port on 127.0.0.1
    try {
      expect(handle.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/#token=/);
      const base = handle.url.split('/#')[0];
      const noToken = await fetch(`${base}/api/catalog`);
      expect(noToken.status).toBe(403);

      const badOrigin = await fetch(`${base}/api/transform`, {
        method: 'POST',
        headers: { 'Origin': 'https://evil.example', 'X-Aura-Token': srv.token, 'Content-Type': 'application/json' },
        body: '{}',
      });
      expect(badOrigin.status).toBe(403);

      const goodCatalog = await fetch(`${base}/api/catalog`, {
        headers: { 'X-Aura-Token': srv.token },
      });
      expect(goodCatalog.status).toBe(200);

      // Verify Host header DNS-rebinding rejection via raw http.request
      const badHostStatus = await requestWithCustomHost(handle.port, '/api/catalog', 'evil.example', srv.token);
      expect(badHostStatus).toBe(403);
    } finally {
      await handle.close();
    }
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm --prefix aura-tv-os test -- tv-studio/tests/server-security.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement `security.ts` and `server.ts`**

- Generate 32-byte `crypto.randomBytes(32).toString('hex')` session token on boot.
- Bind strictly via `app.listen(port, '127.0.0.1')`.
- Middleware on all `/api/*`: verify `Host` matches `127.0.0.1:<port>`, reject any `Origin` header not equal to `http://127.0.0.1:<port>` (and require matching `Origin` on all `POST` requests), and timing-safe compare `X-Aura-Token` against `sessionToken`.
- Expose `/api/discover`, `/api/pair`, `/api/probe`, `/api/catalog`, `/api/dry-run`, `/api/transform`, `/api/verify-reboot`, `/api/restore`, and `/api/logs` (SSE stream).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm --prefix aura-tv-os test -- tv-studio/tests/server-security.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git -C aura-tv-os add tv-studio/src tv-studio/tests
git -C aura-tv-os commit -m "feat(studio): add 127.0.0.1-hardened server with Host/Origin checks and session token"
```

---

### Task 10: Bilingual Apple TV-Inspired One-Click Web UI & Windows Launcher

**Files:**
- Create: `aura-tv-os/tv-studio/public/index.html`
- Create: `aura-tv-os/tv-studio/public/styles.css`
- Create: `aura-tv-os/tv-studio/public/app.js`
- Create: `aura-tv-os/Start-AuraTV-Studio.bat`
- Create: `aura-tv-os/README.md`

**Interfaces:**
- Consumes: Hardened `/api/*` endpoints from Task 9 (reads `#token=` from URL hash on boot, stores in memory only, clears URL hash with `history.replaceState`, sends `X-Aura-Token` header on every request).

- [ ] **Step 1: Build `index.html`, `styles.css`, and `app.js`**

- Full Arabic (RTL default) + English (LTR) switcher.
- Step-by-step guided TV connection panel (Android 11+ Wireless Pairing + mDNS auto-discovery + manual IP:PORT + illustrated developer-options help).
- Read-only TV Probe summary card (brand, model, serial, RAM, stock launcher, `setupwraith` badge).
- Pinned catalog cards showing version, license badge (`Open Source` vs `Closed Source / Freemium`), SHA-256 + cert-verified badge (`SmartTube` unchecked by default; temporary open-source launcher default until AuraTV APK is released and pinned).
- 3 speed tiers (`Light`, `Balanced`, `Max Speed`) + collapsed **Advanced (`moderate`) Checklist** with per-package Arabic warnings.
- **Preview (`--dry-run`)** button + **1-Click Transform** button + **Post-Reboot Verify** button + **1-Click Restore to Original Baseline** button + live terminal log drawer.
- Prominent **Post-Success Security Modal** reminding the user to disable Network/USB Debugging on their TV after verifying the new launcher.

- [ ] **Step 2: Create `Start-AuraTV-Studio.bat` and `README.md`**

`Start-AuraTV-Studio.bat` checks `node`, runs `npm install` on first launch if `node_modules` is missing, starts `tv-studio`, and opens the browser directly to `http://127.0.0.1:<port>/#token=<SESSION_TOKEN>`.

- [ ] **Step 3: Run full unit/integration test suite and verify server startup**

Run: `npm --prefix aura-tv-os test` and `npm --prefix aura-tv-os run typecheck`
Expected: ALL PASS, zero TypeScript errors.

- [ ] **Step 4: Commit**

```bash
git -C aura-tv-os add tv-studio/public Start-AuraTV-Studio.bat README.md
git -C aura-tv-os commit -m "feat(studio): add bilingual one-click web UI, dry-run preview, and Windows launcher"
```

---

### Task 11: Real-TV Smoke Test, GitHub Repo Push & AuraTV Release Pinning

**Files:**
- Modify: `aura-tv-os/presets/catalog-manifest.json` (once AuraTV v1.0.0 APK is built & signed by GitHub Actions)

- [ ] **Step 1: Run read-only `tv-probe` against the user's real Smart TV**

Run: `npm --prefix aura-tv-os run cli -- probe --target <TV_IP_OR_MDNS>`
Expected: Valid JSON + Arabic/English summary showing exact serial, brand, RAM, stock launcher, and `setupwraith` state with zero writes.

- [ ] **Step 2: Run `--dry-run` transform and inspect exact planned commands**

Run: `npm --prefix aura-tv-os run cli -- transform --target <TV_IP> --tier balanced --dry-run`
Expected: Prints exact commands (`pm disable-user`, `input keyevent 3`, `pm trim-caches 999G`, `0.5` scales) without touching TV.

- [ ] **Step 3: Create public GitHub repo `aura-tv-os`, configure offline-generated Release Keystore secrets, push & verify `build-apk.yml`**

Run: `gh repo create aura-tv-os --public --source=aura-tv-os --push` (after user generates keystore offline per `docs/SIGNING_AND_BENCHMARK.md` and uploads the 4 secrets). Verify `build-apk.yml` passes `build-debug` + permission audit and produces signed `AuraTV-Launcher-v1.0.0.apk`.

- [ ] **Step 4: Pin `AuraTV-Launcher-v1.0.0.apk` (`version`, `url`, `sha256`, `certSha256`) as default launcher in `presets/catalog-manifest.json` and run real-TV transform + post-reboot verify + RAM/boot benchmark**

Verify `AuraTV Launcher` launches cleanly on real TV, passes `verify-reboot`, record measured PSS RAM and cold-start time, and confirm `restore` returns cleanly to original TV state if tested.

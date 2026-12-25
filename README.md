# AuraTV OS Suite

A safe, reversible, rootless **Apple TV (tvOS)-style** transformation suite for **Android TV / Google TV / AOSP Smart TVs** — combining a read-only probe (`tv-probe`), a hardened Anti-Brick optimizer CLI (`tv-cli`), an offline Apple TV-style Android TV launcher (`launcher-tv`), and a `127.0.0.1`-hardened local 1-click web studio (`tv-studio`).

## Highlights & Security Architecture

- **Read-Only First (`tv-probe`):** Inspects stable device serial (`ro.serialno` / `android_id`), brand, RAM, stock launcher, and Google TV's `com.google.android.tungsten.setupwraith` before writing anything.
- **Immutable Baseline + Pre-Action WAL Restore:** One `backups/<serial>/baseline.json` per TV (never overwritten on re-runs) + `changelog.jsonl` written *before* each ADB command so interrupted runs and full restores always return cleanly to the original TV state.
- **Anti-Brick Launcher Swap Loop:** Pre-disable `query-activities` + `am start` + `pidof` alive check -> disables stock launcher & `setupwraith` -> verifies `input keyevent 3` lands on replacement -> supports post-reboot persistence verification -> automatic rollback on any failure.
- **Supply-Chain Verified Catalog (`presets/catalog-manifest.json`):** Zero `/releases/latest` auto-downloads. Every APK is pinned by version, `SHA-256` file hash, and **APK Signature Scheme v2/v3 signing certificate `SHA-256` fingerprint**. `SmartTube` is unchecked by default; `Projectivy` is explicitly marked closed-source/freemium.
- **100% Offline Apple TV Launcher (`launcher-tv/`):** Audited fork of `margantcovka/androidtv-launcher` with weather & `INTERNET` permission completely removed, standard `androidx.compose.foundation` (no deprecated `tv-foundation`), `<queries>` for Leanback + sideloaded apps + TV inputs, full **Arabic RTL & English LTR**, **Frosted Glass Dock**, `resolveActivity`-guarded **Control Center**, and on-TV **Stock Home / System Settings Escape Hatch**.
- **Hardened Local Web Studio (`tv-studio/`):** Binds strictly to `127.0.0.1`, validates `Host` and `Origin` headers, enforces a random per-session `X-Aura-Token`, and reminds you to turn off Network/USB Debugging after completion.

## Quick Start (Windows)

Double-click **`Start-AuraTV-Studio.bat`**, or run from terminal:

```bash
npm install
npm test
npm run cli -- probe --target 192.168.1.45
npm run cli -- transform --target 192.168.1.45 --tier balanced --dry-run
npm run studio
```

## Building Signed Release APKs (No Local Android SDK Required)

See [docs/SIGNING_AND_BENCHMARK.md](docs/SIGNING_AND_BENCHMARK.md) for offline release keystore generation, GitHub Secrets setup for `.github/workflows/build-apk.yml`, and real-TV RAM/cold-start/60 FPS measurement commands.

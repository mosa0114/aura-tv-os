# Upstream Notice

`launcher-tv/` is an audited fork of [margantcovka/androidtv-launcher](https://github.com/margantcovka/androidtv-launcher)
pinned at commit `4a8b0a5ce1e16479088b8c2e452dabdcafc1f50f` (MIT License; original `LICENSE` preserved).

## Modifications for AuraTV Launcher
1. Removed all weather networking (`Weather.kt`, `CityScreen.kt`, weather drawables) and stripped `android.permission.INTERNET` for 100% offline operation.
2. Hardened `AndroidManifest.xml` `<queries>` to include `CATEGORY_LEANBACK_LAUNCHER`, `CATEGORY_LAUNCHER` (sideloaded apps), `TvInputService`, `com.google.android.apps.tv.launcherx`, and `com.google.android.tvlauncher`.
3. Changed `applicationId` to `com.auratv.launcher` with `.debug` suffix for debug builds and fail-fast release signing via environment variables (no committed keystore).
4. Added full Arabic (RTL) localization (`values-ar/strings.xml`) with instant AR/EN layout switching and RTL-aware Top Shelf header.
5. Added Apple TV Frosted Glass Dock (pin/unpin favorites via long-press OK).
6. Added `resolveActivity`-guarded Control Center (live RAM meter, themes, language, Wi-Fi/Bluetooth/Screensaver/Settings shortcuts, and on-TV Stock Launcher / System Settings Escape Hatch).
7. Added optional Light-mode `LightHomeAccessibilityService` (off by default, zero overhead when unused).

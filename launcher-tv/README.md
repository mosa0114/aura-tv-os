# AuraTV Launcher (Android TV / Google TV)

100% offline, ad-free Apple TV (tvOS)-inspired launcher forked from [margantcovka/androidtv-launcher](https://github.com/margantcovka/androidtv-launcher) (see `UPSTREAM_NOTICE.md`).

## Key Capabilities
- **100% Offline:** Zero `INTERNET` permission, zero weather requests, zero telemetry.
- **Arabic RTL & English LTR:** Instant layout mirroring + full Arabic localization (`values-ar/strings.xml`).
- **Frosted Glass Dock:** Pin up to 5 favorite apps on the top row via long-press `OK`.
- **Leanback + Sideloaded Apps + HDMI Inputs (`TvInputManager`).**
- **Guarded Control Center:** Live RAM monitor, 3 themes (`Midnight Glass`, `OLED Pure Black`, `Deep Slate`), `resolveActivity`-guarded Wi-Fi / Bluetooth / Screensaver / Settings shortcuts, and an on-TV **Stock Home / System Settings Escape Hatch**.
- **Optional Light-Mode `AccessibilityService`:** Off by default; zero overhead unless enabled.

## Building
- Debug APK (`com.auratv.launcher.debug`): `./gradlew assembleDebug` (JDK 21)
- Signed Release APK (`com.auratv.launcher`): built strictly via GitHub Actions with `KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD` (see `../docs/SIGNING_AND_BENCHMARK.md`).

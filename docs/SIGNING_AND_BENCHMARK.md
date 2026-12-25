# Release Signing & Real-TV Benchmark Guide

## 1. Generating the Permanent Release Keystore (Offline — BEFORE v1.0.0)

Never commit a `.jks` or `.keystore` file to Git. Generate your release key once offline, back it up in a password manager / encrypted offline drive outside GitHub, and upload its base64 + credentials as GitHub Repository Secrets:

```bash
keytool -genkeypair -v \
  -keystore auratv-release.jks \
  -storetype PKCS12 \
  -keyalg RSA -keysize 4096 -validity 10000 \
  -alias auratv-release
```

Encode to base64 (PowerShell):
```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("auratv-release.jks")) | Set-Clipboard
```

Add these **4 GitHub Repository Secrets** (`Settings -> Secrets and variables -> Actions`):
- `KEYSTORE_BASE64`
- `KEYSTORE_PASSWORD`
- `KEY_ALIAS` (`auratv-release`)
- `KEY_PASSWORD`

When you push a tag (`git tag v1.0.0 && git push origin v1.0.0`), `.github/workflows/build-apk.yml` builds the signed APK, verifies zero `INTERNET` permission, prints the exact `SHA-256` and signing certificate SHA-256 fingerprint, and attaches them to the GitHub Release. Pin those exact values in `presets/catalog-manifest.json`.

---

## 2. Measuring Real Performance on Your TV (Evidence over Guesses)

After installing `AuraTV Launcher` and running AOT compilation (`cmd package compile -m speed-profile -f com.auratv.launcher`), measure real metrics on your actual hardware:

### Memory (PSS RAM)
```bash
adb shell dumpsys meminfo com.auratv.launcher | grep -E "TOTAL PSS|TOTAL:"
```

### Cold Start Latency
```bash
adb shell am force-stop com.auratv.launcher
adb shell am start -W com.auratv.launcher/io.github.margantcovka.tvlauncher.MainActivity
```

### Frame Timing / Janky Frames (60 FPS Check)
```bash
adb shell dumpsys gfxinfo com.auratv.launcher reset
# Navigate across tiles with remote for 15 seconds, then run:
adb shell dumpsys gfxinfo com.auratv.launcher | grep -E "Total frames|Janky frames|90th|95th|99th"
```

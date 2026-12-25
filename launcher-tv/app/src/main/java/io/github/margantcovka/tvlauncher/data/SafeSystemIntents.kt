package io.github.margantcovka.tvlauncher.data

import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings

enum class SystemShortcutKind {
    WIFI,
    BLUETOOTH,
    SCREENSAVER,
    SYSTEM_SETTINGS,
}

data class ResolvedShortcut(
    val kind: SystemShortcutKind,
    val intent: Intent,
)

/**
 * Guards every OEM-dependent system intent via resolveActivity so missing settings
 * screens (e.g., Bluetooth or Dream/Screensaver on budget TVs) never crash the launcher.
 */
object SafeSystemIntents {

    fun intentFor(kind: SystemShortcutKind): Intent = when (kind) {
        SystemShortcutKind.WIFI -> Intent(Settings.ACTION_WIFI_SETTINGS)
        SystemShortcutKind.BLUETOOTH -> Intent(Settings.ACTION_BLUETOOTH_SETTINGS)
        SystemShortcutKind.SCREENSAVER -> Intent(Settings.ACTION_DREAM_SETTINGS)
        SystemShortcutKind.SYSTEM_SETTINGS -> Intent(Settings.ACTION_SETTINGS)
    }

    fun resolveOrNull(pm: PackageManager, intent: Intent): Intent? {
        val resolved = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            pm.resolveActivity(intent, PackageManager.ResolveInfoFlags.of(0))
        } else {
            @Suppress("DEPRECATION")
            pm.resolveActivity(intent, 0)
        }
        return if (resolved != null) intent else null
    }

    fun availableShortcuts(pm: PackageManager): List<ResolvedShortcut> =
        SystemShortcutKind.entries.mapNotNull { kind ->
            resolveOrNull(pm, intentFor(kind))?.let { ResolvedShortcut(kind, it) }
        }

    val MIRROR_RECEIVER_PACKAGES = listOf(
        "com.weenas.castbay",
        "io.github.litecast",
        "io.github.jqssun.airplay",
    )

    fun resolvePhoneMirrorIntent(pm: PackageManager): Intent? {
        for (pkg in MIRROR_RECEIVER_PACKAGES) {
            val launch = pm.getLeanbackLaunchIntentForPackage(pkg) ?: pm.getLaunchIntentForPackage(pkg)
            if (launch != null && resolveOrNull(pm, launch) != null) {
                return launch
            }
        }
        return resolveOrNull(pm, Intent(Settings.ACTION_CAST_SETTINGS))
    }

    fun resolvePhoneShareIntent(pm: PackageManager): Intent? {
        val pkg = "org.localsend.localsend_app"
        val launch = pm.getLeanbackLaunchIntentForPackage(pkg) ?: pm.getLaunchIntentForPackage(pkg)
        return launch?.let { resolveOrNull(pm, it) }
    }

    val STOCK_HOME_PACKAGES = listOf(
        "com.google.android.apps.tv.launcherx",
        "com.google.android.tvlauncher",
        "com.mitv.tvhome",
        "com.mitv.tvhome.atv",
        "com.tcl.home",
        "com.android.launcher3",
    )

    fun resolveEscapeHatchIntent(
        pm: PackageManager,
        stockPackages: List<String> = STOCK_HOME_PACKAGES,
    ): Pair<Intent, Boolean> {
        for (pkg in stockPackages) {
            val enabled = runCatching { pm.getApplicationInfo(pkg, 0).enabled }.getOrNull()
            if (enabled == true) {
                val launch = pm.getLeanbackLaunchIntentForPackage(pkg) ?: pm.getLaunchIntentForPackage(pkg)
                if (launch != null && resolveOrNull(pm, launch) != null) {
                    return launch to true
                }
            } else if (enabled == false) {
                val details = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$pkg"))
                if (resolveOrNull(pm, details) != null) {
                    return details to false
                }
            }
        }
        return Intent(Settings.ACTION_SETTINGS) to false
    }
}

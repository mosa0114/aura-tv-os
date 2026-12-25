package io.github.margantcovka.tvlauncher.data

import android.content.ComponentName
import android.content.Context
import io.github.margantcovka.tvlauncher.R

/** Collects apps, TvInputManager HDMI inputs, and Control Center / Stock Home Escape Hatch tiles. */
class LauncherRepository(private val context: Context, spec: TileSpec) {

    val prefs = LauncherPrefs(context)
    private val apps = AppSource(context, spec)
    private val symbols = SymbolTiles(context, spec)
    private val inputs = InputSource(context, symbols)

    private var tiles: List<LauncherTile> = emptyList()

    fun load(): Catalog {
        val activities = apps.launcherActivities()
        val liveTv = activities.firstOrNull { it.activityInfo.packageName in TV_APPS }
            ?.let { ComponentName(it.activityInfo.packageName, it.activityInfo.name) }
        tiles = apps.load(activities, exclude = TV_APPS) + inputs.load(liveTv) + more()
        return arrange()
    }

    fun arrange(): Catalog = Catalog.arrange(tiles, prefs)

    private fun more(): List<LauncherTile> {
        val list = mutableListOf(
            symbols.tile("more:launcher", context.getString(R.string.tile_home_screen), Section.MORE, TileAction.LauncherSettings, R.drawable.ic_apps),
            symbols.tile("more:settings", context.getString(R.string.tile_settings), Section.MORE, TileAction.SystemSettings, R.drawable.ic_settings),
        )
        // Support BOTH Google TV (launcherx) and Android TV (tvlauncher) dynamically without hardcoded activity names
        val pm = context.packageManager
        for (pkg in STOCK_HOME_PACKAGES) {
            when (apps.isEnabled(pkg)) {
                true -> {
                    val comp = (pm.getLeanbackLaunchIntentForPackage(pkg) ?: pm.getLaunchIntentForPackage(pkg))?.component
                    val action: TileAction = if (comp != null) TileAction.Activity(comp) else TileAction.AppDetails(pkg)
                    list += symbols.tile("more:stockhome", context.getString(R.string.tile_stock_home), Section.MORE, action, R.drawable.ic_home)
                    break
                }
                false -> {
                    list += symbols.tile("more:stockhome", context.getString(R.string.tile_stock_home), Section.MORE, TileAction.AppDetails(pkg), R.drawable.ic_home)
                    break
                }
                null -> Unit
            }
        }
        return list
    }

    private companion object {
        val TV_APPS = setOf("com.mediatek.wwtv.tvcenter", "com.android.tv", "com.google.android.tv")
        val STOCK_HOME_PACKAGES = listOf(
            "com.google.android.apps.tv.launcherx",
            "com.google.android.tvlauncher",
        )
    }
}

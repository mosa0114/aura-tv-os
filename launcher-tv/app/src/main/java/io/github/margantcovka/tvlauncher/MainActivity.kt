package io.github.margantcovka.tvlauncher

import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.LayoutDirection
import androidx.lifecycle.lifecycleScope
import io.github.margantcovka.tvlauncher.data.AuraLanguage
import io.github.margantcovka.tvlauncher.data.AuraTheme
import io.github.margantcovka.tvlauncher.data.Catalog
import io.github.margantcovka.tvlauncher.data.Images
import io.github.margantcovka.tvlauncher.data.Launcher
import io.github.margantcovka.tvlauncher.data.LauncherPrefs
import io.github.margantcovka.tvlauncher.data.LauncherRepository
import io.github.margantcovka.tvlauncher.data.LauncherTile
import io.github.margantcovka.tvlauncher.data.ResolvedShortcut
import io.github.margantcovka.tvlauncher.data.SafeSystemIntents
import io.github.margantcovka.tvlauncher.data.TileAction
import io.github.margantcovka.tvlauncher.data.TileSpec
import io.github.margantcovka.tvlauncher.ui.HomeScreen
import io.github.margantcovka.tvlauncher.ui.RamSnapshot
import io.github.margantcovka.tvlauncher.ui.SettingsScreen
import io.github.margantcovka.tvlauncher.ui.Tokens
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.Locale
import kotlin.math.roundToInt

class MainActivity : ComponentActivity() {

    private enum class Screen { HOME, CONTROL_CENTER }

    private lateinit var spec: TileSpec
    private lateinit var repository: LauncherRepository
    private lateinit var launcher: Launcher
    private var catalog by mutableStateOf<Catalog?>(null)
    private var screen by mutableStateOf(Screen.HOME)
    private var homePresses by mutableIntStateOf(0)
    private var theme by mutableStateOf(AuraTheme.MIDNIGHT_GLASS)
    private var language by mutableStateOf(AuraLanguage.SYSTEM)
    private var ramSnapshot by mutableStateOf(RamSnapshot(0L, 0L))
    private var shortcuts by mutableStateOf<List<ResolvedShortcut>>(emptyList())
    private var phoneShareIntent by mutableStateOf<Intent?>(null)

    override fun attachBaseContext(newBase: Context) {
        val savedLang = runCatching { LauncherPrefs(newBase).language() }.getOrDefault(AuraLanguage.SYSTEM)
        val wrapped = when (savedLang) {
            AuraLanguage.AR -> wrapLocale(newBase, Locale.forLanguageTag("ar"))
            AuraLanguage.EN -> wrapLocale(newBase, Locale.ENGLISH)
            AuraLanguage.SYSTEM -> newBase
        }
        super.attachBaseContext(wrapped)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Debug.flags = intent?.getIntExtra("dbg", 0) ?: 0
        spec = tileSpec()
        repository = LauncherRepository(this, spec)
        launcher = Launcher(this)
        theme = repository.prefs.theme()
        language = repository.prefs.language()
        shortcuts = SafeSystemIntents.availableShortcuts(packageManager)
        phoneShareIntent = SafeSystemIntents.resolvePhoneShareIntent(packageManager)
        ramSnapshot = readRam()

        val isHome = intent?.hasCategory(Intent.CATEGORY_HOME) == true
        setContent {
            val dir = when (language) {
                AuraLanguage.AR -> LayoutDirection.Rtl
                AuraLanguage.EN -> LayoutDirection.Ltr
                AuraLanguage.SYSTEM -> if (resources.configuration.layoutDirection == android.view.View.LAYOUT_DIRECTION_RTL) LayoutDirection.Rtl else LayoutDirection.Ltr
            }
            CompositionLocalProvider(LocalLayoutDirection provides dir) {
                val current = catalog
                if (screen == Screen.CONTROL_CENTER && current != null) {
                    SettingsScreen(
                        catalog = current,
                        theme = theme,
                        language = language,
                        ram = ramSnapshot,
                        shortcuts = shortcuts,
                        phoneShareIntent = phoneShareIntent,
                        onCycleTheme = {
                            val next = theme.next()
                            repository.prefs.setTheme(next)
                            theme = next
                        },
                        onCycleLanguage = {
                            val next = language.next()
                            repository.prefs.setLanguage(next)
                            language = next
                            recreate()
                        },
                        onLaunchShortcut = { intent -> launcher.openIntent(intent) },
                        onEscapeHatch = {
                            val (escapeIntent, stockEnabled) = SafeSystemIntents.resolveEscapeHatchIntent(packageManager)
                            if (!stockEnabled) toast(getString(R.string.toast_escape_disabled))
                            launcher.openIntent(escapeIntent)
                        },
                        onToggleHidden = { tile -> repository.prefs.setHidden(tile.key, tile.key !in current.hidden); rearrange() },
                        onResetOrder = { repository.prefs.resetOrder(); rearrange(); toast(getString(R.string.toast_order_reset)) },
                        onBack = { screen = Screen.HOME },
                    )
                } else {
                    HomeScreen(
                        catalog = current,
                        spec = spec,
                        isHome = isHome,
                        homePresses = homePresses,
                        backgroundColor = Color(theme.bgHex),
                        onOpen = ::open,
                        onAppInfo = { tile -> (tile.action as? TileAction.App)?.let(launcher::appInfo) },
                        onHide = { tile -> repository.prefs.setHidden(tile.key, true); rearrange() },
                        onTogglePin = { tile ->
                            if (!repository.prefs.togglePinned(tile.key)) {
                                toast(getString(R.string.toast_dock_full))
                            } else {
                                rearrange()
                            }
                        },
                        onReorder = { section, keys -> current?.let { repository.prefs.setOrder(it.orderWith(section, keys)) }; rearrange() },
                        onOpenControlCenter = {
                            ramSnapshot = readRam()
                            shortcuts = SafeSystemIntents.availableShortcuts(packageManager)
                            phoneShareIntent = SafeSystemIntents.resolvePhoneShareIntent(packageManager)
                            screen = Screen.CONTROL_CENTER
                        },
                    )
                }
            }
        }
        window.setBackgroundDrawable(null)
    }

    override fun onResume() {
        super.onResume()
        ramSnapshot = readRam()
        lifecycleScope.launch {
            val fresh = withContext(Dispatchers.Default) { repository.load() }
            if (!fresh.sameAs(catalog)) catalog = fresh
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (intent.hasCategory(Intent.CATEGORY_HOME)) {
            if (screen != Screen.HOME) screen = Screen.HOME else homePresses++
        }
    }

    private fun open(tile: LauncherTile) {
        if (tile.action == TileAction.LauncherSettings) {
            ramSnapshot = readRam()
            shortcuts = SafeSystemIntents.availableShortcuts(packageManager)
            phoneShareIntent = SafeSystemIntents.resolvePhoneShareIntent(packageManager)
            screen = Screen.CONTROL_CENTER
        } else if (!launcher.open(tile.action)) {
            toast(getString(R.string.toast_open_failed, tile.title))
        }
    }

    private fun rearrange() {
        catalog = repository.arrange()
    }

    private fun readRam(): RamSnapshot {
        val am = getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager ?: return RamSnapshot(0, 0)
        val info = ActivityManager.MemoryInfo()
        am.getMemoryInfo(info)
        return RamSnapshot(
            freeMb = info.availMem / (1024L * 1024L),
            totalMb = info.totalMem / (1024L * 1024L),
        )
    }

    private fun wrapLocale(base: Context, locale: Locale): Context {
        val config = Configuration(base.resources.configuration)
        config.setLocale(locale)
        config.setLayoutDirection(locale)
        return base.createConfigurationContext(config)
    }

    private fun toast(text: String) = Toast.makeText(this, text, Toast.LENGTH_SHORT).show()

    private fun Catalog.sameAs(other: Catalog?): Boolean =
        other != null &&
            hidden == other.hidden &&
            pinnedKeys == other.pinnedKeys &&
            all.size == other.all.size &&
            all.indices.all { all[it] === other.all[it] }

    private fun tileSpec(): TileSpec {
        val dm = resources.displayMetrics
        val d = dm.density
        val screenDp = dm.widthPixels / d
        val tileDp = (screenDp - 2 * Tokens.sidePadding.value - (Tokens.columns - 1) * Tokens.columnGap.value) / Tokens.columns
        val w = (tileDp * d * Tokens.focusedScale).roundToInt()
        val h = (w * 9f / 16f).roundToInt()
        return Images.tileSpec(w, h, Tokens.tileCorner.value * d * Tokens.focusedScale, Tokens.tileShadowBlur.value * d)
    }
}

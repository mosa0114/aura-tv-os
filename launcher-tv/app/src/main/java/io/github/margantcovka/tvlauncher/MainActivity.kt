package io.github.margantcovka.tvlauncher

import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.LayoutDirection
import androidx.lifecycle.lifecycleScope
import io.github.margantcovka.tvlauncher.data.AppFolder
import io.github.margantcovka.tvlauncher.data.AuraEdition
import io.github.margantcovka.tvlauncher.data.AuraLanguage
import io.github.margantcovka.tvlauncher.data.AuraTheme
import io.github.margantcovka.tvlauncher.data.AuraUpdateMode
import io.github.margantcovka.tvlauncher.data.Catalog
import io.github.margantcovka.tvlauncher.data.GridColumns
import io.github.margantcovka.tvlauncher.data.HdmiPresets
import io.github.margantcovka.tvlauncher.data.Images
import io.github.margantcovka.tvlauncher.data.Launcher
import io.github.margantcovka.tvlauncher.data.LauncherPrefs
import io.github.margantcovka.tvlauncher.data.LauncherRepository
import io.github.margantcovka.tvlauncher.data.LauncherTile
import io.github.margantcovka.tvlauncher.data.ResolvedShortcut
import io.github.margantcovka.tvlauncher.data.SafeSystemIntents
import io.github.margantcovka.tvlauncher.data.TileAction
import io.github.margantcovka.tvlauncher.data.TileSpec
import io.github.margantcovka.tvlauncher.ui.AmbientClockScreen
import io.github.margantcovka.tvlauncher.ui.HomeScreen
import io.github.margantcovka.tvlauncher.ui.PinLockOverlay
import io.github.margantcovka.tvlauncher.ui.RamSnapshot
import io.github.margantcovka.tvlauncher.ui.SettingsScreen
import io.github.margantcovka.tvlauncher.ui.Tokens
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.Locale
import kotlin.math.roundToInt

class MainActivity : ComponentActivity() {

    private enum class Screen { HOME, CONTROL_CENTER, AMBIENT_CLOCK }
    private enum class PinPromptMode {
        SET_NEW,
        UNLOCK_TILE,
        VERIFY_CLEAR_PIN,
        VERIFY_UNLOCK_TOGGLE,
        VERIFY_APP_INFO,
    }

    private lateinit var spec: TileSpec
    private lateinit var repository: LauncherRepository
    private lateinit var launcher: Launcher
    private var loadJob: Job? = null
    private var catalog by mutableStateOf<Catalog?>(null)
    private var screen by mutableStateOf(Screen.HOME)
    private var isHome by mutableStateOf(false)
    private var homePresses by mutableIntStateOf(0)
    private var theme by mutableStateOf(AuraTheme.MIDNIGHT_GLASS)
    private var edition by mutableStateOf(AuraEdition.MEDIUM)
    private var updateMode by mutableStateOf(AuraUpdateMode.AUTO_ON_SYNC)
    private var language by mutableStateOf(AuraLanguage.SYSTEM)
    private var columns by mutableIntStateOf(5)
    private var hasPin by mutableStateOf(false)
    private var pinPromptMode by mutableStateOf<PinPromptMode?>(null)
    private var pendingLockedTile by mutableStateOf<LauncherTile?>(null)
    private var pinError by mutableStateOf<String?>(null)
    private var ramSnapshot by mutableStateOf(RamSnapshot(0L, 0L))
    private var shortcuts by mutableStateOf<List<ResolvedShortcut>>(emptyList())
    private var phoneMirrorIntent by mutableStateOf<Intent?>(null)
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

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putString(STATE_SCREEN, screen.name)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Debug.flags = intent?.getIntExtra("dbg", 0) ?: 0
        val initPrefs = LauncherPrefs(this)
        intent?.getStringExtra("aura_edition")?.let { extra ->
            initPrefs.setEdition(AuraEdition.fromId(extra))
        }
        edition = initPrefs.edition()
        columns = initPrefs.columns()
        spec = tileSpec(columns)
        repository = LauncherRepository(this, spec)
        launcher = Launcher(this)
        theme = repository.prefs.theme()
        updateMode = repository.prefs.updateMode()
        language = repository.prefs.language()
        hasPin = repository.prefs.hasPin()
        isHome = intent?.hasCategory(Intent.CATEGORY_HOME) == true
        savedInstanceState?.getString(STATE_SCREEN)?.let { saved ->
            screen = runCatching { Screen.valueOf(saved) }.getOrDefault(Screen.HOME)
        }
        ramSnapshot = readRam()

        setContent {
            val dir = when (language) {
                AuraLanguage.AR -> LayoutDirection.Rtl
                AuraLanguage.EN -> LayoutDirection.Ltr
                AuraLanguage.SYSTEM -> if (resources.configuration.layoutDirection == android.view.View.LAYOUT_DIRECTION_RTL) LayoutDirection.Rtl else LayoutDirection.Ltr
            }
            CompositionLocalProvider(LocalLayoutDirection provides dir) {
                Box(Modifier.fillMaxSize()) {
                    val current = catalog
                    when {
                        screen == Screen.AMBIENT_CLOCK -> AmbientClockScreen(onWake = { screen = Screen.HOME })
                        screen == Screen.CONTROL_CENTER && current != null -> SettingsScreen(
                            catalog = current,
                            edition = edition,
                            theme = theme,
                            language = language,
                            columns = columns,
                            hasPin = hasPin,
                            updateMode = updateMode,
                            ram = ramSnapshot,
                            shortcuts = shortcuts,
                            phoneMirrorIntent = phoneMirrorIntent,
                            phoneShareIntent = phoneShareIntent,
                            onCycleEdition = {
                                val nextEd = edition.next()
                                repository.prefs.setEdition(nextEd)
                                edition = nextEd
                                columns = nextEd.defaultColumns
                                recreate()
                            },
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
                            onCycleColumns = {
                                val nextCols = GridColumns.next(columns)
                                repository.prefs.setColumns(nextCols)
                                columns = nextCols
                                recreate()
                            },
                            onConfigurePin = {
                                pinError = null
                                pinPromptMode = if (hasPin) PinPromptMode.VERIFY_CLEAR_PIN else PinPromptMode.SET_NEW
                            },
                            onCycleUpdateMode = {
                                val nextUpd = updateMode.next()
                                repository.prefs.setUpdateMode(nextUpd)
                                updateMode = nextUpd
                            },
                            onManualUpdateCheck = {
                                toast(getString(R.string.toast_manual_update_offline))
                            },
                            onOpenAmbientClock = { screen = Screen.AMBIENT_CLOCK },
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
                        else -> HomeScreen(
                            catalog = current,
                            spec = spec,
                            columns = columns,
                            liteVisuals = edition.liteVisuals,
                            isHome = isHome,
                            homePresses = homePresses,
                            backgroundColor = Color(theme.bgHex),
                            onOpen = ::openWithPinGuard,
                            onAppInfo = { tile ->
                                if (hasPin && tile.key in catalog?.lockedKeys.orEmpty()) {
                                    pendingLockedTile = tile
                                    pinError = null
                                    pinPromptMode = PinPromptMode.VERIFY_APP_INFO
                                } else {
                                    (tile.action as? TileAction.App)?.let(launcher::appInfo)
                                }
                            },
                            onHide = { tile -> repository.prefs.setHidden(tile.key, true); rearrange() },
                            onTogglePin = { tile ->
                                if (!repository.prefs.togglePinned(tile.key, maxItems = columns)) {
                                    toast(getString(R.string.toast_dock_full))
                                } else {
                                    rearrange()
                                }
                            },
                            onCycleFolder = { tile ->
                                val cur = repository.prefs.folderOf(tile.key)
                                val next = AppFolder.entries[(cur.ordinal + 1) % AppFolder.entries.size]
                                repository.prefs.setFolder(tile.key, next)
                                rearrange()
                            },
                            onCycleHdmiAlias = { tile ->
                                val cur = repository.prefs.customTitle(tile.key)
                                val idx = HdmiPresets.PRESETS.indexOf(cur)
                                val nextAlias = if (idx < 0) HdmiPresets.PRESETS.first()
                                else if (idx + 1 < HdmiPresets.PRESETS.size) HdmiPresets.PRESETS[idx + 1]
                                else null
                                repository.prefs.setCustomTitle(tile.key, nextAlias)
                                rearrange()
                            },
                            onToggleLock = { tile ->
                                if (!hasPin) {
                                    toast(getString(R.string.toast_need_pin))
                                } else if (tile.key in catalog?.lockedKeys.orEmpty()) {
                                    // Unlocking a locked app MUST verify the PIN first!
                                    pendingLockedTile = tile
                                    pinError = null
                                    pinPromptMode = PinPromptMode.VERIFY_UNLOCK_TOGGLE
                                } else {
                                    repository.prefs.toggleLocked(tile.key)
                                    rearrange()
                                }
                            },
                            onReorder = { section, keys -> current?.let { repository.prefs.setOrder(it.orderWith(section, keys)) }; rearrange() },
                            onOpenControlCenter = {
                                openControlCenter()
                            },
                        )
                    }

                    // Liquid Glass 4-Digit PIN Overlay — strictly gates ALL unlock, clear-PIN, and locked App Info flows
                    val dismissPin = {
                        pinPromptMode = null
                        pendingLockedTile = null
                        pinError = null
                    }
                    when (val mode = pinPromptMode) {
                        PinPromptMode.SET_NEW -> PinLockOverlay(
                            title = stringResource(R.string.pin_set_title),
                            subtitle = stringResource(R.string.pin_set_sub),
                            errorText = pinError,
                            onComplete = { pin ->
                                repository.prefs.setPin(pin)
                                hasPin = true
                                dismissPin()
                                toast(getString(R.string.toast_pin_saved))
                            },
                            onDismiss = dismissPin,
                        )
                        PinPromptMode.UNLOCK_TILE,
                        PinPromptMode.VERIFY_CLEAR_PIN,
                        PinPromptMode.VERIFY_UNLOCK_TOGGLE,
                        PinPromptMode.VERIFY_APP_INFO,
                        -> PinLockOverlay(
                            title = stringResource(R.string.pin_enter_title),
                            subtitle = stringResource(R.string.pin_enter_sub),
                            errorText = pinError,
                            onComplete = { pin ->
                                if (repository.prefs.verifyPin(pin)) {
                                    val target = pendingLockedTile
                                    dismissPin()
                                    when (mode) {
                                        PinPromptMode.UNLOCK_TILE -> if (target != null) openDirect(target)
                                        PinPromptMode.VERIFY_CLEAR_PIN -> {
                                            repository.prefs.setPin(null)
                                            hasPin = false
                                            rearrange()
                                            toast(getString(R.string.toast_pin_cleared))
                                        }
                                        PinPromptMode.VERIFY_UNLOCK_TOGGLE -> {
                                            if (target != null) {
                                                repository.prefs.toggleLocked(target.key)
                                                rearrange()
                                            }
                                        }
                                        PinPromptMode.VERIFY_APP_INFO -> {
                                            (target?.action as? TileAction.App)?.let(launcher::appInfo)
                                        }
                                        PinPromptMode.SET_NEW -> Unit
                                    }
                                } else {
                                    pinError = getString(R.string.pin_wrong)
                                }
                            },
                            onDismiss = dismissPin,
                        )
                        null -> Unit
                    }
                }
            }
        }
        window.setBackgroundDrawable(null)
    }

    override fun onResume() {
        super.onResume()
        ramSnapshot = readRam()
        loadJob?.cancel()
        loadJob = lifecycleScope.launch {
            val loaded = withContext(Dispatchers.Default) {
                Triple(
                    repository.load(),
                    SafeSystemIntents.availableShortcuts(packageManager),
                    SafeSystemIntents.resolvePhoneMirrorIntent(packageManager) to
                        SafeSystemIntents.resolvePhoneShareIntent(packageManager),
                )
            }
            shortcuts = loaded.second
            phoneMirrorIntent = loaded.third.first
            phoneShareIntent = loaded.third.second
            if (!loaded.first.sameAs(catalog)) catalog = loaded.first
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        intent.getStringExtra("aura_edition")?.let { extra ->
            val nextEd = AuraEdition.fromId(extra)
            if (nextEd != edition) {
                repository.prefs.setEdition(nextEd)
                edition = nextEd
                columns = nextEd.defaultColumns
                recreate()
                return
            }
        }
        if (intent.hasCategory(Intent.CATEGORY_HOME)) {
            isHome = true
            pinPromptMode = null
            pendingLockedTile = null
            pinError = null
            if (screen != Screen.HOME) screen = Screen.HOME else homePresses++
        }
    }

    private fun openControlCenter() {
        ramSnapshot = readRam()
        screen = Screen.CONTROL_CENTER
        lifecycleScope.launch {
            val (s, m, p) = withContext(Dispatchers.Default) {
                Triple(
                    SafeSystemIntents.availableShortcuts(packageManager),
                    SafeSystemIntents.resolvePhoneMirrorIntent(packageManager),
                    SafeSystemIntents.resolvePhoneShareIntent(packageManager),
                )
            }
            shortcuts = s
            phoneMirrorIntent = m
            phoneShareIntent = p
        }
    }

    private fun openWithPinGuard(tile: LauncherTile) {
        if (hasPin && tile.key in catalog?.lockedKeys.orEmpty()) {
            pendingLockedTile = tile
            pinError = null
            pinPromptMode = PinPromptMode.UNLOCK_TILE
        } else {
            openDirect(tile)
        }
    }

    private fun openDirect(tile: LauncherTile) {
        if (tile.action == TileAction.LauncherSettings) {
            openControlCenter()
        } else if (!launcher.open(tile.action)) {
            toast(getString(R.string.toast_open_failed, catalog?.displayTitle(tile) ?: tile.title))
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
            folders == other.folders &&
            aliases == other.aliases &&
            lockedKeys == other.lockedKeys &&
            all.size == other.all.size &&
            all.indices.all { all[it] === other.all[it] }

    private fun tileSpec(cols: Int): TileSpec {
        val dm = resources.displayMetrics
        val d = dm.density
        val screenDp = dm.widthPixels / d
        val tileDp = (screenDp - 2 * Tokens.sidePadding.value - (cols - 1) * Tokens.columnGap.value) / cols
        val w = (tileDp * d * Tokens.focusedScale).roundToInt()
        val h = (w * 9f / 16f).roundToInt()
        return Images.tileSpec(w, h, Tokens.tileCorner.value * d * Tokens.focusedScale, Tokens.tileShadowBlur.value * d)
    }

    private companion object {
        const val STATE_SCREEN = "aura_screen"
    }
}

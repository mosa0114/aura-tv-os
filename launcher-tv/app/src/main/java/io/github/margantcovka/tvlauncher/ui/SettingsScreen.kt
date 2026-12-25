package io.github.margantcovka.tvlauncher.ui

import android.content.Intent
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.margantcovka.tvlauncher.R
import io.github.margantcovka.tvlauncher.data.AuraEdition
import io.github.margantcovka.tvlauncher.data.AuraLanguage
import io.github.margantcovka.tvlauncher.data.AuraTheme
import io.github.margantcovka.tvlauncher.data.AuraUpdateMode
import io.github.margantcovka.tvlauncher.data.Catalog
import io.github.margantcovka.tvlauncher.data.LauncherTile
import io.github.margantcovka.tvlauncher.data.ResolvedShortcut
import io.github.margantcovka.tvlauncher.data.Section
import io.github.margantcovka.tvlauncher.data.SystemShortcutKind

data class RamSnapshot(val freeMb: Long, val totalMb: Long)

private sealed interface ControlItem {
    data class Header(val text: String) : ControlItem
    data object RamRow : ControlItem
    data object EditionRow : ControlItem
    data object ThemeRow : ControlItem
    data object LanguageRow : ControlItem
    data object ColumnsRow : ControlItem
    data object PinLockRow : ControlItem
    data object UpdateModeRow : ControlItem
    data object ManualUpdateRow : ControlItem
    data class ShortcutRow(val shortcut: ResolvedShortcut) : ControlItem
    data object PhoneMirrorRow : ControlItem
    data object PhoneShareRow : ControlItem
    data object AmbientClockRow : ControlItem
    data object EscapeHatchRow : ControlItem
    data class Toggle(val tile: LauncherTile) : ControlItem
    data object ResetOrder : ControlItem
}

/** Apple TV-inspired Control Center: RAM monitor, themes, AR/EN RTL toggle, guarded system shortcuts, Escape Hatch, and tile manager. */
@Composable
fun SettingsScreen(
    catalog: Catalog,
    edition: AuraEdition,
    theme: AuraTheme,
    language: AuraLanguage,
    columns: Int,
    hasPin: Boolean,
    updateMode: AuraUpdateMode,
    ram: RamSnapshot,
    shortcuts: List<ResolvedShortcut>,
    phoneMirrorIntent: Intent?,
    phoneShareIntent: Intent?,
    onCycleEdition: () -> Unit,
    onCycleTheme: () -> Unit,
    onCycleLanguage: () -> Unit,
    onCycleColumns: () -> Unit,
    onConfigurePin: () -> Unit,
    onCycleUpdateMode: () -> Unit,
    onManualUpdateCheck: () -> Unit,
    onOpenAmbientClock: () -> Unit,
    onLaunchShortcut: (Intent) -> Unit,
    onEscapeHatch: () -> Unit,
    onToggleHidden: (LauncherTile) -> Unit,
    onResetOrder: () -> Unit,
    onBack: () -> Unit,
) {
    BackHandler(onBack = onBack)
    val items = buildList {
        add(ControlItem.Header(stringResource(R.string.settings_appearance)))
        add(ControlItem.RamRow)
        add(ControlItem.EditionRow)
        add(ControlItem.ThemeRow)
        add(ControlItem.LanguageRow)
        add(ControlItem.ColumnsRow)
        add(ControlItem.PinLockRow)
        add(ControlItem.UpdateModeRow)
        add(ControlItem.ManualUpdateRow)

        add(ControlItem.Header(stringResource(R.string.settings_shortcuts)))
        if (phoneMirrorIntent != null) add(ControlItem.PhoneMirrorRow)
        if (phoneShareIntent != null) add(ControlItem.PhoneShareRow)
        add(ControlItem.AmbientClockRow)
        shortcuts.forEach { add(ControlItem.ShortcutRow(it)) }
        add(ControlItem.EscapeHatchRow)

        val headers = mapOf(
            Section.APPS to stringResource(R.string.section_apps),
            Section.SOURCES to stringResource(R.string.section_sources),
            Section.MORE to stringResource(R.string.section_more),
        )
        Section.entries.forEach { section ->
            val tiles = catalog.all.filter { it.section == section && it.hideable }
            if (tiles.isNotEmpty()) {
                add(ControlItem.Header(headers.getValue(section)))
                tiles.forEach { add(ControlItem.Toggle(it)) }
            }
        }
        add(ControlItem.Header(stringResource(R.string.settings_order)))
        add(ControlItem.ResetOrder)
    }

    val first = remember { FocusRequester() }
    LaunchedEffect(Unit) {
        withFrameNanos { }
        runCatching { first.requestFocus() }
    }
    val firstFocusable = items.indexOfFirst { it !is ControlItem.Header && it !is ControlItem.RamRow }

    Row(Modifier.fillMaxSize().drawBehind { drawRect(Color(theme.bgHex)) }) {
        Column(Modifier.fillMaxHeight().width(330.dp).padding(start = Tokens.sidePadding, top = 72.dp, end = 24.dp)) {
            BasicText(
                stringResource(R.string.settings_title),
                style = TextStyle(color = Tokens.textPrimary, fontSize = 38.sp, fontFamily = InterDisplay, fontWeight = FontWeight.Bold),
            )
            Spacer(Modifier.height(16.dp))
            BasicText(
                stringResource(R.string.settings_hint),
                style = TextStyle(color = Tokens.textSecondary, fontSize = 15.sp, fontFamily = InterDisplay, fontWeight = FontWeight.Medium, lineHeight = 21.sp),
            )
        }
        LazyColumn(
            modifier = Modifier.fillMaxHeight().weight(1f),
            contentPadding = PaddingValues(top = 56.dp, bottom = 56.dp, end = Tokens.sidePadding),
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            itemsIndexed(items, key = { _, item ->
                when (item) {
                    is ControlItem.Header -> "h:${item.text}"
                    ControlItem.RamRow -> "ram"
                    ControlItem.EditionRow -> "edition"
                    ControlItem.ThemeRow -> "theme"
                    ControlItem.LanguageRow -> "lang"
                    ControlItem.ColumnsRow -> "cols"
                    ControlItem.PinLockRow -> "pin"
                    ControlItem.UpdateModeRow -> "upd_mode"
                    ControlItem.ManualUpdateRow -> "upd_manual"
                    is ControlItem.ShortcutRow -> "sc:${item.shortcut.kind.name}"
                    ControlItem.PhoneMirrorRow -> "phonemirror"
                    ControlItem.PhoneShareRow -> "phoneshare"
                    ControlItem.AmbientClockRow -> "ambient"
                    ControlItem.EscapeHatchRow -> "escape"
                    is ControlItem.Toggle -> item.tile.key
                    ControlItem.ResetOrder -> "reset"
                }
            }) { index, item ->
                val focusModifier = if (index == firstFocusable) Modifier.focusRequester(first) else Modifier
                when (item) {
                    is ControlItem.Header -> BasicText(
                        item.text,
                        style = TextStyle(color = Tokens.textSecondary, fontSize = Tokens.sectionLabelSize, fontFamily = InterDisplay, fontWeight = FontWeight.SemiBold),
                        modifier = Modifier.padding(start = 14.dp, top = 18.dp, bottom = 6.dp),
                    )
                    ControlItem.RamRow -> Row(Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 10.dp)) {
                        BasicText(
                            stringResource(R.string.settings_ram),
                            style = TextStyle(color = Tokens.textSecondary, fontSize = 16.sp, fontFamily = InterDisplay, fontWeight = FontWeight.Medium),
                            modifier = Modifier.weight(1f),
                        )
                        BasicText(
                            stringResource(R.string.ram_value, ram.freeMb, ram.totalMb),
                            style = TextStyle(color = Tokens.textPrimary, fontSize = 16.sp, fontFamily = InterDisplay, fontWeight = FontWeight.SemiBold),
                        )
                    }
                    ControlItem.EditionRow -> ValueRow(
                        title = stringResource(R.string.settings_edition),
                        value = stringResource(
                            when (edition) {
                                AuraEdition.STANDARD -> R.string.edition_standard
                                AuraEdition.MEDIUM -> R.string.edition_medium
                                AuraEdition.LITE -> R.string.edition_lite
                            },
                        ),
                        dimValue = false,
                        onClick = onCycleEdition,
                        modifier = focusModifier,
                    )
                    ControlItem.ThemeRow -> ValueRow(
                        title = stringResource(R.string.settings_theme),
                        value = stringResource(
                            when (theme) {
                                AuraTheme.MIDNIGHT_GLASS -> R.string.theme_midnight
                                AuraTheme.OLED_BLACK -> R.string.theme_oled
                                AuraTheme.DEEP_SLATE -> R.string.theme_slate
                            },
                        ),
                        dimValue = false,
                        onClick = onCycleTheme,
                        modifier = focusModifier,
                    )
                    ControlItem.LanguageRow -> ValueRow(
                        title = stringResource(R.string.settings_language),
                        value = stringResource(
                            when (language) {
                                AuraLanguage.SYSTEM -> R.string.lang_system
                                AuraLanguage.AR -> R.string.lang_ar
                                AuraLanguage.EN -> R.string.lang_en
                            },
                        ),
                        dimValue = false,
                        onClick = onCycleLanguage,
                        modifier = focusModifier,
                    )
                    ControlItem.ColumnsRow -> ValueRow(
                        title = stringResource(R.string.settings_columns),
                        value = stringResource(R.string.columns_value, columns),
                        dimValue = false,
                        onClick = onCycleColumns,
                        modifier = focusModifier,
                    )
                    ControlItem.PinLockRow -> ValueRow(
                        title = stringResource(R.string.settings_pin_lock),
                        value = stringResource(if (hasPin) R.string.pin_status_set else R.string.pin_status_off),
                        dimValue = !hasPin,
                        onClick = onConfigurePin,
                        modifier = focusModifier,
                    )
                    ControlItem.UpdateModeRow -> ValueRow(
                        title = stringResource(R.string.settings_update_mode),
                        value = stringResource(
                            when (updateMode) {
                                AuraUpdateMode.AUTO_ON_SYNC -> R.string.update_mode_auto
                                AuraUpdateMode.MANUAL -> R.string.update_mode_manual
                            },
                        ),
                        dimValue = false,
                        onClick = onCycleUpdateMode,
                        modifier = focusModifier,
                    )
                    ControlItem.ManualUpdateRow -> ValueRow(
                        title = stringResource(R.string.settings_manual_update),
                        value = stringResource(R.string.launcher_version_tag),
                        dimValue = false,
                        onClick = onManualUpdateCheck,
                        modifier = focusModifier,
                    )
                    ControlItem.AmbientClockRow -> FocusRow(
                        onClick = onOpenAmbientClock,
                        modifier = focusModifier.fillMaxWidth(),
                    ) { color ->
                        BasicText(
                            stringResource(R.string.shortcut_ambient_clock),
                            style = TextStyle(color = color, fontSize = 17.sp, fontFamily = InterDisplay, fontWeight = FontWeight.SemiBold),
                        )
                    }
                    is ControlItem.ShortcutRow -> FocusRow(
                        onClick = { onLaunchShortcut(item.shortcut.intent) },
                        modifier = focusModifier.fillMaxWidth(),
                    ) { color ->
                        BasicText(
                            shortcutLabel(item.shortcut.kind),
                            style = TextStyle(color = color, fontSize = 17.sp, fontFamily = InterDisplay, fontWeight = FontWeight.SemiBold),
                        )
                    }
                    ControlItem.PhoneMirrorRow -> FocusRow(
                        onClick = { phoneMirrorIntent?.let(onLaunchShortcut) },
                        modifier = focusModifier.fillMaxWidth(),
                    ) { color ->
                        BasicText(
                            stringResource(R.string.shortcut_phone_mirror),
                            style = TextStyle(color = color, fontSize = 17.sp, fontFamily = InterDisplay, fontWeight = FontWeight.SemiBold),
                        )
                    }
                    ControlItem.PhoneShareRow -> FocusRow(
                        onClick = { phoneShareIntent?.let(onLaunchShortcut) },
                        modifier = focusModifier.fillMaxWidth(),
                    ) { color ->
                        BasicText(
                            stringResource(R.string.shortcut_phone_share),
                            style = TextStyle(color = color, fontSize = 17.sp, fontFamily = InterDisplay, fontWeight = FontWeight.SemiBold),
                        )
                    }
                    ControlItem.EscapeHatchRow -> FocusRow(
                        onClick = onEscapeHatch,
                        modifier = focusModifier.fillMaxWidth(),
                    ) { color ->
                        BasicText(
                            stringResource(R.string.shortcut_escape_stock),
                            style = TextStyle(color = color, fontSize = 17.sp, fontFamily = InterDisplay, fontWeight = FontWeight.SemiBold),
                        )
                    }
                    is ControlItem.Toggle -> {
                        val shown = item.tile.key !in catalog.hidden
                        FocusRow(onClick = { onToggleHidden(item.tile) }, modifier = focusModifier.fillMaxWidth()) { color ->
                            Image(item.tile.image, contentDescription = null, modifier = Modifier.size(width = 64.dp, height = 36.dp))
                            Spacer(Modifier.width(16.dp))
                            BasicText(
                                catalog.displayTitle(item.tile),
                                style = TextStyle(color = color, fontSize = 17.sp, fontFamily = InterDisplay, fontWeight = FontWeight.SemiBold),
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.weight(1f),
                            )
                            BasicText(
                                stringResource(if (shown) R.string.settings_shown else R.string.settings_hidden),
                                style = TextStyle(color = color.copy(alpha = if (shown) 0.9f else 0.5f), fontSize = 15.sp, fontFamily = InterDisplay, fontWeight = FontWeight.Medium),
                            )
                        }
                    }
                    ControlItem.ResetOrder -> FocusRow(onClick = onResetOrder, modifier = focusModifier.fillMaxWidth()) { color ->
                        BasicText(
                            stringResource(R.string.settings_reset_order),
                            style = TextStyle(color = color, fontSize = 17.sp, fontFamily = InterDisplay, fontWeight = FontWeight.SemiBold),
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun shortcutLabel(kind: SystemShortcutKind): String = when (kind) {
    SystemShortcutKind.WIFI -> stringResource(R.string.shortcut_wifi)
    SystemShortcutKind.BLUETOOTH -> stringResource(R.string.shortcut_bluetooth)
    SystemShortcutKind.SCREENSAVER -> stringResource(R.string.shortcut_screensaver)
    SystemShortcutKind.SYSTEM_SETTINGS -> stringResource(R.string.shortcut_system)
}

@Composable
private fun ValueRow(title: String, value: String, dimValue: Boolean, onClick: () -> Unit, modifier: Modifier) {
    FocusRow(onClick = onClick, modifier = modifier.fillMaxWidth()) { color ->
        BasicText(
            title,
            style = TextStyle(color = color, fontSize = 17.sp, fontFamily = InterDisplay, fontWeight = FontWeight.SemiBold),
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f),
        )
        BasicText(
            value,
            style = TextStyle(color = color.copy(alpha = if (dimValue) 0.5f else 0.9f), fontSize = 15.sp, fontFamily = InterDisplay, fontWeight = FontWeight.Medium),
        )
    }
}

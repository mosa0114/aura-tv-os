package io.github.margantcovka.tvlauncher.data

import android.content.Context

enum class AuraTheme(val id: String, val bgHex: Long) {
    MIDNIGHT_GLASS("midnight", 0xFF0B0B0DL),
    OLED_BLACK("oled", 0xFF000000L),
    DEEP_SLATE("slate", 0xFF101622L);

    fun next(): AuraTheme = entries[(ordinal + 1) % entries.size]

    companion object {
        fun fromId(id: String?): AuraTheme = entries.firstOrNull { it.id == id } ?: MIDNIGHT_GLASS
    }
}

enum class AuraLanguage(val id: String) {
    SYSTEM("system"),
    AR("ar"),
    EN("en");

    fun next(): AuraLanguage = entries[(ordinal + 1) % entries.size]

    companion object {
        fun fromId(id: String?): AuraLanguage = entries.firstOrNull { it.id == id } ?: SYSTEM
    }
}

/** Order, hidden tiles, pinned Glass Dock favorites, theme, and language preferences. */
class LauncherPrefs(context: Context) {

    private val prefs = context.getSharedPreferences("aura_launcher", Context.MODE_PRIVATE)

    fun order(): List<String> = prefs.getString(KEY_ORDER, null)?.split('\n')?.filter { it.isNotEmpty() } ?: emptyList()

    fun setOrder(keys: List<String>) = prefs.edit().putString(KEY_ORDER, keys.joinToString("\n")).apply()

    fun resetOrder() = prefs.edit().remove(KEY_ORDER).apply()

    fun hidden(): Set<String> = prefs.getStringSet(KEY_HIDDEN, null)?.toSet() ?: emptySet()

    fun setHidden(key: String, hidden: Boolean) {
        val next = hidden().toMutableSet().apply { if (hidden) add(key) else remove(key) }
        prefs.edit().putStringSet(KEY_HIDDEN, next).apply()
    }

    fun pinned(): List<String> = prefs.getString(KEY_PINNED, null)?.split('\n')?.filter { it.isNotEmpty() } ?: emptyList()

    fun togglePinned(key: String): Boolean {
        val current = pinned().toMutableList()
        if (key in current) {
            current.remove(key)
            prefs.edit().putString(KEY_PINNED, current.joinToString("\n")).apply()
            return true
        }
        if (current.size >= MAX_DOCK_ITEMS) return false
        current.add(key)
        prefs.edit().putString(KEY_PINNED, current.joinToString("\n")).apply()
        return true
    }

    fun theme(): AuraTheme = AuraTheme.fromId(prefs.getString(KEY_THEME, null))

    fun setTheme(theme: AuraTheme) = prefs.edit().putString(KEY_THEME, theme.id).apply()

    fun language(): AuraLanguage = AuraLanguage.fromId(prefs.getString(KEY_LANG, null))

    fun setLanguage(lang: AuraLanguage) = prefs.edit().putString(KEY_LANG, lang.id).apply()

    companion object {
        const val MAX_DOCK_ITEMS = 5
        private const val KEY_ORDER = "order"
        private const val KEY_HIDDEN = "hidden"
        private const val KEY_PINNED = "pinned"
        private const val KEY_THEME = "theme"
        private const val KEY_LANG = "lang"
    }
}

/** Complete ordered catalog + hidden set + pinned Glass Dock favorites. */
class Catalog(
    val all: List<LauncherTile>,
    val hidden: Set<String>,
    val pinnedKeys: List<String> = emptyList(),
) {

    fun pinnedTiles(): List<LauncherTile> {
        val byKey = all.filter { it.key !in hidden }.associateBy { it.key }
        return pinnedKeys.mapNotNull { byKey[it] }
    }

    fun visible(section: Section): List<LauncherTile> {
        val pinnedSet = pinnedKeys.toSet()
        return all.filter { it.section == section && it.key !in hidden && it.key !in pinnedSet }
    }

    fun orderWith(section: Section, visibleKeys: List<String>): List<String> {
        val pinnedSet = pinnedKeys.toSet()
        val queue = ArrayDeque(visibleKeys)
        return all.map { tile ->
            if (tile.section == section && tile.key !in hidden && tile.key !in pinnedSet && queue.isNotEmpty()) {
                queue.removeFirst()
            } else {
                tile.key
            }
        }
    }

    companion object {
        fun arrange(tiles: List<LauncherTile>, prefs: LauncherPrefs): Catalog {
            val index = prefs.order().withIndex().associate { (i, key) -> key to i }
            val arranged = tiles.withIndex()
                .sortedWith(compareBy({ it.value.section.ordinal }, { index[it.value.key] ?: Int.MAX_VALUE }, { it.index }))
                .map { it.value }
            return Catalog(arranged, prefs.hidden(), prefs.pinned())
        }
    }
}

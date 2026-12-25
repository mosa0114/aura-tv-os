package io.github.margantcovka.tvlauncher.data

import android.content.Context
import java.security.MessageDigest
import java.security.SecureRandom
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.PBEKeySpec

enum class AuraEdition(val id: String, val defaultColumns: Int, val liteVisuals: Boolean) {
    STANDARD("standard", 5, false),
    MEDIUM("medium", 5, false),
    LITE("lite", 4, true);

    fun next(): AuraEdition = entries[(ordinal + 1) % entries.size]

    companion object {
        fun fromId(id: String?): AuraEdition = entries.firstOrNull { it.id == id } ?: MEDIUM
    }
}

enum class AuraUpdateMode(val id: String) {
    AUTO_ON_SYNC("auto"),
    MANUAL("manual");

    fun next(): AuraUpdateMode = entries[(ordinal + 1) % entries.size]

    companion object {
        fun fromId(id: String?): AuraUpdateMode = entries.firstOrNull { it.id == id } ?: AUTO_ON_SYNC
    }
}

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

enum class AppFolder(val id: String) {
    ALL("all"),
    STREAMING("streaming"),
    GAMES("games"),
    TOOLS("tools");

    companion object {
        fun fromId(id: String?): AppFolder = entries.firstOrNull { it.id == id } ?: ALL
    }
}

object PinHasher {
    private const val ITERATIONS = 50_000
    private const val KEY_BITS = 256

    fun generateSaltHex(): String {
        val bytes = ByteArray(16)
        SecureRandom().nextBytes(bytes)
        return bytes.joinToString("") { "%02x".format(it) }
    }

    fun hash(pin: String, saltHex: String): String {
        val spec = PBEKeySpec(pin.toCharArray(), saltHex.toByteArray(Charsets.UTF_8), ITERATIONS, KEY_BITS)
        val derived = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded
        return derived.joinToString("") { "%02x".format(it) }
    }

    fun matches(pin: String, saltHex: String?, storedHash: String?): Boolean {
        if (saltHex.isNullOrBlank() || storedHash.isNullOrBlank()) return false
        val actual = hash(pin, saltHex).toByteArray(Charsets.UTF_8)
        val expected = storedHash.toByteArray(Charsets.UTF_8)
        return MessageDigest.isEqual(actual, expected)
    }
}

object GridColumns {
    val ALLOWED = listOf(4, 5, 6)
    fun next(current: Int): Int {
        val idx = ALLOWED.indexOf(current)
        return ALLOWED[(if (idx < 0) 1 else idx + 1) % ALLOWED.size]
    }
}

object HdmiPresets {
    val PRESETS = listOf("PlayStation 5", "Xbox", "Nintendo Switch", "PC", "Receiver", "Apple TV")
}

/** Order, hidden tiles, pinned Glass Dock, folders, grid density, HDMI labels, PIN lock, theme, and language. */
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

    fun togglePinned(key: String, maxItems: Int = MAX_DOCK_ITEMS): Boolean {
        val current = pinned().toMutableList()
        if (key in current) {
            current.remove(key)
            prefs.edit().putString(KEY_PINNED, current.joinToString("\n")).apply()
            return true
        }
        val cap = minOf(maxItems, MAX_DOCK_ITEMS)
        if (current.size >= cap) return false
        current.add(key)
        prefs.edit().putString(KEY_PINNED, current.joinToString("\n")).apply()
        return true
    }

    fun columns(): Int {
        val v = prefs.getInt(KEY_COLUMNS, 5)
        return if (v in GridColumns.ALLOWED) v else 5
    }

    fun setColumns(cols: Int) {
        if (cols in GridColumns.ALLOWED) prefs.edit().putInt(KEY_COLUMNS, cols).apply()
    }

    fun folderOf(tileKey: String): AppFolder =
        AppFolder.fromId(prefs.getString("$KEY_FOLDER_PREFIX$tileKey", null))

    fun setFolder(tileKey: String, folder: AppFolder) {
        if (folder == AppFolder.ALL) {
            prefs.edit().remove("$KEY_FOLDER_PREFIX$tileKey").apply()
        } else {
            prefs.edit().putString("$KEY_FOLDER_PREFIX$tileKey", folder.id).apply()
        }
    }

    fun allFolderAssignments(): Map<String, AppFolder> {
        val out = HashMap<String, AppFolder>()
        for ((k, v) in prefs.all) {
            if (k.startsWith(KEY_FOLDER_PREFIX) && v is String) {
                val f = AppFolder.fromId(v)
                if (f != AppFolder.ALL) out[k.removePrefix(KEY_FOLDER_PREFIX)] = f
            }
        }
        return out
    }

    fun customTitle(tileKey: String): String? =
        prefs.getString("$KEY_ALIAS_PREFIX$tileKey", null)?.takeIf { it.isNotBlank() }

    fun setCustomTitle(tileKey: String, alias: String?) {
        if (alias.isNullOrBlank()) {
            prefs.edit().remove("$KEY_ALIAS_PREFIX$tileKey").apply()
        } else {
            prefs.edit().putString("$KEY_ALIAS_PREFIX$tileKey", alias.trim()).apply()
        }
    }

    fun allCustomTitles(): Map<String, String> {
        val out = HashMap<String, String>()
        for ((k, v) in prefs.all) {
            if (k.startsWith(KEY_ALIAS_PREFIX) && v is String && v.isNotBlank()) {
                out[k.removePrefix(KEY_ALIAS_PREFIX)] = v
            }
        }
        return out
    }

    fun pinHash(): String? = prefs.getString(KEY_PIN_HASH, null)

    fun pinSalt(): String? = prefs.getString(KEY_PIN_SALT, null)

    fun hasPin(): Boolean = !pinHash().isNullOrBlank() && !pinSalt().isNullOrBlank()

    fun setPin(pin: String?) {
        if (pin.isNullOrBlank()) {
            prefs.edit().remove(KEY_PIN_HASH).remove(KEY_PIN_SALT).remove(KEY_LOCKED).apply()
        } else {
            val salt = PinHasher.generateSaltHex()
            prefs.edit()
                .putString(KEY_PIN_SALT, salt)
                .putString(KEY_PIN_HASH, PinHasher.hash(pin, salt))
                .apply()
        }
    }

    fun verifyPin(pin: String): Boolean = PinHasher.matches(pin, pinSalt(), pinHash())

    fun lockedKeys(): Set<String> = prefs.getStringSet(KEY_LOCKED, null)?.toSet() ?: emptySet()

    fun toggleLocked(tileKey: String): Boolean {
        val next = lockedKeys().toMutableSet()
        val nowLocked = if (tileKey in next) {
            next.remove(tileKey)
            false
        } else {
            next.add(tileKey)
            true
        }
        prefs.edit().putStringSet(KEY_LOCKED, next).apply()
        return nowLocked
    }

    fun edition(): AuraEdition = AuraEdition.fromId(prefs.getString(KEY_EDITION, null))

    fun setEdition(edition: AuraEdition) {
        prefs.edit()
            .putString(KEY_EDITION, edition.id)
            .putInt(KEY_COLUMNS, edition.defaultColumns)
            .apply()
    }

    fun updateMode(): AuraUpdateMode = AuraUpdateMode.fromId(prefs.getString(KEY_UPDATE_MODE, null))

    fun setUpdateMode(mode: AuraUpdateMode) = prefs.edit().putString(KEY_UPDATE_MODE, mode.id).apply()

    fun theme(): AuraTheme = AuraTheme.fromId(prefs.getString(KEY_THEME, null))

    fun setTheme(theme: AuraTheme) = prefs.edit().putString(KEY_THEME, theme.id).apply()

    fun language(): AuraLanguage = AuraLanguage.fromId(prefs.getString(KEY_LANG, null))

    fun setLanguage(lang: AuraLanguage) = prefs.edit().putString(KEY_LANG, lang.id).apply()

    companion object {
        const val MAX_DOCK_ITEMS = 5
        private const val KEY_ORDER = "order"
        private const val KEY_HIDDEN = "hidden"
        private const val KEY_PINNED = "pinned"
        private const val KEY_COLUMNS = "columns"
        private const val KEY_FOLDER_PREFIX = "folder:"
        private const val KEY_ALIAS_PREFIX = "alias:"
        private const val KEY_PIN_HASH = "pin_pbkdf2"
        private const val KEY_PIN_SALT = "pin_salt"
        private const val KEY_LOCKED = "locked_tiles"
        private const val KEY_THEME = "theme"
        private const val KEY_LANG = "lang"
        private const val KEY_EDITION = "edition"
        private const val KEY_UPDATE_MODE = "update_mode"
    }
}

/** Complete ordered catalog + hidden set + pinned Glass Dock + folders + custom HDMI titles + locked set. */
class Catalog(
    val all: List<LauncherTile>,
    val hidden: Set<String>,
    val pinnedKeys: List<String> = emptyList(),
    val folders: Map<String, AppFolder> = emptyMap(),
    val aliases: Map<String, String> = emptyMap(),
    val lockedKeys: Set<String> = emptySet(),
) {

    fun displayTitle(tile: LauncherTile): String = aliases[tile.key] ?: tile.title

    fun pinnedTiles(): List<LauncherTile> {
        val byKey = all.filter { it.key !in hidden }.associateBy { it.key }
        return pinnedKeys.mapNotNull { byKey[it] }
    }

    fun visible(section: Section, activeFolder: AppFolder = AppFolder.ALL): List<LauncherTile> {
        val pinnedSet = pinnedKeys.toSet()
        return all.filter { tile ->
            tile.section == section &&
                tile.key !in hidden &&
                tile.key !in pinnedSet &&
                (section != Section.APPS || activeFolder == AppFolder.ALL || folders[tile.key] == activeFolder)
        }
    }

    fun hasAnyInFolder(folder: AppFolder): Boolean =
        folder == AppFolder.ALL || all.any { it.section == Section.APPS && it.key !in hidden && folders[it.key] == folder }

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
            return Catalog(
                all = arranged,
                hidden = prefs.hidden(),
                pinnedKeys = prefs.pinned(),
                folders = prefs.allFolderAssignments(),
                aliases = prefs.allCustomTitles(),
                lockedKeys = prefs.lockedKeys(),
            )
        }
    }
}

package io.github.margantcovka.tvlauncher

import io.github.margantcovka.tvlauncher.data.AppFolder
import io.github.margantcovka.tvlauncher.data.AuraEdition
import io.github.margantcovka.tvlauncher.data.AuraLanguage
import io.github.margantcovka.tvlauncher.data.AuraTheme
import io.github.margantcovka.tvlauncher.data.AuraUpdateMode
import io.github.margantcovka.tvlauncher.data.GridColumns
import io.github.margantcovka.tvlauncher.data.PinHasher
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AuraLauncherUnitTest {

    @Test
    fun themeCyclesDeterministically() {
        assertEquals(AuraTheme.OLED_BLACK, AuraTheme.MIDNIGHT_GLASS.next())
        assertEquals(AuraTheme.DEEP_SLATE, AuraTheme.OLED_BLACK.next())
        assertEquals(AuraTheme.MIDNIGHT_GLASS, AuraTheme.DEEP_SLATE.next())
    }

    @Test
    fun languageCyclesDeterministically() {
        assertEquals(AuraLanguage.AR, AuraLanguage.SYSTEM.next())
        assertEquals(AuraLanguage.EN, AuraLanguage.AR.next())
        assertEquals(AuraLanguage.SYSTEM, AuraLanguage.EN.next())
    }

    @Test
    fun gridColumnsCycleBetween4And6() {
        assertEquals(5, GridColumns.next(4))
        assertEquals(6, GridColumns.next(5))
        assertEquals(4, GridColumns.next(6))
    }

    @Test
    fun pinHasherUsesPerInstallSaltPbkdf2AndConstantTimeVerify() {
        val salt1 = PinHasher.generateSaltHex()
        val salt2 = PinHasher.generateSaltHex()
        assertEquals(32, salt1.length)
        assertFalse(salt1 == salt2)

        val hashed = PinHasher.hash("2580", salt1)
        assertFalse(hashed.contains("2580"))
        assertEquals(64, hashed.length)
        assertTrue(PinHasher.matches("2580", salt1, hashed))
        assertFalse(PinHasher.matches("2580", salt2, hashed))
        assertFalse(PinHasher.matches("0000", salt1, hashed))
    }

    @Test
    fun appFolderParsesSafely() {
        assertEquals(AppFolder.STREAMING, AppFolder.fromId("streaming"))
        assertEquals(AppFolder.ALL, AppFolder.fromId("unknown"))
    }

    @Test
    fun auraEditionDefinesThreeTiersAndLiteVisuals() {
        assertEquals(3, AuraEdition.entries.size)
        assertEquals(5, AuraEdition.STANDARD.defaultColumns)
        assertFalse(AuraEdition.STANDARD.liteVisuals)
        assertEquals(5, AuraEdition.MEDIUM.defaultColumns)
        assertEquals(4, AuraEdition.LITE.defaultColumns)
        assertTrue(AuraEdition.LITE.liteVisuals)
        assertEquals(AuraEdition.MEDIUM, AuraEdition.fromId("unknown"))
        assertEquals(AuraUpdateMode.MANUAL, AuraUpdateMode.AUTO_ON_SYNC.next())
        assertEquals(AuraUpdateMode.AUTO_ON_SYNC, AuraUpdateMode.MANUAL.next())
    }
}

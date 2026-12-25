package io.github.margantcovka.tvlauncher

import io.github.margantcovka.tvlauncher.data.AuraLanguage
import io.github.margantcovka.tvlauncher.data.AuraTheme
import org.junit.Assert.assertEquals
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
}

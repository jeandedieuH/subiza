package xyz.subiza.sdk

import androidx.compose.ui.graphics.Color
import xyz.subiza.sdk.ui.DefaultBrandColor
import xyz.subiza.sdk.ui.SubizaChatStrings
import xyz.subiza.sdk.ui.brandForeground
import xyz.subiza.sdk.ui.contrastRatio
import xyz.subiza.sdk.ui.relativeLuminance
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class UiLogicTest {
    @Test
    fun `typing label falls back to support label when no names`() {
        assertEquals("Support is typing…", SubizaChatStrings().typingLabel(emptyList()))
    }

    @Test
    fun `typing label renders the singular form for one name`() {
        assertEquals("Aline is typing…", SubizaChatStrings().typingLabel(listOf("Aline")))
    }

    @Test
    fun `typing label falls back to support label for multiple names`() {
        assertEquals("Support is typing…", SubizaChatStrings().typingLabel(listOf("Aline", "Ravi")))
    }

    @Test
    fun `overrides flow through copy`() {
        val custom = SubizaChatStrings().copy(typingFallback = "Equipe digitando…")
        assertEquals("Equipe digitando…", custom.typingLabel(emptyList()))
        assertEquals(SubizaChatStrings().composerPlaceholder, custom.composerPlaceholder)
    }

    @Test
    fun `dark brand colors resolve to a light foreground`() {
        assertEquals(Color(0xFFFFFFFF), brandForeground(Color(0xFF1D4ED8)))
    }

    @Test
    fun `light brand colors resolve to the dark foreground`() {
        assertEquals(Color(0xFF181207), brandForeground(DefaultBrandColor))
    }

    @Test
    fun `contrast ratios are symmetric and sane`() {
        val black = Color(0xFF000000)
        val white = Color(0xFFFFFFFF)
        assertEquals(21.0, contrastRatio(black, white), 0.01)
        assertEquals(21.0, contrastRatio(white, black), 0.01)
        assertEquals(1.0, contrastRatio(white, white), 0.001)
    }

    @Test
    fun `luminance ordering matches perception`() {
        assertTrue(relativeLuminance(Color(0xFFFFFFFF)) > relativeLuminance(Color(0xFFD6A829)))
        assertTrue(relativeLuminance(Color(0xFFD6A829)) > relativeLuminance(Color(0xFF1D4ED8)))
        assertTrue(relativeLuminance(Color(0xFF1D4ED8)) > relativeLuminance(Color(0xFF000000)))
    }
}

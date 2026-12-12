package xyz.subiza.sdk.ui

import androidx.compose.ui.graphics.Color
import kotlin.math.pow

/**
 * Accessible-foreground resolution for brand-colored chat bubbles.
 *
 * This is a deliberate port of the logic in `@subiza/shared/src/brand-contrast.ts`
 * (mirrored in the RN and Flutter SDKs). The shared TS package is private to
 * the monorepo and can never be a dependency of a published SDK, so the subset
 * the sheet needs is reimplemented per language. If the shared implementation
 * changes, mirror it everywhere.
 */

/** Matches the web widget / RN fallback brand color. */
val DefaultBrandColor = Color(0xFFD6A829)
private val DarkForeground = Color(0xFF181207)
private val LightForeground = Color(0xFFFFFFFF)

private fun linearizeChannel(channel: Double): Double =
    if (channel <= 0.04045) channel / 12.92 else ((channel + 0.055) / 1.055).pow(2.4)

/** WCAG relative luminance of an opaque color. */
fun relativeLuminance(color: Color): Double {
    val r = linearizeChannel(color.red.toDouble())
    val g = linearizeChannel(color.green.toDouble())
    val b = linearizeChannel(color.blue.toDouble())
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** WCAG contrast ratio between two opaque colors, in the range 1..21. */
fun contrastRatio(a: Color, b: Color): Double {
    val la = relativeLuminance(a)
    val lb = relativeLuminance(b)
    val lighter = maxOf(la, lb)
    val darker = minOf(la, lb)
    return (lighter + 0.05) / (darker + 0.05)
}

/** Chooses the more readable opaque foreground for a brand color. */
fun brandForeground(brand: Color): Color {
    val darkRatio = contrastRatio(DarkForeground, brand)
    val lightRatio = contrastRatio(LightForeground, brand)
    return if (lightRatio > darkRatio) LightForeground else DarkForeground
}

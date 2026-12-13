import SwiftUI
#if canImport(UIKit)
import UIKit
#else
import AppKit
#endif

// Accessible-foreground resolution for brand-colored chat bubbles.
//
// This is a deliberate port of the logic in `@subiza/shared/src/brand-contrast.ts`
// (mirrored in the RN, Flutter and Kotlin SDKs). The shared TS package is
// private to the monorepo and can never be a dependency of a published SDK,
// so the subset the sheet needs is reimplemented per language. If the shared
// implementation changes, mirror it everywhere.

/// Matches the web widget / RN fallback brand color.
public let defaultBrandColor = Color(red: 214.0 / 255.0, green: 168.0 / 255.0, blue: 41.0 / 255.0)

private let darkForeground = Color(red: 24.0 / 255.0, green: 18.0 / 255.0, blue: 7.0 / 255.0)
private let lightForeground = Color.white

private func linearizeChannel(_ channel: Double) -> Double {
    channel <= 0.04045 ? channel / 12.92 : pow((channel + 0.055) / 1.055, 2.4)
}

/// Extracts opaque sRGB components. Colors in other spaces are converted by
/// SwiftUI on render; for luminance math the closest sRGB approximation is fine.
private func srgbComponents(of color: Color) -> (r: Double, g: Double, b: Double) {
    #if canImport(UIKit)
    let uiColor = UIColor(color)
    var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
    uiColor.getRed(&r, green: &g, blue: &b, alpha: &a)
    return (Double(r), Double(g), Double(b))
    #else
    guard let nsColor = NSColor(color).usingColorSpace(.sRGB) else {
        return (0, 0, 0)
    }
    var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
    nsColor.getRed(&r, green: &g, blue: &b, alpha: &a)
    return (Double(r), Double(g), Double(b))
    #endif
}

/// WCAG relative luminance of an opaque color.
public func relativeLuminance(_ color: Color) -> Double {
    let (r, g, b) = srgbComponents(of: color)
    return 0.2126 * linearizeChannel(r) + 0.7152 * linearizeChannel(g) + 0.0722 * linearizeChannel(b)
}

/// WCAG contrast ratio between two opaque colors, in the range 1...21.
public func contrastRatio(_ a: Color, _ b: Color) -> Double {
    let la = relativeLuminance(a)
    let lb = relativeLuminance(b)
    let lighter = max(la, lb)
    let darker = min(la, lb)
    return (lighter + 0.05) / (darker + 0.05)
}

/// Chooses the more readable opaque foreground for a brand color.
public func brandForeground(_ brand: Color) -> Color {
    let darkRatio = contrastRatio(darkForeground, brand)
    let lightRatio = contrastRatio(lightForeground, brand)
    return lightRatio > darkRatio ? lightForeground : darkForeground
}

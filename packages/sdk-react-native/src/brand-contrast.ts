/**
 * Accessible-foreground resolution for brand-colored chat bubbles.
 *
 * This is a deliberate copy of the logic in `@subiza/shared/src/brand-contrast.ts`.
 * The shared package is private to the monorepo and can never be a runtime
 * dependency of a published SDK, so the subset the sheet needs is duplicated
 * here. If the shared implementation changes, mirror it.
 */

const DEFAULT_BRAND_COLOR = '#D6A829'
const DEFAULT_BRAND_FOREGROUND = '#181207'
const LIGHT_BRAND_FOREGROUND = '#FFFFFF'

/**
 * Normalizes 3/4/6/8-digit hex input, with or without `#`, to uppercase RRGGBB.
 * Alpha digits are ignored because brand colors are rendered as opaque surfaces.
 */
function normalizeHexColor(input: string): string | null {
  const trimmed = input.trim()
  if (!trimmed) return null

  const rawHex = trimmed.startsWith('#') ? trimmed.slice(1) : trimmed
  if (!/^(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(rawHex)) {
    return null
  }

  if (rawHex.length === 3 || rawHex.length === 4) {
    const expanded = rawHex
      .slice(0, 3)
      .split('')
      .map((char) => `${char}${char}`)
      .join('')
    return `#${expanded.toUpperCase()}`
  }

  return `#${rawHex.slice(0, 6).toUpperCase()}`
}

function hexToRgb(color: string) {
  const normalized = normalizeHexColor(color)
  if (!normalized) return null

  return {
    r: Number.parseInt(normalized.slice(1, 3), 16) / 255,
    g: Number.parseInt(normalized.slice(3, 5), 16) / 255,
    b: Number.parseInt(normalized.slice(5, 7), 16) / 255
  }
}

function linearizeChannel(channel: number): number {
  if (channel <= 0.04045) return channel / 12.92
  return ((channel + 0.055) / 1.055) ** 2.4
}

function getRelativeLuminance(color: string): number | null {
  const rgb = hexToRgb(color)
  if (!rgb) return null

  return (
    0.2126 * linearizeChannel(rgb.r) +
    0.7152 * linearizeChannel(rgb.g) +
    0.0722 * linearizeChannel(rgb.b)
  )
}

function getContrastRatio(colorA: string, colorB: string): number | null {
  const luminanceA = getRelativeLuminance(colorA)
  const luminanceB = getRelativeLuminance(colorB)
  if (luminanceA === null || luminanceB === null) return null

  const lighter = Math.max(luminanceA, luminanceB)
  const darker = Math.min(luminanceA, luminanceB)
  return (lighter + 0.05) / (darker + 0.05)
}

/** Resolves user-provided brand input to a valid opaque hex color. */
export function resolveBrandColor(brandColor?: string | null): string {
  if (!brandColor) return DEFAULT_BRAND_COLOR
  return normalizeHexColor(brandColor) ?? DEFAULT_BRAND_COLOR
}

/** Chooses the more readable opaque foreground for a brand color. */
export function getBrandForeground(brandColor: string = DEFAULT_BRAND_COLOR): string {
  const normalizedBrand = normalizeHexColor(brandColor)
  if (!normalizedBrand) return DEFAULT_BRAND_FOREGROUND

  const darkRatio = getContrastRatio(DEFAULT_BRAND_FOREGROUND, normalizedBrand)
  const lightRatio = getContrastRatio(LIGHT_BRAND_FOREGROUND, normalizedBrand)
  if (darkRatio === null || lightRatio === null) return DEFAULT_BRAND_FOREGROUND

  return lightRatio > darkRatio ? LIGHT_BRAND_FOREGROUND : DEFAULT_BRAND_FOREGROUND
}

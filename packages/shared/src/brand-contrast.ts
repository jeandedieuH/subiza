/**
 * Brand primitives and contrast helpers kept in a lean module because the
 * embeddable widget bundles them into both its loader and chat payloads.
 */

export const BRAND_COLOR_50 = '#FCF8ED'
export const BRAND_COLOR_500 = '#D6A829'
export const BRAND_COLOR_700 = '#926E1C'

export const DEFAULT_BRAND_COLOR = BRAND_COLOR_500
export const DEFAULT_BRAND_FOREGROUND = '#181207'
export const LIGHT_BRAND_FOREGROUND = '#FFFFFF'

interface RgbColor {
  r: number
  g: number
  b: number
}

/**
 * Normalizes 3/4/6/8-digit hex input, with or without `#`, to uppercase RRGGBB.
 * Alpha digits are ignored because brand colors are rendered as opaque surfaces.
 */
export function normalizeHexColor(input: string): string | null {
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

function hexToRgb(color: string): RgbColor | null {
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

export function getRelativeLuminance(color: string): number | null {
  const rgb = hexToRgb(color)
  if (!rgb) return null

  return (
    0.2126 * linearizeChannel(rgb.r) +
    0.7152 * linearizeChannel(rgb.g) +
    0.0722 * linearizeChannel(rgb.b)
  )
}

export function getContrastRatio(colorA: string, colorB: string): number | null {
  const luminanceA = getRelativeLuminance(colorA)
  const luminanceB = getRelativeLuminance(colorB)
  if (luminanceA === null || luminanceB === null) return null

  const lighter = Math.max(luminanceA, luminanceB)
  const darker = Math.min(luminanceA, luminanceB)
  return (lighter + 0.05) / (darker + 0.05)
}

export function hasAccessibleContrast(
  foreground: string,
  background: string,
  minimumRatio = 4.5
): boolean {
  const ratio = getContrastRatio(foreground, background)
  return ratio !== null && ratio >= minimumRatio
}

/**
 * Resolves user-provided brand input to a valid opaque hex color.
 * This keeps malformed embed settings from silently unstyling the widget.
 */
export function resolveBrandColor(brandColor?: string | null): string {
  if (!brandColor) return DEFAULT_BRAND_COLOR
  return normalizeHexColor(brandColor) ?? DEFAULT_BRAND_COLOR
}

/**
 * Chooses the more readable opaque foreground for a workspace-provided brand color.
 * Invalid CSS color input intentionally falls back to the safe default gold pairing.
 */
export function getBrandForeground(brandColor: string = DEFAULT_BRAND_COLOR): string {
  const normalizedBrand = normalizeHexColor(brandColor)
  if (!normalizedBrand) return DEFAULT_BRAND_FOREGROUND

  const darkRatio = getContrastRatio(DEFAULT_BRAND_FOREGROUND, normalizedBrand)
  const lightRatio = getContrastRatio(LIGHT_BRAND_FOREGROUND, normalizedBrand)
  if (darkRatio === null || lightRatio === null) return DEFAULT_BRAND_FOREGROUND

  return lightRatio > darkRatio ? LIGHT_BRAND_FOREGROUND : DEFAULT_BRAND_FOREGROUND
}

function mixHexChannel(start: number, end: number, amount: number): string {
  return Math.round(start + (end - start) * amount)
    .toString(16)
    .padStart(2, '0')
}

function mixHexColor(hex: string, targetHex: string, amount: number): string {
  const sr = Number.parseInt(hex.slice(1, 3), 16)
  const sg = Number.parseInt(hex.slice(3, 5), 16)
  const sb = Number.parseInt(hex.slice(5, 7), 16)
  const tr = Number.parseInt(targetHex.slice(1, 3), 16)
  const tg = Number.parseInt(targetHex.slice(3, 5), 16)
  const tb = Number.parseInt(targetHex.slice(5, 7), 16)
  return `#${mixHexChannel(sr, tr, amount)}${mixHexChannel(sg, tg, amount)}${mixHexChannel(sb, tb, amount)}`.toUpperCase()
}

/**
 * Derives an accessible accent-text shade from a workspace brand color for a
 * given surface background by gently darkening (light mode) or lightening (dark
 * mode) only as far as needed to satisfy WCAG contrast.
 */
export function getAccessibleBrandText(
  brandColor: string = DEFAULT_BRAND_COLOR,
  background = '#FFFFFF',
  minimumRatio = 4.6
): string {
  const normalizedBrand = normalizeHexColor(brandColor) ?? DEFAULT_BRAND_COLOR
  const normalizedBg = normalizeHexColor(background) ?? '#FFFFFF'
  const bgLuminance = getRelativeLuminance(normalizedBg) ?? 1
  const targetHex = bgLuminance < 0.5 ? '#FFFFFF' : '#000000'

  for (let step = 0; step <= 20; step += 1) {
    const candidate =
      step === 0 ? normalizedBrand : mixHexColor(normalizedBrand, targetHex, step / 20)
    const ratio = getContrastRatio(candidate, normalizedBg)
    if (ratio !== null && ratio >= minimumRatio) return candidate
  }

  return targetHex
}

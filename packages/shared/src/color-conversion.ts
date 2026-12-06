import { normalizeHexColor } from './brand-contrast'

export interface HsvColor {
  /** Hue in degrees, normalized to the 0–359 range. */
  h: number
  /** Saturation percentage, 0–100. */
  s: number
  /** Brightness/value percentage, 0–100. */
  v: number
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

export function normalizeHue(hue: number): number {
  return ((hue % 360) + 360) % 360
}

export function clampPercentage(value: number): number {
  return clamp(value, 0, 100)
}

/** Converts any supported hex notation into hue/saturation/value percentages. */
export function hexToHsv(input: string): HsvColor | null {
  const normalized = normalizeHexColor(input)
  if (!normalized) return null

  const r = Number.parseInt(normalized.slice(1, 3), 16) / 255
  const g = Number.parseInt(normalized.slice(3, 5), 16) / 255
  const b = Number.parseInt(normalized.slice(5, 7), 16) / 255

  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const delta = max - min

  let h = 0
  if (delta !== 0) {
    if (max === r) h = 60 * (((g - b) / delta) % 6)
    else if (max === g) h = 60 * ((b - r) / delta + 2)
    else h = 60 * ((r - g) / delta + 4)
  }

  return {
    h: normalizeHue(h),
    s: max === 0 ? 0 : (delta / max) * 100,
    v: max * 100
  }
}

/** Converts HSV percentages into an opaque uppercase RRGGBB hex color. */
export function hsvToHex(color: HsvColor): string {
  const h = normalizeHue(color.h)
  const s = clampPercentage(color.s) / 100
  const v = clampPercentage(color.v) / 100

  const chroma = v * s
  const x = chroma * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = v - chroma

  let rgb: [number, number, number]
  if (h < 60) rgb = [chroma, x, 0]
  else if (h < 120) rgb = [x, chroma, 0]
  else if (h < 180) rgb = [0, chroma, x]
  else if (h < 240) rgb = [0, x, chroma]
  else if (h < 300) rgb = [x, 0, chroma]
  else rgb = [chroma, 0, x]

  const channels = rgb.map((channel) =>
    Math.round((channel + m) * 255)
      .toString(16)
      .padStart(2, '0')
  )
  return `#${channels.join('').toUpperCase()}`
}

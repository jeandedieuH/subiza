import { describe, expect, test } from 'bun:test'
import {
  DEFAULT_BRAND_COLOR,
  DEFAULT_BRAND_FOREGROUND,
  EMAIL_TOKENS,
  getBrandForeground,
  getContrastRatio,
  hasAccessibleContrast,
  normalizeHexColor,
  resolveBrandColor,
  SEMANTIC_COLOR_TOKENS
} from '../design-tokens'

describe('design tokens', () => {
  test('anchors the canonical brand color to the approved gold', () => {
    expect(DEFAULT_BRAND_COLOR).toBe('#D6A829')
    expect(EMAIL_TOKENS.brand).toBe('#D6A829')
  })

  test('uses an accessible foreground on primary gold surfaces', () => {
    expect(hasAccessibleContrast(DEFAULT_BRAND_FOREGROUND, DEFAULT_BRAND_COLOR)).toBe(true)
    expect(getContrastRatio(DEFAULT_BRAND_FOREGROUND, DEFAULT_BRAND_COLOR)).toBeGreaterThan(4.5)
  })

  test('keeps light-mode primary text accessible on light surfaces', () => {
    const light = SEMANTIC_COLOR_TOKENS.light
    expect(hasAccessibleContrast(light.primaryText, light.background)).toBe(true)
    expect(hasAccessibleContrast(light.primaryText, light.card)).toBe(true)
  })

  test('normalizes supported hex color formats', () => {
    expect(normalizeHexColor('#d6a829')).toBe('#D6A829')
    expect(normalizeHexColor('d6a829')).toBe('#D6A829')
    expect(normalizeHexColor('#da9')).toBe('#DDAA99')
    expect(normalizeHexColor('not-a-color')).toBeNull()
  })

  test('selects dark foreground for gold and white foreground for dark brands', () => {
    expect(getBrandForeground('#D6A829')).toBe(DEFAULT_BRAND_FOREGROUND)
    expect(getBrandForeground('#1D4ED8')).toBe('#FFFFFF')
    expect(getBrandForeground('#3730A3')).toBe('#FFFFFF')
    expect(getBrandForeground('invalid-color')).toBe(DEFAULT_BRAND_FOREGROUND)
  })

  test('resolves malformed brand overrides to the default gold', () => {
    expect(resolveBrandColor('#da9')).toBe('#DDAA99')
    expect(resolveBrandColor('invalid-color')).toBe(DEFAULT_BRAND_COLOR)
    expect(resolveBrandColor(null)).toBe(DEFAULT_BRAND_COLOR)
  })
})

import { describe, expect, it } from 'bun:test'
import { getBrandForeground, resolveBrandColor } from '../brand-contrast'

describe('brand-contrast', () => {
  it('resolves valid 3/6/8-digit hex inputs and falls back on malformed values', () => {
    expect(resolveBrandColor('#abc')).toBe('#AABBCC')
    expect(resolveBrandColor('1d4ed8')).toBe('#1D4ED8')
    expect(resolveBrandColor('#1D4ED8AA')).toBe('#1D4ED8')
    expect(resolveBrandColor('')).toBe('#D6A829')
    expect(resolveBrandColor('not-a-color')).toBe('#D6A829')
  })

  it('picks accessible foreground colors matching WCAG contrast', () => {
    expect(getBrandForeground('#FFFFFF')).toBe('#181207')
    expect(getBrandForeground('#D6A829')).toBe('#181207')
    expect(getBrandForeground('#1D4ED8')).toBe('#FFFFFF')
    expect(getBrandForeground('#000000')).toBe('#FFFFFF')
  })
})

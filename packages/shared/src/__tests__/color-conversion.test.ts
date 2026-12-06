import { describe, expect, test } from 'bun:test'
import { hexToHsv, hsvToHex, normalizeHue } from '../color-conversion'

describe('color conversion', () => {
  test('converts pure colors to HSV', () => {
    expect(hexToHsv('#FF0000')).toEqual({ h: 0, s: 100, v: 100 })
    expect(hexToHsv('#00FF00')).toEqual({ h: 120, s: 100, v: 100 })
    expect(hexToHsv('#0000FF')).toEqual({ h: 240, s: 100, v: 100 })
  })

  test('round-trips brand and grayscale colors', () => {
    const gold = hexToHsv('#D6A829')
    if (!gold) throw new Error('Expected gold to convert to HSV')
    expect(hsvToHex(gold)).toBe('#D6A829')

    const gray = hexToHsv('#808080')
    if (!gray) throw new Error('Expected gray to convert to HSV')
    expect(gray.s).toBe(0)
    expect(hsvToHex(gray)).toBe('#808080')
  })

  test('normalizes wrapped and negative hues', () => {
    expect(normalizeHue(360)).toBe(0)
    expect(normalizeHue(-60)).toBe(300)
    expect(hsvToHex({ h: 360, s: 100, v: 100 })).toBe('#FF0000')
    expect(hsvToHex({ h: -120, s: 100, v: 100 })).toBe('#0000FF')
  })

  test('clamps saturation and brightness percentages', () => {
    expect(hsvToHex({ h: 0, s: 140, v: 120 })).toBe('#FF0000')
    expect(hsvToHex({ h: 0, s: 0, v: 0 })).toBe('#000000')
  })

  test('rejects malformed input', () => {
    expect(hexToHsv('not-a-color')).toBeNull()
  })
})

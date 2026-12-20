import { describe, expect, it } from 'bun:test'
import { calculateSavings } from '../pricing'

describe('calculateSavings', () => {
  it('recommends Growth instead of Starter when seats exceed Starter limit (5)', () => {
    const result = calculateSavings({
      seats: 12,
      resolutions: 1000,
      modelTier: 'fast'
    })
    expect(result.recommendedPlanName).toBe('Growth')
  })

  it('recommends Starter when both seats and resolutions fit within Starter limits', () => {
    const result = calculateSavings({
      seats: 5,
      resolutions: 1000,
      modelTier: 'fast'
    })
    expect(result.recommendedPlanName).toBe('Starter')
  })

  it('recommends Scale when resolutions exceed Growth limit', () => {
    const result = calculateSavings({
      seats: 12,
      resolutions: 10000,
      modelTier: 'fast'
    })
    expect(result.recommendedPlanName).toBe('Scale')
  })
})

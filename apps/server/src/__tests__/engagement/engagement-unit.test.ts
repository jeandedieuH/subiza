import { describe, expect, it } from 'bun:test'
import { formatMetricTotals } from '../../modules/analytics'
import { evaluateProactiveRules } from '../../modules/engagement'

describe('proactive trigger evaluation', () => {
  const base = {
    pageUrl: 'https://shop.example/pricing',
    timeOnPageSeconds: 45,
    events: [],
    attributes: {}
  }
  it('matches URL, dwell-time, event and attribute predicates together', () => {
    expect(
      evaluateProactiveRules({
        rules: {
          urlIncludes: ['/pricing'],
          minTimeOnPageSeconds: 30,
          events: ['pricing_viewed'],
          attributeEquals: { plan: 'growth' }
        },
        context: { ...base, events: ['pricing_viewed'], attributes: { plan: 'growth' } }
      })
    ).toBe(true)
  })
  it('rejects exclusions, insufficient time and missing events', () => {
    expect(evaluateProactiveRules({ rules: { urlExcludes: ['/pricing'] }, context: base })).toBe(
      false
    )
    expect(evaluateProactiveRules({ rules: { minTimeOnPageSeconds: 60 }, context: base })).toBe(
      false
    )
    expect(evaluateProactiveRules({ rules: { events: ['checkout_started'] }, context: base })).toBe(
      false
    )
  })
})

describe('analytics metric formatting', () => {
  it('derives averages and percentages from additive rollup counters', () => {
    expect(
      formatMetricTotals({
        conversationsOpened: 10,
        conversationsResolved: 8,
        aiDeflected: 6,
        humanEscalated: 2,
        frtSumMs: 40_000,
        frtCount: 8,
        resSumMs: 400_000,
        resCount: 8,
        slaMetCount: 7,
        slaBreachCount: 1,
        aiTokensTotal: 1000,
        aiCostUsdSum: 1.23456,
        csatSum: 19,
        csatCount: 5
      })
    ).toEqual({
      conversationsOpened: 10,
      conversationsResolved: 8,
      aiDeflected: 6,
      humanEscalated: 2,
      avgFirstResponseMs: 5000,
      avgResolutionMs: 50_000,
      slaPercent: 87.5,
      aiDeflectionPercent: 75,
      aiTokensTotal: 1000,
      aiCostUsd: 1.2346,
      csatAverage: 3.8,
      csatCount: 5
    })
  })
})

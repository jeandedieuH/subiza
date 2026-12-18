import { describe, expect, test } from 'bun:test'
import {
  AI_CREDIT_TOPUP_PACKS,
  CLOUD_PLAN_CATALOG,
  creditsForEstimatedCostUsd,
  getMobileMoneyPlanPrice,
  planHasFeature,
  resolveCloudPlanTier
} from '../billing'

describe('cloud billing catalog', () => {
  test('locks in plan prices, seat limits, quotas, and included AI credits', () => {
    expect(CLOUD_PLAN_CATALOG.free.monthlyUsd).toBe(0)
    expect(CLOUD_PLAN_CATALOG.free.seatLimit).toBe(2)
    expect(CLOUD_PLAN_CATALOG.free.monthlyConversationLimit).toBe(300)
    expect(CLOUD_PLAN_CATALOG.free.monthlyAiCredits).toBe(0)

    expect(CLOUD_PLAN_CATALOG.starter.monthlyUsd).toBe(20)
    expect(CLOUD_PLAN_CATALOG.starter.annualUsd).toBeCloseTo(192)
    expect(CLOUD_PLAN_CATALOG.starter.seatLimit).toBe(5)
    expect(CLOUD_PLAN_CATALOG.starter.monthlyConversationLimit).toBe(1500)
    expect(CLOUD_PLAN_CATALOG.starter.monthlyAiCredits).toBe(500)

    expect(CLOUD_PLAN_CATALOG.growth.monthlyUsd).toBe(40)
    expect(CLOUD_PLAN_CATALOG.growth.annualUsd).toBeCloseTo(384)
    expect(CLOUD_PLAN_CATALOG.growth.monthlyConversationLimit).toBe(5000)
    expect(CLOUD_PLAN_CATALOG.growth.monthlyAiCredits).toBe(1000)

    expect(CLOUD_PLAN_CATALOG.scale.monthlyUsd).toBe(125)
    expect(CLOUD_PLAN_CATALOG.scale.annualUsd).toBeCloseTo(1200)
    expect(CLOUD_PLAN_CATALOG.scale.monthlyConversationLimit).toBe(25000)
    expect(CLOUD_PLAN_CATALOG.scale.monthlyAiCredits).toBe(4000)
  })

  test('feature matrix prevents Free access to AI and non-live-chat capabilities', () => {
    expect(planHasFeature('free', 'liveChat')).toBe(true)
    for (const feature of [
      'emailChannel',
      'helpCenter',
      'workflows',
      'teamRouting',
      'integrations',
      'aiByok',
      'aiManaged',
      'whatsapp',
      'whiteLabel',
      'privatePortals',
      'customHelpCenterDomain'
    ] as const) {
      expect(planHasFeature('free', feature)).toBe(false)
    }
  })

  test('Starter adds email, AI, and help center but keeps channels to live chat and email', () => {
    for (const feature of [
      'liveChat',
      'emailChannel',
      'helpCenter',
      'aiByok',
      'aiManaged'
    ] as const) {
      expect(planHasFeature('starter', feature)).toBe(true)
    }
    for (const feature of [
      'workflows',
      'teamRouting',
      'integrations',
      'whatsapp',
      'whiteLabel',
      'privatePortals',
      'customHelpCenterDomain'
    ] as const) {
      expect(planHasFeature('starter', feature)).toBe(false)
    }
  })

  test('Growth includes workflows and every channel while Scale adds team routing, portals, and white-labeling', () => {
    for (const feature of [
      'liveChat',
      'emailChannel',
      'helpCenter',
      'workflows',
      'integrations',
      'aiByok',
      'aiManaged',
      'whatsapp',
      'customHelpCenterDomain'
    ] as const) {
      expect(planHasFeature('growth', feature)).toBe(true)
    }
    expect(planHasFeature('growth', 'teamRouting')).toBe(false)
    expect(planHasFeature('growth', 'whiteLabel')).toBe(false)
    expect(planHasFeature('growth', 'privatePortals')).toBe(false)

    expect(planHasFeature('scale', 'whatsapp')).toBe(true)
    expect(planHasFeature('scale', 'teamRouting')).toBe(true)
    expect(planHasFeature('scale', 'whiteLabel')).toBe(true)
    expect(planHasFeature('scale', 'privatePortals')).toBe(true)
    expect(planHasFeature('enterprise', 'teamRouting')).toBe(true)
    expect(planHasFeature('enterprise', 'privatePortals')).toBe(true)
  })

  test('AI credit conversion uses $0.005 per credit with upward rounding', () => {
    expect(creditsForEstimatedCostUsd(0)).toBe(0)
    expect(creditsForEstimatedCostUsd(0.0001)).toBe(1)
    expect(creditsForEstimatedCostUsd(0.005)).toBe(1)
    expect(creditsForEstimatedCostUsd(0.0051)).toBe(2)
    expect(creditsForEstimatedCostUsd(1)).toBe(200)
  })

  test('top-up packs match the approved pricing and unknown tiers resolve safely', () => {
    expect(AI_CREDIT_TOPUP_PACKS).toEqual([
      { credits: 500, priceUsd: 4 },
      { credits: 1000, priceUsd: 10 },
      { credits: 2500, priceUsd: 20 }
    ])
    expect(resolveCloudPlanTier('starter')).toBe('starter')
    expect(resolveCloudPlanTier('growth')).toBe('growth')
    expect(resolveCloudPlanTier('unexpected')).toBe('free')
  })

  test('mobile money pricing covers every paid self-serve tier', () => {
    expect(getMobileMoneyPlanPrice({ currency: 'XOF', tier: 'starter', interval: 'monthly' })).toBe(
      12_000
    )
    expect(getMobileMoneyPlanPrice({ currency: 'XOF', tier: 'growth', interval: 'annual' })).toBe(
      230_400
    )
    expect(getMobileMoneyPlanPrice({ currency: 'ZMW', tier: 'scale', interval: 'monthly' })).toBe(
      2_660
    )
  })
})

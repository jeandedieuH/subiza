import { describe, expect, test } from 'bun:test'
import {
  AI_CREDIT_TOPUP_PACKS,
  CLOUD_PLAN_CATALOG,
  creditsForEstimatedCostUsd,
  planHasFeature,
  resolveCloudPlanTier
} from '../billing'

describe('cloud billing catalog', () => {
  test('locks in plan prices, seat limits, quotas, and included AI credits', () => {
    expect(CLOUD_PLAN_CATALOG.free.monthlyUsd).toBe(0)
    expect(CLOUD_PLAN_CATALOG.free.seatLimit).toBe(2)
    expect(CLOUD_PLAN_CATALOG.free.monthlyConversationLimit).toBe(300)
    expect(CLOUD_PLAN_CATALOG.free.monthlyAiCredits).toBe(0)

    expect(CLOUD_PLAN_CATALOG.growth.monthlyUsd).toBe(39)
    expect(CLOUD_PLAN_CATALOG.growth.annualUsd).toBeCloseTo(374.4)
    expect(CLOUD_PLAN_CATALOG.growth.monthlyConversationLimit).toBe(5000)
    expect(CLOUD_PLAN_CATALOG.growth.monthlyAiCredits).toBe(1000)

    expect(CLOUD_PLAN_CATALOG.scale.monthlyUsd).toBe(129)
    expect(CLOUD_PLAN_CATALOG.scale.annualUsd).toBeCloseTo(1238.4)
    expect(CLOUD_PLAN_CATALOG.scale.monthlyConversationLimit).toBe(25000)
    expect(CLOUD_PLAN_CATALOG.scale.monthlyAiCredits).toBe(4000)
  })

  test('feature matrix prevents Free access to AI and non-live-chat capabilities', () => {
    expect(planHasFeature('free', 'liveChat')).toBe(true)
    for (const feature of [
      'emailChannel',
      'helpCenter',
      'workflows',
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

    expect(planHasFeature('growth', 'aiManaged')).toBe(true)
    expect(planHasFeature('growth', 'whatsapp')).toBe(false)
    expect(planHasFeature('scale', 'whatsapp')).toBe(true)
    expect(planHasFeature('scale', 'whiteLabel')).toBe(true)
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
    expect(resolveCloudPlanTier('growth')).toBe('growth')
    expect(resolveCloudPlanTier('unexpected')).toBe('free')
  })
})

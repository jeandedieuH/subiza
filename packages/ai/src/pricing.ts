export interface ModelPricePerMillion {
  input: number
  output: number
  cachedInput?: number | null | undefined
}

// Conservative public-list prices in USD per million tokens. Unknown models
// deliberately return null unless supplied via platform DB catalog overrides.
const MODEL_PRICING: Record<string, ModelPricePerMillion> = {
  'gpt-4o': { input: 2.5, output: 10, cachedInput: 1.25 },
  'gpt-4o-mini': { input: 0.15, output: 0.6, cachedInput: 0.075 },
  'gpt-4.1': { input: 2, output: 8, cachedInput: 0.5 },
  'gpt-4.1-mini': { input: 0.4, output: 1.6, cachedInput: 0.1 },
  'gpt-4.1-nano': { input: 0.1, output: 0.4, cachedInput: 0.025 },
  'claude-3-5-haiku-latest': { input: 0.8, output: 4 },
  'claude-haiku-4.5': { input: 1, output: 5, cachedInput: 0.1 },
  'claude-3-7-sonnet-latest': { input: 3, output: 15 },
  'claude-sonnet-4-5': { input: 3, output: 15 },
  'claude-sonnet-4.5': { input: 3, output: 15, cachedInput: 0.3 },
  'gemini-2.0-flash': { input: 0.1, output: 0.4 },
  'gemini-2.5-flash': { input: 0.3, output: 2.5, cachedInput: 0.075 },
  'gemini-2.5-pro': { input: 1.25, output: 10, cachedInput: 0.3125 },
  'text-embedding-3-small': { input: 0.02, output: 0 },
  'text-embedding-3-large': { input: 0.13, output: 0 }
}

const SORTED_PRICING_KEYS = Object.keys(MODEL_PRICING).sort((a, b) => b.length - a.length)

function lookupPricing(
  model: string,
  pricingOverrides?: Record<string, ModelPricePerMillion>
): ModelPricePerMillion | null {
  const normalized = model.toLowerCase()
  if (pricingOverrides) {
    if (pricingOverrides[normalized]) return pricingOverrides[normalized]
    const overrideKey = Object.keys(pricingOverrides)
      .sort((a, b) => b.length - a.length)
      .find((candidate) => normalized.endsWith(candidate.toLowerCase()))
    if (overrideKey) return pricingOverrides[overrideKey] ?? null
  }

  const key = SORTED_PRICING_KEYS.find((candidate) => normalized.includes(candidate))
  return key ? (MODEL_PRICING[key] ?? null) : null
}

export function estimateModelCostUsd({
  model,
  inputTokens,
  outputTokens,
  cachedTokens = 0,
  pricingOverrides
}: {
  model: string
  inputTokens: number
  outputTokens: number
  cachedTokens?: number
  pricingOverrides?: Record<string, ModelPricePerMillion> | undefined
}): number | null {
  const pricing = lookupPricing(model, pricingOverrides)
  if (!pricing) return null

  const uncachedInput = Math.max(0, inputTokens - cachedTokens)
  const cachedInputCost = pricing.cachedInput ?? pricing.input
  const cost =
    (uncachedInput / 1_000_000) * pricing.input +
    (cachedTokens / 1_000_000) * cachedInputCost +
    (outputTokens / 1_000_000) * pricing.output

  return Number(cost.toFixed(8))
}

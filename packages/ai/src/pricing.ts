// Conservative public-list prices in USD per million tokens. Unknown models
// deliberately return null instead of pretending telemetry is exact.
const MODEL_PRICING: Record<string, { input: number; output: number; cachedInput?: number }> = {
  'gpt-4o': { input: 2.5, output: 10, cachedInput: 1.25 },
  'gpt-4o-mini': { input: 0.15, output: 0.6, cachedInput: 0.075 },
  'gpt-4.1': { input: 2, output: 8, cachedInput: 0.5 },
  'gpt-4.1-mini': { input: 0.4, output: 1.6, cachedInput: 0.1 },
  'gpt-4.1-nano': { input: 0.1, output: 0.4, cachedInput: 0.025 },
  'claude-3-5-haiku-latest': { input: 0.8, output: 4 },
  'claude-3-7-sonnet-latest': { input: 3, output: 15 },
  'claude-sonnet-4-5': { input: 3, output: 15 },
  'gemini-2.0-flash': { input: 0.1, output: 0.4 },
  'gemini-2.5-flash': { input: 0.3, output: 2.5 },
  'gemini-2.5-pro': { input: 1.25, output: 10 }
}

export function estimateModelCostUsd({
  model,
  inputTokens,
  outputTokens,
  cachedTokens = 0
}: {
  model: string
  inputTokens: number
  outputTokens: number
  cachedTokens?: number
}): number | null {
  const normalized = model.toLowerCase()
  const key = Object.keys(MODEL_PRICING).find((candidate) => normalized.includes(candidate))
  if (!key) return null

  const pricing = MODEL_PRICING[key]
  if (!pricing) return null

  const uncachedInput = Math.max(0, inputTokens - cachedTokens)
  const cachedInputCost = pricing.cachedInput ?? pricing.input
  const cost =
    (uncachedInput / 1_000_000) * pricing.input +
    (cachedTokens / 1_000_000) * cachedInputCost +
    (outputTokens / 1_000_000) * pricing.output

  return Number(cost.toFixed(8))
}

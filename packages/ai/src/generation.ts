import type { AiTier, AiUsageDto } from '@subiza/shared'
import { generateObject, type LanguageModel, type LanguageModelUsage } from 'ai'
import type { z } from 'zod'
import { estimateModelCostUsd } from './pricing'

export interface StructuredGenerationInput<T> {
  model: LanguageModel
  schema: z.ZodType<T>
  schemaName: string
  system: string
  prompt: string
  temperature?: number
  maxOutputTokens?: number
}

export interface StructuredGenerationResult<T> {
  object: T
  usage: Omit<AiUsageDto, 'tier'>
  latencyMs: number
}

export type StructuredGenerator = <T>(
  input: StructuredGenerationInput<T>
) => Promise<StructuredGenerationResult<T>>

export function normalizeLanguageModelUsage({
  usage,
  provider,
  model,
  latencyMs
}: {
  usage: LanguageModelUsage | undefined
  provider: string
  model: string
  latencyMs: number
}): Omit<AiUsageDto, 'tier'> {
  const inputTokens = usage?.inputTokens ?? 0
  const outputTokens = usage?.outputTokens ?? 0
  const cachedTokens = usage?.inputTokenDetails.cacheReadTokens ?? 0

  return {
    provider,
    model,
    inputTokens,
    outputTokens,
    cachedTokens,
    estimatedCostUsd: estimateModelCostUsd({
      model,
      inputTokens,
      outputTokens,
      cachedTokens
    }),
    latencyMs
  }
}

// The engine receives this function as an injectable boundary. Production uses
// the real AI SDK here; tests can substitute deterministic structured output.
export const aiSdkStructuredGenerator: StructuredGenerator = async <T>({
  model,
  schema,
  schemaName,
  system,
  prompt,
  temperature = 0.2,
  maxOutputTokens = 1800
}: StructuredGenerationInput<T>): Promise<StructuredGenerationResult<T>> => {
  const startedAt = Date.now()
  const result = await generateObject({
    model,
    schema,
    schemaName,
    system,
    prompt,
    temperature,
    maxOutputTokens
  } as Parameters<typeof generateObject>[0])
  const latencyMs = Date.now() - startedAt
  const provider = typeof model === 'string' ? 'unknown' : model.provider.split('.')[0] || 'unknown'
  const modelId = typeof model === 'string' ? model : model.modelId

  return {
    object: result.object as T,
    usage: normalizeLanguageModelUsage({
      usage: result.usage,
      provider,
      model: modelId,
      latencyMs
    }),
    latencyMs
  }
}

export function withTier(usage: Omit<AiUsageDto, 'tier'>, tier: AiTier): AiUsageDto {
  return { ...usage, tier }
}

import type { AiBillingSource, AiTier, AiUsageDto, WorkspaceAiConfig } from '@subiza/shared'
import { generateObject, type LanguageModel, type LanguageModelUsage } from 'ai'
import type { z } from 'zod'
import { estimateModelCostUsd, type ModelPricePerMillion } from './pricing'
import { resolveAiLanguageModel } from './providers'

export interface StructuredGenerationInput<T> {
  model: LanguageModel
  schema: z.ZodType<T>
  schemaName: string
  system: string
  prompt: string
  temperature?: number | undefined
  maxOutputTokens?: number | undefined
  abortSignal?: AbortSignal | undefined
  providerOptions?: Record<string, unknown> | undefined
  pricingOverrides?: Record<string, ModelPricePerMillion> | undefined
  billingSource?: AiBillingSource | undefined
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
  latencyMs,
  pricingOverrides,
  billingSource,
  fallbackUsed,
  errorCode
}: {
  usage: LanguageModelUsage | undefined
  provider: string
  model: string
  latencyMs: number
  pricingOverrides?: Record<string, ModelPricePerMillion> | undefined
  billingSource?: AiBillingSource | undefined
  fallbackUsed?: boolean | undefined
  errorCode?: string | null | undefined
}): Omit<AiUsageDto, 'tier'> {
  const inputTokens = usage?.inputTokens ?? 0
  const outputTokens = usage?.outputTokens ?? 0
  const cachedTokens = usage?.inputTokenDetails?.cacheReadTokens ?? 0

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
      cachedTokens,
      pricingOverrides
    }),
    latencyMs,
    ...(billingSource ? { billingSource } : {}),
    ...(fallbackUsed !== undefined ? { fallbackUsed } : {}),
    ...(errorCode !== undefined ? { errorCode } : {})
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
  maxOutputTokens = 1800,
  abortSignal,
  providerOptions,
  pricingOverrides,
  billingSource
}: StructuredGenerationInput<T>): Promise<StructuredGenerationResult<T>> => {
  const startedAt = Date.now()
  const result = await generateObject({
    model,
    schema,
    schemaName,
    system,
    prompt,
    temperature,
    maxOutputTokens,
    ...(abortSignal ? { abortSignal } : {}),
    ...(providerOptions ? { providerOptions } : {})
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
      latencyMs,
      pricingOverrides,
      billingSource
    }),
    latencyMs
  }
}

export interface GenerateWithFallbackInput<T> {
  workspaceAiConfig: WorkspaceAiConfig
  candidateModelRefs: string[]
  schema: z.ZodType<T>
  schemaName: string
  system: string
  prompt: string
  temperature?: number | undefined
  maxOutputTokens?: number | undefined
  timeoutMs?: number | undefined
  providerOptions?: Record<string, unknown> | undefined
  pricingOverrides?: Record<string, ModelPricePerMillion> | undefined
  billingSource?: AiBillingSource | undefined
  ssrfAllowlist?: string | undefined
  generate?: StructuredGenerator | undefined
}

/**
 * Executes structured generation across an ordered list of candidate models
 * (`[primary, ...fallbacks]`). If the primary fails, retries subsequent models
 * and marks `fallbackUsed: true` in telemetry.
 */
export async function generateWithFallback<T>({
  workspaceAiConfig,
  candidateModelRefs,
  schema,
  schemaName,
  system,
  prompt,
  temperature,
  maxOutputTokens,
  timeoutMs,
  providerOptions,
  pricingOverrides,
  billingSource,
  ssrfAllowlist,
  generate = aiSdkStructuredGenerator
}: GenerateWithFallbackInput<T>): Promise<StructuredGenerationResult<T> & { modelRef: string }> {
  let lastError: unknown = null
  let firstErrorCode: string | null = null

  for (let index = 0; index < candidateModelRefs.length; index += 1) {
    const modelRef = candidateModelRefs[index]
    if (!modelRef) continue
    try {
      const resolved = resolveAiLanguageModel({
        config: workspaceAiConfig,
        modelRef,
        options: {
          allowEnvGatewayFallback: billingSource === 'managed',
          ssrfAllowlist
        }
      })
      const abortSignal = timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined
      const result = await generate({
        model: resolved.model,
        schema,
        schemaName,
        system,
        prompt,
        temperature,
        maxOutputTokens,
        abortSignal,
        providerOptions,
        pricingOverrides,
        billingSource
      })
      const fallbackUsed = index > 0
      return {
        ...result,
        modelRef,
        usage: {
          ...result.usage,
          ...(billingSource ? { billingSource } : {}),
          fallbackUsed,
          ...(firstErrorCode ? { errorCode: firstErrorCode } : {})
        }
      }
    } catch (error) {
      lastError = error
      if (!firstErrorCode) {
        firstErrorCode = error instanceof Error ? error.name || 'PROVIDER_ERROR' : 'PROVIDER_ERROR'
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('All configured AI models failed to generate a valid response')
}

export function withTier(usage: Omit<AiUsageDto, 'tier'>, tier: AiTier): AiUsageDto {
  return { ...usage, tier }
}

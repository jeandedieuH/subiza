import { createAnthropic } from '@ai-sdk/anthropic'
import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { createOpenAI } from '@ai-sdk/openai'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import type { AiProvider, WorkspaceAiConfig } from '@subiza/shared'
import { createGateway, createProviderRegistry, generateText, type LanguageModel } from 'ai'

export interface AiModelRef {
  provider: AiProvider
  model: string
}

const VALID_PROVIDERS: ReadonlySet<string> = new Set([
  'gateway',
  'openai',
  'anthropic',
  'gemini',
  'openrouter',
  'ollama',
  'vllm'
])

export function parseAiModelRef(modelRef: string): AiModelRef {
  const [provider, ...rest] = modelRef.split(':')
  const model = rest.join(':')
  if (!provider || !model || !VALID_PROVIDERS.has(provider)) {
    throw new Error(`Invalid AI model reference "${modelRef}"; expected <provider>:<model>`)
  }
  return { provider: provider as AiProvider, model }
}

function providerConfig(config: WorkspaceAiConfig, provider: AiProvider) {
  return config.providers[provider]
}

/**
 * Builds the Vercel AI SDK registry from encrypted workspace BYOK or managed
 * Cloud platform credentials. Vercel AI Gateway routes across providers via
 * `gateway:<creator>/<model>` while OpenRouter, Ollama, and vLLM use the
 * OpenAI-compatible adapter.
 */
export function createAiProviderRegistry(config: WorkspaceAiConfig) {
  const providers: Record<string, unknown> = {}

  const gateway = providerConfig(config, 'gateway')
  const gatewayApiKey = gateway?.apiKey || process.env.AI_GATEWAY_API_KEY
  if (gateway?.enabled && gatewayApiKey) {
    providers.gateway = createGateway({
      apiKey: gatewayApiKey,
      ...(gateway.baseUrl ? { baseURL: gateway.baseUrl } : {}),
      ...(gateway.teamIdOrSlug ? { teamIdOrSlug: gateway.teamIdOrSlug } : {})
    })
  }

  const openai = providerConfig(config, 'openai')
  if (openai?.enabled && openai.apiKey) {
    providers.openai = createOpenAI({
      apiKey: openai.apiKey,
      ...(openai.baseUrl ? { baseURL: openai.baseUrl } : {})
    })
  }

  const anthropic = providerConfig(config, 'anthropic')
  if (anthropic?.enabled && anthropic.apiKey) {
    providers.anthropic = createAnthropic({
      apiKey: anthropic.apiKey,
      ...(anthropic.baseUrl ? { baseURL: anthropic.baseUrl } : {})
    })
  }

  const gemini = providerConfig(config, 'gemini')
  if (gemini?.enabled && gemini.apiKey) {
    providers.gemini = createGoogleGenerativeAI({
      apiKey: gemini.apiKey,
      ...(gemini.baseUrl ? { baseURL: gemini.baseUrl } : {})
    })
  }

  const openrouter = providerConfig(config, 'openrouter')
  if (openrouter?.enabled && openrouter.apiKey) {
    providers.openrouter = createOpenAICompatible({
      name: 'openrouter',
      apiKey: openrouter.apiKey,
      baseURL: openrouter.baseUrl ?? 'https://openrouter.ai/api/v1'
    })
  }

  const ollama = providerConfig(config, 'ollama')
  if (ollama?.enabled) {
    providers.ollama = createOpenAICompatible({
      name: 'ollama',
      ...(ollama.apiKey ? { apiKey: ollama.apiKey } : {}),
      baseURL: ollama.baseUrl ?? 'http://localhost:11434/v1'
    })
  }

  const vllm = providerConfig(config, 'vllm')
  if (vllm?.enabled) {
    providers.vllm = createOpenAICompatible({
      name: 'vllm',
      ...(vllm.apiKey ? { apiKey: vllm.apiKey } : {}),
      baseURL: vllm.baseUrl ?? 'http://localhost:8000/v1'
    })
  }

  return createProviderRegistry(providers as Parameters<typeof createProviderRegistry>[0])
}

export function resolveAiLanguageModel({
  config,
  modelRef
}: {
  config: WorkspaceAiConfig
  modelRef: string
}): { model: LanguageModel; parsed: AiModelRef } {
  const parsed = parseAiModelRef(modelRef)
  const registry = createAiProviderRegistry(config)
  try {
    const model = registry.languageModel(`${parsed.provider}:${parsed.model}` as never)
    return { model: model as LanguageModel, parsed }
  } catch (error) {
    throw new Error(`AI provider "${parsed.provider}" is not configured or enabled`, {
      cause: error
    })
  }
}

export interface GatewayModelCatalogEntry {
  modelRef: string
  modelId: string
  displayName: string
  kind: 'chat' | 'embedding'
  inputCostPer1m: number | null
  outputCostPer1m: number | null
  cachedInputCostPer1m: number | null
}

function parsePerMillionPrice(raw: string | undefined): number | null {
  if (!raw) return null
  const perToken = Number(raw)
  if (!Number.isFinite(perToken) || perToken < 0) return null
  return Number((perToken * 1_000_000).toFixed(6))
}

/**
 * Helper client wrapping Vercel AI Gateway's management endpoints (`getCredits`,
 * `getAvailableModels`) for the admin dashboard.
 */
export function createVercelGatewayClient({
  apiKey,
  baseUrl,
  teamIdOrSlug
}: {
  apiKey?: string | undefined
  baseUrl?: string | undefined
  teamIdOrSlug?: string | undefined
}) {
  const resolvedKey = apiKey || process.env.AI_GATEWAY_API_KEY
  if (!resolvedKey) {
    throw new Error('Vercel AI Gateway API key is not configured')
  }

  const gateway = createGateway({
    apiKey: resolvedKey,
    ...(baseUrl ? { baseURL: baseUrl } : {}),
    ...(teamIdOrSlug ? { teamIdOrSlug } : {})
  })

  return {
    gateway,
    async fetchCredits(): Promise<{ balance: string; totalUsed: string }> {
      return gateway.getCredits()
    },
    async fetchAvailableModels(): Promise<GatewayModelCatalogEntry[]> {
      const response = await gateway.getAvailableModels()
      return response.models.flatMap((entry) => {
        if (entry.modelType && entry.modelType !== 'language' && entry.modelType !== 'embedding') {
          return []
        }
        const kind = entry.modelType === 'embedding' ? 'embedding' : 'chat'
        return [
          {
            modelRef: `gateway:${entry.id}`,
            modelId: entry.id,
            displayName: entry.name || entry.id,
            kind,
            inputCostPer1m: parsePerMillionPrice(entry.pricing?.input),
            outputCostPer1m: parsePerMillionPrice(entry.pricing?.output),
            cachedInputCostPer1m: parsePerMillionPrice(entry.pricing?.cachedInputTokens)
          }
        ]
      })
    }
  }
}

export interface ResolveCandidateListInput {
  primaryModelRef: string
  fallbackModelRefs?: string[] | undefined
  canaryModelRef?: string | null | undefined
  canaryPercent?: number | undefined
  /** Optional [0, 100) value for deterministic unit tests. */
  roll?: number | undefined
}

/**
 * Resolves the ordered list of candidate model references for a slot,
 * optionally promoting the canary model when traffic sampling hits.
 */
export function resolveModelCandidateList({
  primaryModelRef,
  fallbackModelRefs = [],
  canaryModelRef,
  canaryPercent = 0,
  roll
}: ResolveCandidateListInput): string[] {
  const sample = roll ?? Math.random() * 100
  const useCanary = Boolean(canaryModelRef && canaryPercent > 0 && sample < canaryPercent)
  const ordered =
    useCanary && canaryModelRef
      ? [canaryModelRef, primaryModelRef, ...fallbackModelRefs]
      : [primaryModelRef, ...fallbackModelRefs]

  const seen = new Set<string>()
  return ordered.filter((candidate) => {
    if (!candidate || seen.has(candidate)) return false
    seen.add(candidate)
    return true
  })
}

export async function pingAiLanguageModel({
  config,
  modelRef
}: {
  config: WorkspaceAiConfig
  modelRef: string
}): Promise<void> {
  const resolved = resolveAiLanguageModel({ config, modelRef })
  await generateText({
    model: resolved.model,
    prompt: 'Reply with OK.',
    maxOutputTokens: 16
  } as Parameters<typeof generateText>[0])
}

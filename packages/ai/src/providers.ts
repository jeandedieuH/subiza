import { createAnthropic } from '@ai-sdk/anthropic'
import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { createOpenAI } from '@ai-sdk/openai'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import type { AiProvider, WorkspaceAiConfig } from '@subiza/shared'
import { createProviderRegistry, type LanguageModel } from 'ai'

export interface AiModelRef {
  provider: AiProvider
  model: string
}

export function parseAiModelRef(modelRef: string): AiModelRef {
  const [provider, ...rest] = modelRef.split(':')
  const model = rest.join(':')
  if (
    !provider ||
    !model ||
    !['openai', 'anthropic', 'gemini', 'openrouter', 'ollama', 'vllm'].includes(provider)
  ) {
    throw new Error(`Invalid AI model reference "${modelRef}"; expected <provider>:<model>`)
  }
  return { provider: provider as AiProvider, model }
}

function providerConfig(config: WorkspaceAiConfig, provider: AiProvider) {
  return config.providers[provider]
}

/**
 * Builds the Vercel AI SDK registry from encrypted workspace BYOK settings.
 * OpenRouter, Ollama, and vLLM intentionally use the OpenAI-compatible adapter
 * so self-hosted inference does not require a bespoke provider package.
 */
export function createAiProviderRegistry(config: WorkspaceAiConfig) {
  const providers: Record<string, unknown> = {}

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
    throw new Error(
      `AI provider "${parsed.provider}" is not configured or enabled for this workspace`,
      { cause: error }
    )
  }
}

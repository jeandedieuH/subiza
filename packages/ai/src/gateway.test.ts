import { describe, expect, test } from 'bun:test'
import { type RouterOutput, routerOutputSchema } from '@subiza/shared'
import { generateWithFallback, type StructuredGenerator } from './generation'
import { runAiPlaygroundTest } from './playground'
import { estimateModelCostUsd } from './pricing'
import { parseAiModelRef, resolveAiLanguageModel, resolveModelCandidateList } from './providers'

describe('Vercel AI Gateway & routing helpers', () => {
  test('parses gateway model refs with provider/model slashes', () => {
    const parsed = parseAiModelRef('gateway:anthropic/claude-sonnet-4.5')
    expect(parsed).toEqual({
      provider: 'gateway',
      model: 'anthropic/claude-sonnet-4.5'
    })
  })

  test('resolves a gateway language model from config', () => {
    const { parsed } = resolveAiLanguageModel({
      config: {
        providers: {
          gateway: { enabled: true, apiKey: 'test-gw-key' }
        }
      },
      modelRef: 'gateway:openai/gpt-4.1-mini'
    })
    expect(parsed.provider).toBe('gateway')
    expect(parsed.model).toBe('openai/gpt-4.1-mini')
  })

  test('resolves canary and fallback candidate order without duplicates', () => {
    const primaryFirst = resolveModelCandidateList({
      primaryModelRef: 'gateway:openai/gpt-4.1-mini',
      fallbackModelRefs: ['gateway:google/gemini-2.5-flash', 'gateway:openai/gpt-4.1-mini'],
      canaryModelRef: 'gateway:anthropic/claude-haiku-4.5',
      canaryPercent: 20,
      roll: 50
    })
    expect(primaryFirst).toEqual(['gateway:openai/gpt-4.1-mini', 'gateway:google/gemini-2.5-flash'])

    const canaryHit = resolveModelCandidateList({
      primaryModelRef: 'gateway:openai/gpt-4.1-mini',
      fallbackModelRefs: ['gateway:google/gemini-2.5-flash'],
      canaryModelRef: 'gateway:anthropic/claude-haiku-4.5',
      canaryPercent: 20,
      roll: 10
    })
    expect(canaryHit).toEqual([
      'gateway:anthropic/claude-haiku-4.5',
      'gateway:openai/gpt-4.1-mini',
      'gateway:google/gemini-2.5-flash'
    ])
  })

  test('recovers via fallback chain and marks fallbackUsed when primary fails', async () => {
    let attempts = 0
    const generator: StructuredGenerator = async ({ model }) => {
      attempts += 1
      if (attempts === 1) {
        throw new Error('Upstream 429 rate limited')
      }
      return {
        object: {
          intent: 'knowledge_question',
          urgency: 'normal',
          sentiment: 'neutral',
          language: 'en',
          requiresKnowledge: true,
          requiresHuman: false
        } satisfies RouterOutput as never,
        usage: {
          provider: 'gateway',
          model: typeof model === 'string' ? model : model.modelId,
          inputTokens: 100,
          outputTokens: 25,
          cachedTokens: 0,
          estimatedCostUsd: 0.0001,
          latencyMs: 42
        },
        latencyMs: 42
      }
    }

    const result = await generateWithFallback({
      workspaceAiConfig: {
        providers: {
          gateway: { enabled: true, apiKey: 'gw-test' }
        }
      },
      candidateModelRefs: ['gateway:openai/gpt-4.1-mini', 'gateway:google/gemini-2.5-flash'],
      schema: routerOutputSchema,
      schemaName: 'router_output',
      system: 'test',
      prompt: 'test',
      generate: generator
    })

    expect(attempts).toBe(2)
    expect(result.modelRef).toBe('gateway:google/gemini-2.5-flash')
    expect(result.usage.fallbackUsed).toBe(true)
    expect(result.usage.errorCode).toBe('Error')
  })

  test('uses DB pricing overrides before static fallback pricing', () => {
    const cost = estimateModelCostUsd({
      model: 'openai/gpt-4.1-mini',
      inputTokens: 1_000_000,
      outputTokens: 500_000,
      cachedTokens: 200_000,
      pricingOverrides: {
        'openai/gpt-4.1-mini': {
          input: 1.0,
          output: 2.0,
          cachedInput: 0.25
        }
      }
    })
    // (800k * 1.0 + 200k * 0.25 + 500k * 2.0) / 1M = 0.8 + 0.05 + 1.0 = 1.85
    expect(cost).toBe(1.85)
  })

  test('runs playground structured test with mock generator', async () => {
    const res = await runAiPlaygroundTest({
      workspaceAiConfig: {
        providers: { gateway: { enabled: true, apiKey: 'gw-test' } }
      },
      input: {
        modelRef: 'gateway:openai/gpt-4.1-mini',
        fallbackModelRefs: [],
        mode: 'router',
        customerMessage: 'Where is my invoice?',
        knowledgeExcerpt: '',
        systemPrompt: '',
        temperature: 0,
        maxOutputTokens: 400
      },
      generate: async () => ({
        object: {
          intent: 'knowledge_question',
          urgency: 'normal',
          sentiment: 'neutral',
          language: 'en',
          requiresKnowledge: true,
          requiresHuman: false
        } as never,
        usage: {
          provider: 'gateway',
          model: 'openai/gpt-4.1-mini',
          inputTokens: 50,
          outputTokens: 20,
          cachedTokens: 0,
          estimatedCostUsd: 0.00005,
          latencyMs: 12
        },
        latencyMs: 12
      })
    })

    expect(res.ok).toBe(true)
    expect(res.modelUsed).toBe('gateway:openai/gpt-4.1-mini')
    expect(res.fallbackUsed).toBe(false)
    expect(res.output).toMatchObject({ intent: 'knowledge_question' })
  })
})

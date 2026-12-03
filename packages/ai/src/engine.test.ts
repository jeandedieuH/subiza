import { describe, expect, test } from 'bun:test'
import type { RouterOutput, SupportAgentOutput } from '@subiza/shared'
import { type AiAgentRuntimeConfig, runSupportTurn } from './engine'
import type { StructuredGenerator } from './generation'
import type { KbSearchResult } from './types'

const retrieval: KbSearchResult[] = [
  {
    chunkId: 'chunk-1',
    articleId: 'article-1',
    collectionId: 'collection-1',
    articleTitle: 'Refund policy',
    articleSlug: 'refund-policy',
    collectionSlug: 'policies',
    headingPath: 'Refunds',
    excerpt: 'Customers can request a refund within 30 days of purchase.',
    score: 0.9,
    semanticRank: 1,
    lexicalRank: 1
  }
]

const agent: AiAgentRuntimeConfig = {
  autonomyMode: 'autonomous',
  routerModel: 'openai:gpt-4o-mini',
  agentModel: 'openai:gpt-4o-mini',
  copilotModel: 'openai:gpt-4o',
  confidenceThreshold: 0.75,
  systemPrompt: '',
  piiRedactionEnabled: true,
  topicRules: {}
}

const workspaceAiConfig = {
  providers: {
    openai: { apiKey: 'test-key', enabled: true }
  }
}

function fakeGenerator({
  support,
  router
}: {
  support: SupportAgentOutput
  router?: RouterOutput
}): StructuredGenerator {
  return async ({ schemaName }) => {
    const object = schemaName === 'router_output' ? (router ?? defaultRouter) : support
    return {
      object: object as never,
      usage: {
        provider: 'fake',
        model: 'fake-model',
        inputTokens: 10,
        outputTokens: 20,
        cachedTokens: 0,
        estimatedCostUsd: null,
        latencyMs: 1
      },
      latencyMs: 1
    }
  }
}

const defaultRouter: RouterOutput = {
  intent: 'knowledge_question',
  urgency: 'normal',
  sentiment: 'neutral',
  language: 'en',
  requiresKnowledge: true,
  requiresHuman: false
}

const messages = [
  {
    actorType: 'contact' as const,
    visibility: 'public' as const,
    eventType: 'message',
    contentMarkdown: 'Can jane@example.com get a refund?',
    createdAt: new Date().toISOString()
  }
]

describe('support turn engine', () => {
  test('returns cited grounded replies and restores PII', async () => {
    const result = await runSupportTurn({
      agent,
      messages,
      mode: 'autonomous',
      workspaceAiConfig,
      retrieveKnowledge: async () => retrieval,
      generate: fakeGenerator({
        support: {
          replyMarkdown: 'Yes, jane@example.com can request a refund within 30 days [1].',
          confidence: 0.9,
          citations: [
            {
              articleId: 'article-1',
              chunkId: 'chunk-1',
              title: 'Wrong model title',
              excerpt: 'Wrong model excerpt'
            }
          ],
          sentiment: 'neutral',
          detectedLanguage: 'en',
          escalate: false,
          escalationReason: null,
          internalSummary: [
            'Customer asks refund eligibility',
            'Policy allows 30 days',
            'No exceptions needed'
          ],
          toolCalls: []
        }
      })
    })

    expect(result.output.escalate).toBe(false)
    expect(result.output.replyMarkdown).toContain('jane@example.com')
    expect(result.output.citations[0]?.title).toBe('Refund policy')
    expect(result.usage.map((item) => item.tier)).toEqual(['router', 'support_agent'])
  })

  test('forces escalation when confidence is below the workspace threshold', async () => {
    const result = await runSupportTurn({
      agent,
      messages,
      mode: 'autonomous',
      workspaceAiConfig,
      retrieveKnowledge: async () => retrieval,
      generate: fakeGenerator({
        support: {
          replyMarkdown: 'Probably yes.',
          confidence: 0.4,
          citations: [
            { articleId: 'article-1', chunkId: 'chunk-1', title: 'Refund policy', excerpt: 'x' }
          ],
          sentiment: 'neutral',
          detectedLanguage: 'en',
          escalate: false,
          escalationReason: null,
          internalSummary: ['one', 'two', 'three'],
          toolCalls: []
        }
      })
    })

    expect(result.output.escalate).toBe(true)
    expect(result.output.replyMarkdown).toBeNull()
    expect(result.output.escalationReason).toContain('below threshold')
  })
})

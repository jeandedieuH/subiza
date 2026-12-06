import { afterAll, describe, expect, test } from 'bun:test'
import { runSupportTurn } from './engine'

function chatCompletion(body: { model?: string }, object: unknown) {
  return Response.json({
    id: 'chatcmpl-test',
    object: 'chat.completion',
    created: 0,
    model: body.model ?? 'test',
    choices: [
      {
        index: 0,
        message: { role: 'assistant', content: JSON.stringify(object) },
        finish_reason: 'stop'
      }
    ],
    usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 }
  })
}

describe('OpenAI-compatible provider integration', () => {
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const body = (await request.json()) as {
        model?: string
        messages?: Array<{ content?: string }>
      }
      const system = body.messages?.[0]?.content ?? ''
      const object = system.includes('Classify the latest customer message')
        ? {
            intent: 'knowledge_question',
            urgency: 'normal',
            sentiment: 'neutral',
            language: 'en',
            requiresKnowledge: true,
            requiresHuman: false
          }
        : {
            replyMarkdown: 'Yes, refunds are available within 30 days [1].',
            confidence: 0.9,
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
      return chatCompletion(body, object)
    }
  })

  afterAll(() => server.stop())

  test('runs the two-tier structured flow against a deterministic local endpoint', async () => {
    const result = await runSupportTurn({
      agent: {
        autonomyMode: 'autonomous',
        routerModel: 'ollama:test-model',
        agentModel: 'ollama:test-model',
        copilotModel: 'ollama:test-model',
        confidenceThreshold: 0.75,
        systemPrompt: '',
        piiRedactionEnabled: false,
        topicRules: {}
      },
      messages: [
        {
          actorType: 'contact',
          visibility: 'public',
          eventType: 'message',
          contentMarkdown: 'Can I get a refund?',
          createdAt: new Date().toISOString()
        }
      ],
      mode: 'autonomous',
      ssrfAllowlist: '127.0.0.1',
      workspaceAiConfig: {
        providers: {
          ollama: { enabled: true, baseUrl: `http://127.0.0.1:${server.port}/v1` }
        }
      },
      retrieveKnowledge: async () => [
        {
          chunkId: 'chunk-1',
          articleId: 'article-1',
          collectionId: 'collection-1',
          articleTitle: 'Refund policy',
          articleSlug: 'refund-policy',
          collectionSlug: 'policies',
          headingPath: null,
          excerpt: 'Refunds are available within 30 days.',
          score: 1,
          semanticRank: null,
          lexicalRank: 1
        }
      ]
    })

    expect(result.output.escalate).toBe(false)
    expect(result.output.replyMarkdown).toContain('30 days')
    expect(result.output.citations[0]?.title).toBe('Refund policy')
    expect(result.usage).toHaveLength(2)
  })
})

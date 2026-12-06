import { describe, expect, test } from 'bun:test'
import { buildBurstCoalesceOptions } from './burst'
import { enforceChannelCharLimit, getChannelCharLimit } from './channel-limits'
import type { AiAgentRuntimeConfig } from './engine'
import type { StructuredGenerator } from './generation'
import { runCopilotChatTurn, runEditorAssist, runTranslateText } from './intelligence'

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

describe('M11 burst coalescing', () => {
  test('uses singletonKey per conversation and converts burstDebounceMs to seconds', () => {
    expect(buildBurstCoalesceOptions({ conversationId: 'conv-1', burstDebounceMs: 2500 })).toEqual({
      singletonKey: 'ai-turn:conv-1',
      startAfter: 3
    })

    expect(buildBurstCoalesceOptions({ conversationId: 'conv-1', burstDebounceMs: 0 })).toEqual({
      singletonKey: 'ai-turn:conv-1',
      startAfter: 0
    })

    expect(
      buildBurstCoalesceOptions({
        conversationId: 'conv-1',
        burstDebounceMs: 2500,
        immediate: true
      })
    ).toEqual({
      singletonKey: 'ai-turn:conv-1',
      startAfter: 0
    })
  })
})

describe('M11 channel character limits', () => {
  test('enforces limits across WhatsApp, Instagram, Messenger, and Twilio SMS', () => {
    expect(getChannelCharLimit('whatsapp')).toBe(4096)
    expect(getChannelCharLimit('instagram')).toBe(1000)
    expect(getChannelCharLimit('facebook_messenger')).toBe(2000)
    expect(getChannelCharLimit('twilio_sms')).toBe(1600)

    const longMessage = `${'Word '.repeat(900)}End.`
    for (const channel of ['whatsapp', 'instagram', 'facebook_messenger', 'twilio_sms'] as const) {
      const limit = getChannelCharLimit(channel)
      const bounded = enforceChannelCharLimit(longMessage, channel)
      expect(bounded.truncated).toBe(true)
      expect(bounded.limit).toBe(limit)
      expect(bounded.text.length).toBeLessThanOrEqual(limit)
      expect(bounded.text.endsWith('...')).toBe(true)
    }

    const short = enforceChannelCharLimit('Hello there!', 'instagram')
    expect(short.truncated).toBe(false)
    expect(short.text).toBe('Hello there!')
  })
})

describe('M11 PII redaction across Copilot, Editor AI, and Translation', () => {
  test('runCopilotChatTurn scrubs PII before LLM and restores it in output', async () => {
    let seenPrompt = ''
    const mockGen: StructuredGenerator = async ({ prompt }) => {
      seenPrompt = prompt
      const match = /\[EMAIL_\d+\]/.exec(prompt)?.[0] ?? 'customer'
      return {
        object: {
          contentMarkdown: `Checked account for ${match}.`,
          steps: [{ kind: 'reasoning', label: `Verified ${match}` }],
          citations: [],
          suggestedReplyMarkdown: `Hi ${match}, your refund is ready.`
        } as never,
        usage: {
          provider: 'fake',
          model: 'fake-model',
          inputTokens: 10,
          outputTokens: 10,
          cachedTokens: 0,
          estimatedCostUsd: null,
          latencyMs: 1
        },
        latencyMs: 1
      }
    }

    const res = await runCopilotChatTurn({
      agent,
      conversationMessages: [
        {
          actorType: 'contact',
          visibility: 'public',
          eventType: 'message',
          contentMarkdown: 'My email is alice@acme.com and phone is +1-555-010-9988',
          createdAt: new Date().toISOString()
        }
      ],
      threadHistory: [],
      userMessage: 'Summarize and draft reply for alice@acme.com',
      workspaceAiConfig,
      generate: mockGen
    })

    expect(seenPrompt).not.toContain('alice@acme.com')
    expect(seenPrompt).not.toContain('555-010-9988')
    expect(res.contentMarkdown).toContain('alice@acme.com')
    expect(res.suggestedReplyMarkdown).toContain('alice@acme.com')
  })

  test('runEditorAssist scrubs PII before LLM and restores it in output', async () => {
    let seenPrompt = ''
    const mockGen: StructuredGenerator = async ({ prompt }) => {
      seenPrompt = prompt
      const placeholder = /\[EMAIL_\d+\]/.exec(prompt)?.[0] ?? 'user'
      return {
        object: {
          resultMarkdown: `Polished message to ${placeholder}.`
        } as never,
        usage: {
          provider: 'fake',
          model: 'fake-model',
          inputTokens: 5,
          outputTokens: 5,
          cachedTokens: 0,
          estimatedCostUsd: null,
          latencyMs: 1
        },
        latencyMs: 1
      }
    }

    const res = await runEditorAssist({
      agent,
      action: 'rephrase',
      text: 'Please email bob@secret.org about order 99.',
      workspaceAiConfig,
      generate: mockGen
    })

    expect(seenPrompt).not.toContain('bob@secret.org')
    expect(res.resultMarkdown).toBe('Polished message to bob@secret.org.')
  })

  test('runTranslateText scrubs PII before LLM and restores it in output', async () => {
    let seenPrompt = ''
    const mockGen: StructuredGenerator = async ({ prompt }) => {
      seenPrompt = prompt
      const placeholder = /\[EMAIL_\d+\]/.exec(prompt)?.[0] ?? 'user'
      return {
        object: {
          translatedText: `Hola ${placeholder}`,
          detectedSourceLocale: 'en'
        } as never,
        usage: {
          provider: 'fake',
          model: 'fake-model',
          inputTokens: 5,
          outputTokens: 5,
          cachedTokens: 0,
          estimatedCostUsd: null,
          latencyMs: 1
        },
        latencyMs: 1
      }
    }

    const res = await runTranslateText({
      agent,
      text: 'Hello carol@example.net',
      targetLocale: 'es',
      workspaceAiConfig,
      generate: mockGen
    })

    expect(seenPrompt).not.toContain('carol@example.net')
    expect(res.translatedText).toBe('Hola carol@example.net')
    expect(res.targetLocale).toBe('es')
  })
})

import type { AiCitation } from '@subiza/shared'
import { redactPii, restorePii } from './pii'
import type { KbSearchResult } from './types'

export interface AiConversationMessage {
  actorType: 'contact' | 'user' | 'ai_agent' | 'system'
  visibility: 'public' | 'internal'
  eventType: string
  contentMarkdown: string
  createdAt: string
}

export function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

export function formatConversation(messages: AiConversationMessage[]): string {
  return messages
    .map((message) => {
      const actor =
        message.actorType === 'contact'
          ? 'customer'
          : message.actorType === 'user'
            ? 'human_agent'
            : message.actorType === 'ai_agent'
              ? 'ai_agent'
              : 'system'
      return `<message actor="${escapeXml(actor)}" visibility="${escapeXml(message.visibility)}" type="${escapeXml(message.eventType)}" at="${escapeXml(message.createdAt)}">\n${escapeXml(message.contentMarkdown)}\n</message>`
    })
    .join('\n')
}

export function latestCustomerMessage(messages: AiConversationMessage[]): string {
  return (
    [...messages].reverse().find((message) => message.actorType === 'contact')?.contentMarkdown ??
    ''
  )
}

export function formatKnowledge(results: KbSearchResult[]): string {
  if (results.length === 0) {
    return '<snippet status="none">No relevant knowledge-base snippets were retrieved.</snippet>'
  }
  return results
    .map(
      (result, index) =>
        `<snippet index="${index + 1}" chunkId="${escapeXml(result.chunkId)}" articleId="${escapeXml(result.articleId)}" title="${escapeXml(
          result.articleTitle
        )}">\n${escapeXml(result.excerpt)}\n</snippet>`
    )
    .join('\n')
}

export function restorePiiDeep(value: unknown, placeholders: Record<string, string>): unknown {
  if (typeof value === 'string') return restorePii({ text: value, placeholders })
  if (Array.isArray(value)) return value.map((item) => restorePiiDeep(item, placeholders))
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, item]) => [
        key,
        restorePiiDeep(item, placeholders)
      ])
    )
  }
  return value
}

export function redactMessages(
  messages: AiConversationMessage[],
  enabled: boolean,
  placeholders: Record<string, string> = {}
) {
  if (!enabled) return { messages, placeholders }
  return {
    placeholders,
    messages: messages.map((message) => {
      const redacted = redactPii({ text: message.contentMarkdown, placeholders })
      return { ...message, contentMarkdown: redacted.text }
    })
  }
}

export function redactOptionalText(
  text: string | undefined,
  enabled: boolean,
  placeholders: Record<string, string>
): string | undefined {
  if (!text) return text
  return enabled ? redactPii({ text, placeholders }).text : text
}

export function mergeCitationWithRetrieval(
  citations: AiCitation[],
  retrieval: KbSearchResult[]
): AiCitation[] {
  const seen = new Set<string>()
  return citations.flatMap((citation) => {
    const source = retrieval.find(
      (result) => result.chunkId === citation.chunkId && result.articleId === citation.articleId
    )
    if (!source || seen.has(source.chunkId)) return []
    seen.add(source.chunkId)
    return [
      {
        articleId: source.articleId,
        chunkId: source.chunkId,
        title: source.articleTitle,
        excerpt: source.excerpt.slice(0, 1200)
      }
    ]
  })
}

export function buildGatewayProviderOptions(
  candidateModelRefs: string[],
  attribution?: { workspaceId?: string; planTier?: string }
): Record<string, unknown> | undefined {
  const primary = candidateModelRefs[0] ?? ''
  if (!primary.startsWith('gateway:')) return undefined
  const gatewayFallbacks = candidateModelRefs
    .slice(1)
    .filter((ref) => ref.startsWith('gateway:'))
    .map((ref) => ref.slice('gateway:'.length))

  return {
    gateway: {
      caching: 'auto',
      ...(gatewayFallbacks.length > 0 ? { models: gatewayFallbacks } : {}),
      ...(attribution?.workspaceId ? { user: attribution.workspaceId } : {}),
      ...(attribution?.planTier ? { tags: [`plan:${attribution.planTier}`] } : {})
    }
  }
}

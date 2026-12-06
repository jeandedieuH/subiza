import { CHANNEL_MAX_CHARS, type ConversationChannel } from '@subiza/shared'

/**
 * Returns the maximum outbound message character limit for a given channel.
 */
export function getChannelCharLimit(channel?: ConversationChannel | null): number {
  if (!channel) return 8000
  return CHANNEL_MAX_CHARS[channel] ?? 8000
}

/**
 * Deterministically enforces channel character limits on AI replies while
 * preferring paragraph, sentence, or word boundaries before falling back to a hard slice.
 */
export function enforceChannelCharLimit(
  text: string,
  channel?: ConversationChannel | null
): { text: string; truncated: boolean; limit: number } {
  const limit = getChannelCharLimit(channel)
  if (text.length <= limit) {
    return { text, truncated: false, limit }
  }

  const ellipsis = '...'
  const budget = Math.max(1, limit - ellipsis.length)
  const slice = text.slice(0, budget)

  // Prefer cutting at a clean paragraph, sentence, or word boundary when it retains enough content.
  const minBoundary = Math.floor(budget * 0.6)
  const paragraphBreak = slice.lastIndexOf('\n\n')
  if (paragraphBreak >= minBoundary) {
    return {
      text: `${slice.slice(0, paragraphBreak).trimEnd()}${ellipsis}`,
      truncated: true,
      limit
    }
  }

  const sentenceMatches = [...slice.matchAll(/[.!?](?:\s|$)/g)]
  const lastSentence = sentenceMatches.at(-1)
  if (lastSentence?.index !== undefined && lastSentence.index + 1 >= minBoundary) {
    return {
      text: `${slice.slice(0, lastSentence.index + 1).trimEnd()}${ellipsis}`,
      truncated: true,
      limit
    }
  }

  const wordBreak = slice.lastIndexOf(' ')
  if (wordBreak >= minBoundary) {
    return { text: `${slice.slice(0, wordBreak).trimEnd()}${ellipsis}`, truncated: true, limit }
  }

  return { text: `${slice.trimEnd()}${ellipsis}`, truncated: true, limit }
}

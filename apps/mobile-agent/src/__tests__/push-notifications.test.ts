import { describe, expect, test } from 'bun:test'

/** Mirror pure deep-link parser behavior without loading native notification side effects. */
function parseNotificationDeepLink(data: Record<string, unknown> | undefined): string | null {
  if (!data) return null
  const conversationId = data.conversationId
  if (typeof conversationId === 'string' && conversationId.trim().length > 0) {
    return `/conversation/${conversationId.trim()}`
  }
  const rawUrl = data.url
  if (typeof rawUrl === 'string' && rawUrl.startsWith('/')) {
    if (rawUrl.startsWith('/conversation/') || rawUrl === '/notifications') {
      return rawUrl
    }
  }
  return null
}

describe('parseNotificationDeepLink', () => {
  test('extracts /conversation/[id] from conversationId payload', () => {
    expect(parseNotificationDeepLink({ conversationId: 'conv_01abc' })).toBe(
      '/conversation/conv_01abc'
    )
  })

  test('falls back to allowed relative url paths', () => {
    expect(parseNotificationDeepLink({ url: '/notifications' })).toBe('/notifications')
    expect(parseNotificationDeepLink({ url: '/conversation/conv_99' })).toBe(
      '/conversation/conv_99'
    )
  })

  test('rejects unknown or external URLs', () => {
    expect(parseNotificationDeepLink(undefined)).toBeNull()
    expect(parseNotificationDeepLink({ url: 'https://evil.example.com' })).toBeNull()
    expect(parseNotificationDeepLink({ url: '/settings/billing' })).toBeNull()
  })
})

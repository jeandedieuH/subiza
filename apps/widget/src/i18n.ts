import type { WidgetStrings } from './types'

export const EN_STRINGS: WidgetStrings = {
  greeting: 'Hi there! How can we help?',
  subtitle: 'Typically replies in a few minutes',
  placeholder: 'Write a message...',
  send: 'Send',
  attach: 'Attach file',
  typing: 'Support is typing...',
  connecting: 'Connecting...',
  online: 'Online',
  offline: 'Offline',
  close: 'Close chat',
  moreOptions: 'More options',
  openChat: 'Open chat',
  tabChat: 'Chat',
  tabArticles: 'Articles',
  poweredBy: 'Powered by Subiza',
  voiceNote: 'Voice note',
  formatting: 'Formatting',
  emoji: 'Emoji',
  expand: 'Expand',
  compact: 'Compact',
  darkMode: 'Dark mode',
  lightMode: 'Light mode',
  mute: 'Mute',
  unmute: 'Unmute',
  exportChat: 'Export transcript',
  newMessages: 'New messages',
  today: 'Today',
  yesterday: 'Yesterday',
  quickPrompts: ['Order status', 'Billing', 'Report a bug'],
  cancelReply: 'Cancel reply',
  message: 'Message',
  attachment: 'Attachment',
  uploadFailed: 'Upload failed',
  sendFailed: 'Failed to send message',
  connectFailed: 'Unable to connect',
  sessionUnavailable: 'Widget session unavailable'
}

const RTL_LANGS = new Set(['ar', 'he', 'fa', 'ur'])

export function isRtlLocale(locale?: string): boolean {
  if (!locale) return false
  const base = locale.trim().toLowerCase().split(/[-_]/)[0] ?? ''
  return RTL_LANGS.has(base)
}

/** Loads non-English translations on demand from locales.js so chat.js stays compact. */
export async function loadLocaleStrings(
  locale: string | undefined,
  moduleBaseUrl: string
): Promise<WidgetStrings> {
  if (!locale) return EN_STRINGS
  const base = locale.trim().toLowerCase().split(/[-_]/)[0] ?? 'en'
  if (base === 'en') return EN_STRINGS
  try {
    const url = new URL('./locales.js', moduleBaseUrl).toString()
    const mod = (await import(url)) as { LOCALES?: Record<string, Partial<WidgetStrings>> }
    const patch = mod.LOCALES?.[base]
    return patch ? { ...EN_STRINGS, ...patch } : EN_STRINGS
  } catch {
    return EN_STRINGS
  }
}

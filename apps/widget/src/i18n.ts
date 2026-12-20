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
  openChat: 'Open chat',
  poweredBy: 'Powered by Subiza',
  voiceNote: 'Voice note',
  recording: 'Recording',
  stop: 'Stop',
  pause: 'Pause',
  resume: 'Resume',
  cancel: 'Cancel',
  discard: 'Discard',
  sendVoice: 'Send voice note',
  micError: 'Microphone permission denied or unavailable',
  formatting: 'Formatting',
  preview: 'Preview',
  edit: 'Edit',
  emoji: 'Emoji',
  dictate: 'Voice to text',
  copy: 'Copy',
  copied: 'Copied',
  expand: 'Expand',
  compact: 'Compact',
  darkMode: 'Dark mode',
  lightMode: 'Light mode',
  mute: 'Mute',
  unmute: 'Unmute',
  exportChat: 'Export transcript',
  dropFiles: 'Drop files here to attach',
  newMessages: 'New messages',
  rateTitle: 'How was your support experience?',
  rateThanks: 'Thank you for your feedback!',
  ratePlaceholder: 'Optional comment...',
  submit: 'Submit',
  aiBadge: 'AI',
  today: 'Today',
  yesterday: 'Yesterday',
  quickPrompts: ['Order status', 'Billing', 'Report a bug'],
  helpSearchPlaceholder: 'Search help articles…',
  helpSearchLabel: 'Search help articles',
  helpClearSearch: 'Clear search',
  helpBack: 'Back',
  helpOpen: 'Open',
  helpLoading: 'Loading article…',
  helpThanks: 'Thanks for your feedback!',
  helpWasHelpful: 'Was this helpful?',
  helpYes: 'Yes',
  helpNo: 'No',
  helpStillNeedHelp: 'Still need help? Ask us',
  helpLoadError: 'Could not load this article inside the widget.',
  helpOpenCenter: 'Open in Help Center',
  helpPopular: 'Popular articles',
  helpSearching: 'Searching…',
  helpNoResults: 'No articles found for "{query}".',
  helpAskInstead: 'Ask support instead',
  helpSearchResults: 'Search results',
  helpSearchError: "Couldn't search articles right now.",
  helpRetry: 'Retry',
  prechatOfflineTitle: "We're currently offline",
  prechatTitle: 'Before we start',
  prechatOfflineIntro: "Leave your details and we'll follow up by email.",
  prechatNamePlaceholder: 'Your name',
  prechatNameLabel: 'Name',
  prechatEmailLabel: 'Email',
  prechatSelectPlaceholder: 'Select…',
  prechatPrivacyFallback: 'Your details stay private.',
  prechatPrivacyLink: 'Privacy policy',
  prechatSubmitLabel: 'Start chat',
  prechatSkipLabel: 'Skip & chat anonymously',
  followUpTitle: "We're offline — leave your details for a reply",
  followUpNamePlaceholder: 'Your name (optional)',
  followUpNameLabel: 'Your name',
  followUpEmailLabel: 'Email for offline reply',
  followUpDismiss: 'Dismiss contact prompt',
  followUpSave: 'Save',
  cancelReply: 'Cancel reply',
  reply: 'Reply',
  message: 'Message',
  attachment: 'Attachment',
  originalUnavailable: 'Original message unavailable',
  statusSent: 'Sent',
  statusDelivered: 'Delivered',
  statusRead: 'Read',
  statusFailed: 'Failed',
  you: 'You',
  support: 'Support',
  playVoice: 'Play voice note',
  pauseVoice: 'Pause voice note',
  voiceProgress: 'Voice progress',
  bold: 'Bold (Ctrl+B)',
  italic: 'Italic (Ctrl+I)',
  code: 'Code (Ctrl+E)',
  link: 'Link (Ctrl+K)',
  list: 'List',
  dictationUnavailable: 'Speech dictation unavailable',
  dictationError: 'Dictation error',
  ratingStarLabel: '{n} of 5',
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

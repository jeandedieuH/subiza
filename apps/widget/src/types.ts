import type { WidgetVisibilityConfig } from '@subiza/shared/widget-visibility'

export type WidgetThemeMode = 'auto' | 'light' | 'dark'
export type WidgetPosition = 'right' | 'left'

export interface SubizaWidgetSettings {
  workspaceId: string
  apiUrl?: string | undefined
  brandColor?: string | undefined
  locale?: string | undefined
  userId?: string | undefined
  userHash?: string | undefined
  name?: string | undefined
  email?: string | undefined
  phone?: string | undefined
  attributes?: Record<string, unknown> | undefined
  theme?: WidgetThemeMode | undefined
  position?: WidgetPosition | undefined
  greeting?: string | undefined
  subtitle?: string | undefined
  quickPrompts?: string[] | undefined
  voiceNotes?: boolean | undefined
  sound?: boolean | undefined
  /**
   * Launcher call-to-action text. Undefined uses the workspace setting or the
   * localized default; an empty string forces the icon-only launcher.
   */
  launcherText?: string | undefined
  /**
   * Overrides workspace page visibility rules to hide (true) or show (false)
   * the floating launcher button. Programmatic `Subiza('open')` still works.
   */
  hideLauncher?: boolean | undefined
}

/** Public launcher configuration returned by GET /api/v1/widget/config. */
export interface WidgetConfigPayload {
  workspaceName: string
  brandColor: string
  defaultLocale: string
  logoUrl?: string | null | undefined
  launcherText: string | null
  launcherLabel: string
  position?: WidgetPosition | undefined
  visibility?: WidgetVisibilityConfig | undefined
  hasProactiveTriggers?: boolean | undefined
}

export type SubizaCommand = 'open' | 'close' | 'toggle' | 'identify' | 'hide' | 'show' | 'track'

export interface SubizaIdentifyPayload {
  userId: string
  userHash: string
  name?: string | undefined
  email?: string | undefined
  phone?: string | undefined
  attributes?: Record<string, unknown> | undefined
}

export interface SubizaMountContext {
  settings: SubizaWidgetSettings
  shadowRoot: ShadowRoot
  panelMount: HTMLElement
  moduleBaseUrl: string
  isOpen: () => boolean
  setOpen: (open: boolean) => void
  applyBrand: (color: string) => void
  onIdentify: (handler: (payload: SubizaIdentifyPayload) => void) => void
  onOpenChange: (handler: (open: boolean) => void) => void
  onTrack: (handler: (eventName: string) => void) => void
}

/** Runtime controller returned by chat.js so the eager loader can cleanly
 * update or tear down the lazy chat session when an embedding SDK unmounts. */
export interface SubizaChatController {
  updateSettings: (settings: SubizaWidgetSettings) => void
  destroy: () => void
}

export interface AttachmentItem {
  id: string
  filename: string
  mimeType: string
  sizeBytes: number
  url: string
}

export interface WidgetMessage {
  id: string
  conversationId: string
  seqNum: number
  actorType: string
  actorName: string | null
  eventType: string
  bodyMarkdown: string
  attachments: AttachmentItem[]
  replyToEventId?: string | null
  deliveryStatus?: 'sent' | 'delivered' | 'read' | 'failed' | null
  deliveredAt?: string | null
  readAt?: string | null
  createdAt: string
  interactivePayload?: Record<string, unknown> | undefined
}

export interface PrechatField {
  key: string
  label: string
  type: 'text' | 'email' | 'phone' | 'textarea' | 'select'
  required?: boolean | undefined
  placeholder?: string | undefined
  helpText?: string | undefined
  options?: string[] | undefined
  attributeKey?: string | undefined
}

export interface PrechatConfig {
  enabled?: boolean | undefined
  displayMode?: 'always' | 'offline' | undefined
  collectName?: boolean | undefined
  requireName?: boolean | undefined
  collectEmail?: boolean | undefined
  title?: string | undefined
  introMarkdown?: string | undefined
  offlineTitle?: string | undefined
  offlineIntro?: string | undefined
  submitLabel?: string | undefined
  privacyNotice?: string | undefined
  privacyUrl?: string | undefined
  followUpEmail?: boolean | undefined
  fields?: PrechatField[] | undefined
}

export interface InitResponse {
  sessionToken: string
  anonymousToken: string
  contactId: string
  merged: boolean
  conversationId: string | null
  csatUrl?: string | null
  supportOnline?: boolean | undefined
  lastSeq: number
  contact?:
    | {
        name: string | null
        email: string | null
        phone: string | null
      }
    | undefined
  branding: {
    workspaceName: string
    brandColor: string
    defaultLocale: string
    logoUrl?: string | null | undefined
    hidePoweredBy?: boolean | undefined
    hasPublicArticles?: boolean | undefined
    position?: WidgetPosition | undefined
    prechat?: PrechatConfig | undefined
  }
  messages: WidgetMessage[]
}

export interface WidgetStrings {
  greeting: string
  subtitle: string
  placeholder: string
  send: string
  attach: string
  typing: string
  connecting: string
  online: string
  offline: string
  close: string
  moreOptions: string
  openChat: string
  tabChat: string
  tabArticles: string
  poweredBy: string
  voiceNote: string
  formatting: string
  emoji: string
  expand: string
  compact: string
  darkMode: string
  lightMode: string
  mute: string
  unmute: string
  exportChat: string
  newMessages: string
  today: string
  yesterday: string
  quickPrompts: string[]
  cancelReply: string
  message: string
  attachment: string
  uploadFailed: string
  sendFailed: string
  connectFailed: string
  sessionUnavailable: string
  // Optional lazy-chunk strings (kept in locales.js; lazy chunks carry English fallbacks)
  recording?: string | undefined
  stop?: string | undefined
  pause?: string | undefined
  resume?: string | undefined
  cancel?: string | undefined
  discard?: string | undefined
  sendVoice?: string | undefined
  micError?: string | undefined
  preview?: string | undefined
  edit?: string | undefined
  dictate?: string | undefined
  copy?: string | undefined
  copied?: string | undefined
  dropFiles?: string | undefined
  rateTitle?: string | undefined
  rateThanks?: string | undefined
  ratePlaceholder?: string | undefined
  submit?: string | undefined
  aiBadge?: string | undefined
  // Help Center
  helpSearchPlaceholder?: string | undefined
  helpSearchLabel?: string | undefined
  helpClearSearch?: string | undefined
  helpBack?: string | undefined
  helpOpen?: string | undefined
  helpLoading?: string | undefined
  helpThanks?: string | undefined
  helpWasHelpful?: string | undefined
  helpYes?: string | undefined
  helpNo?: string | undefined
  helpStillNeedHelp?: string | undefined
  helpLoadError?: string | undefined
  helpOpenCenter?: string | undefined
  helpPopular?: string | undefined
  helpSearching?: string | undefined
  helpNoResults?: string | undefined
  helpAskInstead?: string | undefined
  helpSearchResults?: string | undefined
  helpSearchError?: string | undefined
  helpRetry?: string | undefined
  // Pre-chat & follow-up
  prechatOfflineTitle?: string | undefined
  prechatTitle?: string | undefined
  prechatOfflineIntro?: string | undefined
  prechatNamePlaceholder?: string | undefined
  prechatNameLabel?: string | undefined
  prechatEmailLabel?: string | undefined
  prechatSelectPlaceholder?: string | undefined
  prechatPrivacyFallback?: string | undefined
  prechatPrivacyLink?: string | undefined
  prechatSubmitLabel?: string | undefined
  prechatSkipLabel?: string | undefined
  followUpTitle?: string | undefined
  followUpNamePlaceholder?: string | undefined
  followUpNameLabel?: string | undefined
  followUpEmailLabel?: string | undefined
  followUpDismiss?: string | undefined
  followUpSave?: string | undefined
  // Composer / messages / voice / extras
  reply?: string | undefined
  originalUnavailable?: string | undefined
  statusSent?: string | undefined
  statusDelivered?: string | undefined
  statusRead?: string | undefined
  statusFailed?: string | undefined
  you?: string | undefined
  support?: string | undefined
  playVoice?: string | undefined
  pauseVoice?: string | undefined
  voiceProgress?: string | undefined
  bold?: string | undefined
  italic?: string | undefined
  code?: string | undefined
  link?: string | undefined
  list?: string | undefined
  dictationUnavailable?: string | undefined
  dictationError?: string | undefined
  ratingStarLabel?: string | undefined
}

export interface VoiceRecordingResult {
  blob: Blob
  file: File
  mimeType: string
  durationMs: number
  objectUrl: string
  peaks: number[]
}

export interface VoiceRecorderController {
  pause: () => void
  resume: () => void
  stop: () => Promise<VoiceRecordingResult>
  cancel: () => void
}

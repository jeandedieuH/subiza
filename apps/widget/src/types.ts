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
}

/** Public launcher configuration returned by GET /api/v1/widget/config. */
export interface WidgetConfigPayload {
  workspaceName: string
  brandColor: string
  defaultLocale: string
  logoUrl?: string | null | undefined
  launcherText: string | null
  launcherLabel: string
}

export type SubizaCommand = 'open' | 'close' | 'toggle' | 'identify'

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
  openChat: string
  poweredBy: string
  voiceNote: string
  recording: string
  stop: string
  pause: string
  resume: string
  cancel: string
  discard: string
  sendVoice: string
  micError: string
  formatting: string
  preview: string
  edit: string
  emoji: string
  dictate: string
  copy: string
  copied: string
  expand: string
  compact: string
  darkMode: string
  lightMode: string
  mute: string
  unmute: string
  exportChat: string
  dropFiles: string
  newMessages: string
  rateTitle: string
  rateThanks: string
  ratePlaceholder: string
  submit: string
  aiBadge: string
  today: string
  yesterday: string
  quickPrompts: string[]
  // Help Center
  helpSearchPlaceholder: string
  helpSearchLabel: string
  helpClearSearch: string
  helpBack: string
  helpOpen: string
  helpLoading: string
  helpThanks: string
  helpWasHelpful: string
  helpYes: string
  helpNo: string
  helpStillNeedHelp: string
  helpLoadError: string
  helpOpenCenter: string
  helpPopular: string
  helpSearching: string
  helpNoResults: string
  helpAskInstead: string
  helpSearchResults: string
  helpSearchError: string
  helpRetry: string
  // Pre-chat & follow-up
  prechatOfflineTitle: string
  prechatTitle: string
  prechatOfflineIntro: string
  prechatNamePlaceholder: string
  prechatNameLabel: string
  prechatEmailLabel: string
  prechatSelectPlaceholder: string
  prechatPrivacyFallback: string
  prechatPrivacyLink: string
  prechatSubmitLabel: string
  prechatSkipLabel: string
  followUpTitle: string
  followUpNamePlaceholder: string
  followUpNameLabel: string
  followUpEmailLabel: string
  followUpDismiss: string
  followUpSave: string
  // Composer / messages / voice / extras
  cancelReply: string
  reply: string
  message: string
  attachment: string
  originalUnavailable: string
  statusSent: string
  statusDelivered: string
  statusRead: string
  statusFailed: string
  you: string
  support: string
  playVoice: string
  pauseVoice: string
  voiceProgress: string
  bold: string
  italic: string
  code: string
  link: string
  list: string
  dictationUnavailable: string
  dictationError: string
  ratingStarLabel: string
  uploadFailed: string
  sendFailed: string
  connectFailed: string
  sessionUnavailable: string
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

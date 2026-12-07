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
  attributes?: Record<string, unknown> | undefined
  theme?: WidgetThemeMode | undefined
  position?: WidgetPosition | undefined
  greeting?: string | undefined
  subtitle?: string | undefined
  quickPrompts?: string[] | undefined
  voiceNotes?: boolean | undefined
  sound?: boolean | undefined
}

export type SubizaCommand = 'open' | 'close' | 'toggle' | 'identify'

export interface SubizaIdentifyPayload {
  userId: string
  userHash: string
  name?: string | undefined
  email?: string | undefined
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
  options?: string[] | undefined
  attributeKey?: string | undefined
}

export interface PrechatConfig {
  enabled?: boolean | undefined
  collectEmail?: boolean | undefined
  title?: string | undefined
  introMarkdown?: string | undefined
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
  online: string
  offline: string
  close: string
  poweredBy: string
  voiceNote: string
  formatting: string
  emoji: string
  copy: string
  copied: string
  newMessages: string
  today: string
  yesterday: string
  quickPrompts: string[]
  dropFiles?: string
  connecting?: string
  recording?: string
  stop?: string
  pause?: string
  resume?: string
  cancel?: string
  discard?: string
  sendVoice?: string
  micError?: string
  preview?: string
  edit?: string
  dictate?: string
  expand?: string
  compact?: string
  darkMode?: string
  lightMode?: string
  mute?: string
  unmute?: string
  exportChat?: string
  rateTitle?: string
  rateThanks?: string
  ratePlaceholder?: string
  submit?: string
  aiBadge?: string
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

import { getBrandForeground, resolveBrandColor } from '@subiza/shared/design-tokens/contrast'
import { LOADER_CSS } from './styles/loader'
import type {
  SubizaCommand,
  SubizaIdentifyPayload,
  SubizaMountContext,
  SubizaWidgetSettings,
  WidgetConfigPayload
} from './types'

export type {
  SubizaCommand,
  SubizaIdentifyPayload,
  SubizaMountContext,
  SubizaWidgetSettings
} from './types'

declare global {
  interface Window {
    SubizaSettings?: SubizaWidgetSettings
    Subiza?: ((cmd: SubizaCommand, payload?: unknown) => void) & {
      q?: Array<[SubizaCommand, unknown]>
    }
  }
}

const RTL_LANGS = new Set(['ar', 'he', 'fa', 'ur'])

function isRtl(locale?: string): boolean {
  if (!locale) return false
  const base = locale.trim().toLowerCase().split(/[-_]/)[0] ?? ''
  return RTL_LANGS.has(base)
}

function readScriptConfig(): Partial<SubizaWidgetSettings> & { scriptSrc?: string } {
  const script =
    (document.currentScript as HTMLScriptElement | null) ??
    (document.querySelector('script[data-workspace-id]') as HTMLScriptElement | null)
  if (!script) return {}

  const d = script.dataset
  return {
    ...(d.workspaceId ? { workspaceId: d.workspaceId } : {}),
    ...(d.apiUrl ? { apiUrl: d.apiUrl } : {}),
    ...(d.brandColor ? { brandColor: d.brandColor } : {}),
    ...(d.locale ? { locale: d.locale } : {}),
    ...(d.userId ? { userId: d.userId } : {}),
    ...(d.userHash ? { userHash: d.userHash } : {}),
    ...(d.name ? { name: d.name } : {}),
    ...(d.email ? { email: d.email } : {}),
    ...(d.launcherText !== undefined ? { launcherText: d.launcherText } : {}),
    ...(script.src ? { scriptSrc: script.src } : {})
  }
}

function resolveChatModuleUrl(scriptSrc: string | undefined, apiUrl: string): string {
  if (scriptSrc) {
    try {
      return new URL('./chat.js', scriptSrc).toString()
    } catch {
      // Fallback to apiUrl
    }
  }
  return `${apiUrl.replace(/\/+$/, '')}/widget/chat.js`
}

function applyStylesheet(shadowRoot: ShadowRoot, cssText: string): void {
  if ('adoptedStyleSheets' in shadowRoot && typeof CSSStyleSheet !== 'undefined') {
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(cssText)
    shadowRoot.adoptedStyleSheets = [...shadowRoot.adoptedStyleSheets, sheet]
    return
  }
  const style = document.createElement('style')
  style.textContent = cssText
  shadowRoot.appendChild(style)
}

function bootstrapWidget(): void {
  if (typeof document === 'undefined' || document.getElementById('subiza-widget-root')) return

  const scriptConfig = readScriptConfig()
  const winSettings = window.SubizaSettings
  const workspaceId = winSettings?.workspaceId ?? scriptConfig.workspaceId
  if (!workspaceId) return

  const apiUrl =
    winSettings?.apiUrl ??
    scriptConfig.apiUrl ??
    (scriptConfig.scriptSrc ? new URL(scriptConfig.scriptSrc).origin : window.location.origin)

  const settings: SubizaWidgetSettings = {
    ...scriptConfig,
    ...winSettings,
    workspaceId,
    apiUrl
  }

  const host = document.createElement('div')
  host.id = 'subiza-widget-root'
  const shadow = host.attachShadow({ mode: 'open' })
  applyStylesheet(shadow, LOADER_CSS)

  const wrap = document.createElement('div')
  wrap.className = 'sbz-wrap'
  if (isRtl(settings.locale)) wrap.setAttribute('dir', 'rtl')

  const applyBrand = (color: string) => {
    const brandColor = resolveBrandColor(color)
    wrap.style.setProperty('--sbz-brand', brandColor)
    wrap.style.setProperty('--sbz-brand-fg', getBrandForeground(brandColor))
  }

  if (settings.brandColor) applyBrand(settings.brandColor)

  const panelMount = document.createElement('div')
  const launcher = document.createElement('button')
  launcher.type = 'button'
  launcher.className = 'sbz-launcher'
  launcher.setAttribute('aria-label', 'Open support chat')
  // Static trusted markup: chat glyph + the call-to-action label, which starts
  // collapsed and expands once its text resolves (embedder override →
  // workspace setting → localized default) — doubling as an entrance animation.
  launcher.innerHTML =
    '<svg class="sbz-ic-chat" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg><span class="sbz-label"></span>'
  const labelEl = launcher.querySelector('.sbz-label') as HTMLSpanElement

  const applyLauncherLabel = (text: string) => {
    const trimmed = text.trim()
    labelEl.textContent = trimmed
    launcher.classList.toggle('sbz-labeled', trimmed.length > 0)
    if (trimmed) launcher.setAttribute('aria-label', trimmed)
  }

  wrap.appendChild(panelMount)
  wrap.appendChild(launcher)
  shadow.appendChild(wrap)
  document.body.appendChild(host)

  let open = false
  let chatLoaded = false
  let loadingPromise: Promise<void> | null = null
  let identifyHandler: ((payload: SubizaIdentifyPayload) => void) | null = null
  let openChangeHandler: ((isOpen: boolean) => void) | null = null
  const pendingIdentifies: SubizaIdentifyPayload[] = []
  const chatUrl = resolveChatModuleUrl(scriptConfig.scriptSrc, apiUrl)

  const setOpen = (next: boolean) => {
    open = next
    launcher.setAttribute('aria-expanded', String(open))
    openChangeHandler?.(open)
    if (open) void ensureChatLoaded()
  }

  const ctx: SubizaMountContext = {
    settings,
    shadowRoot: shadow,
    panelMount,
    moduleBaseUrl: chatUrl,
    isOpen: () => open,
    setOpen,
    applyBrand,
    onIdentify: (handler) => {
      identifyHandler = handler
      while (pendingIdentifies.length > 0) {
        const item = pendingIdentifies.shift()
        if (item) handler(item)
      }
    },
    onOpenChange: (handler) => {
      openChangeHandler = handler
      handler(open)
    }
  }

  function ensureChatLoaded(): Promise<void> {
    if (chatLoaded) return Promise.resolve()
    if (loadingPromise) return loadingPromise

    loadingPromise = import(chatUrl)
      .then((mod: { mountSubizaChat?: (c: SubizaMountContext) => void }) => {
        chatLoaded = true
        mod.mountSubizaChat?.(ctx)
      })
      .catch((err) => {
        loadingPromise = null
        console.error('[Subiza] Failed to load chat bundle', err)
      })
    return loadingPromise
  }

  launcher.addEventListener('click', () => setOpen(!open))

  const previousQueue = window.Subiza?.q ?? []
  const dispatch = (cmd: SubizaCommand, payload?: unknown) => {
    if (cmd === 'open') setOpen(true)
    else if (cmd === 'close') setOpen(false)
    else if (cmd === 'toggle') setOpen(!open)
    else if (cmd === 'identify' && payload && typeof payload === 'object') {
      const idPayload = payload as SubizaIdentifyPayload
      settings.userId = idPayload.userId
      settings.userHash = idPayload.userHash
      if (idPayload.name) settings.name = idPayload.name
      if (idPayload.email) settings.email = idPayload.email
      if (idPayload.attributes) settings.attributes = idPayload.attributes
      if (identifyHandler) identifyHandler(idPayload)
      else {
        pendingIdentifies.push(idPayload)
        void ensureChatLoaded()
      }
    }
  }

  window.Subiza = dispatch
  for (const [cmd, payload] of previousQueue) {
    dispatch(cmd, payload)
  }

  // An explicit embedder launcher label applies instantly; everything else
  // (workspace custom text, localized default) arrives with the config fetch.
  if (settings.launcherText !== undefined) applyLauncherLabel(settings.launcherText)

  // Public launcher configuration: paints the workspace brand color and the
  // localized call-to-action before the chat bundle or a session ever exists.
  fetch(
    `${apiUrl.replace(/\/+$/, '')}/api/v1/widget/config?workspaceId=${encodeURIComponent(workspaceId)}${settings.locale ? `&locale=${encodeURIComponent(settings.locale)}` : ''}`
  )
    .then((res) => (res.ok ? (res.json() as Promise<WidgetConfigPayload>) : null))
    .then((config) => {
      if (!config) return
      // Embedder overrides always win over workspace-driven configuration.
      if (!settings.brandColor) applyBrand(config.brandColor)
      if (settings.launcherText === undefined) {
        applyLauncherLabel(config.launcherText ?? config.launcherLabel)
      }
    })
    .catch(() => {
      // Offline or a stale self-hosted server without /config: degrade to the
      // embedder override or the English default rather than hiding the label.
      if (settings.launcherText === undefined) applyLauncherLabel('Chat with us')
    })

  // Returning visitors (or identified users) already have a conversation, so
  // warm the chat bundle in the background: the websocket connects before the
  // first open, which is what makes unread badges, sounds, and proactive
  // triggers work without waiting for a click. First-time anonymous visitors
  // stay lazy so passive page views never create contact rows.
  let returning = Boolean(settings.userId)
  try {
    returning = returning || Boolean(localStorage.getItem(`subiza_anon_${workspaceId}`))
  } catch {
    // Storage blocked (private mode); treat as a first-time visitor.
  }
  if (returning) window.setTimeout(() => void ensureChatLoaded(), 1000)
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrapWidget, { once: true })
} else {
  bootstrapWidget()
}

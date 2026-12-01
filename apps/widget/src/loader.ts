import { getBrandForeground, resolveBrandColor } from '@subiza/shared/design-tokens/contrast'
import { LOADER_CSS } from './styles'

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
  isOpen: () => boolean
  setOpen: (open: boolean) => void
  onIdentify: (handler: (payload: SubizaIdentifyPayload) => void) => void
  onOpenChange: (handler: (open: boolean) => void) => void
}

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
  if (settings.brandColor) {
    const brandColor = resolveBrandColor(settings.brandColor)
    wrap.style.setProperty('--sbz-brand', brandColor)
    wrap.style.setProperty('--sbz-brand-fg', getBrandForeground(brandColor))
  }

  const panelMount = document.createElement('div')
  const launcher = document.createElement('button')
  launcher.type = 'button'
  launcher.className = 'sbz-launcher'
  launcher.setAttribute('aria-label', 'Open support chat')
  launcher.innerHTML =
    '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>'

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
    isOpen: () => open,
    setOpen,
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

    const chatUrl = resolveChatModuleUrl(scriptConfig.scriptSrc, apiUrl)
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
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrapWidget, { once: true })
} else {
  bootstrapWidget()
}

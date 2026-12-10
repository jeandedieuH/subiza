import { normalizeHexColor, resolveBrandColor } from '@subiza/shared/design-tokens/contrast'
import { LOADER_CSS } from './styles/loader'
import type {
  SubizaChatController,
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
const DEFAULT_ARIA_LABEL = 'Chat'

function isRtl(locale?: string): boolean {
  if (!locale) return false
  const base = locale.toLowerCase().split(/[-_]/)[0] ?? ''
  return RTL_LANGS.has(base)
}

// The eager loader uses the compact perceived-brightness check rather than the
// full shared WCAG contrast implementation; either way it only chooses between
// the same dark and white foregrounds, and exact contrast remains a workspace
// preview concern outside this size-critical bundle.
function launcherForeground(color: string): string {
  const hex = normalizeHexColor(color)
  if (!hex) return '#181207'
  const value = Number.parseInt(hex.slice(1), 16)
  const r = (value >> 16) & 255
  const g = (value >> 8) & 255
  const b = value & 255
  return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? '#181207' : '#FFFFFF'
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

interface WidgetInstance {
  workspaceId: string
  apiUrl: string
  update: (settings: SubizaWidgetSettings) => void
  destroy: () => void
}

type WidgetCommandHandler = (cmd: SubizaCommand, payload?: unknown) => void

let activeWidget: WidgetInstance | null = null
let activeCommandHandler: WidgetCommandHandler | null = null
const queuedCommands = window.Subiza?.q ?? []

// window.Subiza stays stable across destroy/remount cycles. Commands emitted
// while no widget is mounted are queued here and flushed into the next instance.
function dispatchWidgetCommand(cmd: SubizaCommand, payload?: unknown): void {
  if (activeCommandHandler) activeCommandHandler(cmd, payload)
  else queuedCommands.push([cmd, payload])
}

window.Subiza = dispatchWidgetCommand

function flushWidgetCommands(): void {
  for (const item of queuedCommands.splice(0)) dispatchWidgetCommand(...item)
}

function bootstrapWidget(): WidgetInstance | null {
  if (typeof document === 'undefined' || document.getElementById('subiza-widget-root')) return null

  const scriptConfig = readScriptConfig()
  const winSettings = window.SubizaSettings
  const workspaceId = winSettings?.workspaceId ?? scriptConfig.workspaceId
  if (!workspaceId) return null

  const apiUrl =
    winSettings?.apiUrl ??
    scriptConfig.apiUrl ??
    (scriptConfig.scriptSrc ? new URL(scriptConfig.scriptSrc).origin : window.location.origin)

  let settings: SubizaWidgetSettings = {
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

  const applyBrand = (color: string) => {
    const brandColor = resolveBrandColor(color)
    wrap.style.setProperty('--sbz-brand', brandColor)
    wrap.style.setProperty('--sbz-brand-fg', launcherForeground(brandColor))
  }

  const panelMount = document.createElement('div')
  const launcher = document.createElement('button')
  launcher.type = 'button'
  launcher.className = 'sbz-launcher'
  launcher.setAttribute('aria-label', DEFAULT_ARIA_LABEL)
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
    launcher.setAttribute('aria-label', trimmed || DEFAULT_ARIA_LABEL)
  }

  wrap.appendChild(panelMount)
  wrap.appendChild(launcher)
  shadow.appendChild(wrap)
  document.body.appendChild(host)

  let open = false
  let destroyed = false
  let chatLoaded = false
  let loadingPromise: Promise<void> | null = null
  let chatController: SubizaChatController | null = null
  let identifyHandler: ((payload: SubizaIdentifyPayload) => void) | null = null
  let openChangeHandler: ((isOpen: boolean) => void) | null = null
  let configBrand: string | undefined
  let configLabel: string | null = null
  let configRequest = 0
  const pendingIdentifies: SubizaIdentifyPayload[] = []
  const chatUrl = resolveChatModuleUrl(scriptConfig.scriptSrc, apiUrl)

  const applyVisualSettings = () => {
    if (isRtl(settings.locale)) wrap.setAttribute('dir', 'rtl')
    else wrap.removeAttribute('dir')
    // Embedder overrides always win over workspace-driven configuration; when
    // an override is removed, reset explicitly rather than leaking the old color.
    applyBrand(settings.brandColor ?? configBrand ?? '')
    const label = settings.launcherText ?? configLabel
    if (label !== null) applyLauncherLabel(label)
  }

  const setOpen = (next: boolean) => {
    if (destroyed) return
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
    if (destroyed || chatLoaded) return Promise.resolve()
    if (loadingPromise) return loadingPromise

    loadingPromise = import(chatUrl)
      .then((mod: { mountSubizaChat?: (c: SubizaMountContext) => SubizaChatController }) => {
        if (destroyed) return
        chatLoaded = true
        chatController = mod.mountSubizaChat?.(ctx) ?? null
      })
      .catch((err) => {
        loadingPromise = null
        console.error('Subiza chat', err)
      })
    return loadingPromise
  }

  const onLauncherClick = () => setOpen(!open)
  launcher.addEventListener('click', onLauncherClick)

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

  activeCommandHandler = dispatch
  flushWidgetCommands()

  // Public launcher configuration: paints the workspace brand color and the
  // localized call-to-action before the chat bundle or a session ever exists.
  const fetchConfig = () => {
    const requestId = ++configRequest
    fetch(
      `${apiUrl.replace(/\/+$/, '')}/api/v1/widget/config?workspaceId=${encodeURIComponent(workspaceId)}${settings.locale ? `&locale=${encodeURIComponent(settings.locale)}` : ''}`
    )
      .then((res) => (res.ok ? (res.json() as Promise<WidgetConfigPayload>) : null))
      .then((config) => {
        if (!config) throw Error()
        if (destroyed || requestId !== configRequest) return
        configBrand = config.brandColor
        configLabel = config.launcherText ?? config.launcherLabel
        applyVisualSettings()
      })
      .catch(() => {
        // Offline or a stale self-hosted server without /config: degrade to the
        // embedder override or the English default rather than hiding the label.
        if (destroyed || requestId !== configRequest) return
        configLabel ??= 'Chat with us'
        applyVisualSettings()
      })
  }

  const update = (next: SubizaWidgetSettings) => {
    if (destroyed) return
    const previousLocale = settings.locale
    settings = { ...next, workspaceId, apiUrl }
    ctx.settings = settings
    applyVisualSettings()
    if (settings.locale !== previousLocale) fetchConfig()
    chatController?.updateSettings(settings)
  }

  applyVisualSettings()
  fetchConfig()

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
  const warmTimer = returning ? window.setTimeout(() => void ensureChatLoaded(), 1000) : null

  return {
    workspaceId,
    apiUrl,
    update,
    destroy: () => {
      if (destroyed) return
      destroyed = true
      configRequest += 1
      if (warmTimer !== null) window.clearTimeout(warmTimer)
      launcher.removeEventListener('click', onLauncherClick)
      chatController?.destroy()
      if (activeCommandHandler === dispatch) activeCommandHandler = null
      host.remove()
    }
  }
}

/** Mounts the widget or reconfigures the active instance. Exported because ES
 * modules are evaluated once: SDKs can call this again after a remount instead
 * of incorrectly relying on a second script evaluation. */
export function mountWidget(settings?: SubizaWidgetSettings): void {
  if (settings) window.SubizaSettings = { ...settings }
  if (
    activeWidget &&
    settings &&
    (settings.workspaceId !== activeWidget.workspaceId ||
      (settings.apiUrl ?? activeWidget.apiUrl) !== activeWidget.apiUrl)
  ) {
    destroyWidget()
  }
  if (activeWidget) {
    if (settings) activeWidget.update(settings)
    return
  }
  activeWidget = bootstrapWidget()
}

/** Tears down DOM, websocket, timers and listeners while keeping the module's
 * command dispatcher alive so a later mount can replay queued commands. */
export function destroyWidget(): void {
  activeWidget?.destroy()
  activeWidget = null
}

function autoMountWidget(): void {
  mountWidget()
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', autoMountWidget)
} else {
  autoMountWidget()
}

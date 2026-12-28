import { resolveBrandColor } from '@subiza/shared/design-tokens/contrast'
import type { WidgetVisibilityConfig } from '@subiza/shared/widget-visibility'
import { LOADER_CSS } from './styles/loader'
import type {
  SubizaChatController,
  SubizaCommand,
  SubizaIdentifyPayload,
  SubizaMountContext,
  SubizaWidgetSettings,
  WidgetConfigPayload,
  WidgetPosition
} from './types'
import type { VisibilityWatcher } from './visibility'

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

const DEFAULT_ARIA_LABEL = 'Chat'

function isRtl(locale?: string): boolean {
  return Boolean(locale && /^(ar|he|fa|ur)($|[-_])/i.test(locale))
}

// The eager loader uses the compact perceived-brightness check on a normalized
// `#RRGGBB` color rather than the full shared WCAG contrast implementation.
function launcherForeground(hex: string): string {
  const value = Number.parseInt(hex.slice(1), 16)
  return (((value >> 16) & 255) * 299 + ((value >> 8) & 255) * 587 + (value & 255) * 114) / 1000 >
    150
    ? '#181207'
    : '#FFFFFF'
}

function readScriptConfig(): Partial<SubizaWidgetSettings> & { scriptSrc?: string } {
  const script =
    (document.currentScript as HTMLScriptElement | null) ??
    (document.querySelector('script[data-workspace-id]') as HTMLScriptElement | null)
  if (!script) return {}

  const d = script.dataset
  const out: Partial<SubizaWidgetSettings> & { scriptSrc?: string } = {}
  for (const k of [
    'workspaceId',
    'apiUrl',
    'brandColor',
    'locale',
    'userId',
    'userHash',
    'name',
    'email'
  ] as const) {
    if (d[k]) out[k] = d[k]
  }
  if (d.launcherText !== undefined) out.launcherText = d.launcherText
  if (d.position === 'left' || d.position === 'right') out.position = d.position
  if (d.hideLauncher !== undefined) {
    out.hideLauncher = d.hideLauncher !== 'false' && d.hideLauncher !== '0'
  }
  if (script.src) out.scriptSrc = script.src
  return out
}

function resolveModuleUrl(scriptSrc: string | undefined, apiBase: string, file: string): string {
  if (scriptSrc) {
    try {
      return new URL(`./${file}`, scriptSrc).toString()
    } catch {
      // Fallback to apiBase
    }
  }
  return `${apiBase}/widget/${file}`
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

  const makeEl = <K extends keyof HTMLElementTagNameMap>(tag: K) => document.createElement(tag)
  const host = makeEl('div')
  host.id = 'subiza-widget-root'
  const shadow = host.attachShadow({ mode: 'open' })
  applyStylesheet(shadow, LOADER_CSS)

  const wrap = makeEl('div')
  wrap.className = 'sbz-wrap'

  const applyBrand = (color: string) => {
    const brandColor = resolveBrandColor(color)
    wrap.style.setProperty('--sbz-brand', brandColor)
    wrap.style.setProperty('--sbz-brand-fg', launcherForeground(brandColor))
  }

  const panelMount = makeEl('div')
  const launcher = makeEl('button')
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
  let configPosition: WidgetPosition | undefined
  let ruleVisible = true
  let rulesResolved = false
  let imperativeHidden: boolean | null = null
  let visWatcher: VisibilityWatcher | null = null
  let visRequest = 0
  let configRequest = 0
  let warmTimer: ReturnType<typeof setTimeout> | null = null
  const pendingIdentifies: SubizaIdentifyPayload[] = []
  const apiBase = apiUrl.replace(/\/+$/, '')
  const chatUrl = resolveModuleUrl(scriptConfig.scriptSrc, apiBase, 'chat.js')
  const visUrl = resolveModuleUrl(scriptConfig.scriptSrc, apiBase, 'visibility.js')

  // Returning visitors (or identified users) already have a conversation, so
  // warm the chat bundle in the background once the launcher is visible on the
  // current page; hidden pages stay zero-overhead until allowed or opened.
  let returning = Boolean(settings.userId)
  try {
    returning = returning || Boolean(localStorage.getItem(`subiza_anon_${workspaceId}`))
  } catch {
    // Storage blocked (private mode); treat as a first-time visitor.
  }

  const isLauncherHidden = (): boolean =>
    imperativeHidden ?? settings.hideLauncher ?? (!rulesResolved || !ruleVisible)

  const syncLauncher = () => {
    if (destroyed) return
    const hidden = isLauncherHidden()
    launcher.hidden = hidden
    if (!hidden && returning && !chatLoaded && !loadingPromise && warmTimer === null) {
      warmTimer = setTimeout(() => {
        warmTimer = null
        if (!destroyed && !isLauncherHidden()) void ensureChatLoaded()
      }, 1000)
    } else if (hidden && warmTimer !== null) {
      clearTimeout(warmTimer)
      warmTimer = null
    }
  }

  const setRuleVisible = (visible: boolean) => {
    ruleVisible = visible
    rulesResolved = true
    syncLauncher()
  }

  const applyVisibilityRules = (visibility?: WidgetVisibilityConfig) => {
    visRequest += 1
    if (!visibility || visibility.mode === 'all') {
      visWatcher?.destroy()
      visWatcher = null
      setRuleVisible(true)
      return
    }
    if (visWatcher) {
      visWatcher.update(visibility)
      return
    }
    const req = visRequest
    import(visUrl)
      .then(
        (mod: {
          watchWidgetVisibility?: (
            c: WidgetVisibilityConfig,
            cb: (v: boolean) => void
          ) => VisibilityWatcher
        }) => {
          if (destroyed || req !== visRequest) return
          visWatcher = mod.watchWidgetVisibility?.(visibility, setRuleVisible) ?? null
          if (!visWatcher) setRuleVisible(true)
        }
      )
      .catch(() => {
        if (!destroyed && req === visRequest) setRuleVisible(true)
      })
  }

  const applyVisualSettings = () => {
    wrap.dir = isRtl(settings.locale) ? 'rtl' : ''
    wrap.classList.toggle('sbz-left', (settings.position ?? configPosition) === 'left')
    // Embedder overrides always win over workspace-driven configuration; when
    // an override is removed, reset explicitly rather than leaking the old color.
    applyBrand(settings.brandColor ?? configBrand ?? '')
    const label = settings.launcherText ?? configLabel
    if (label !== null) applyLauncherLabel(label)
    syncLauncher()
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
    else if (cmd === 'hide' || cmd === 'show') {
      imperativeHidden = cmd === 'hide'
      syncLauncher()
    } else if (cmd === 'identify' && payload && typeof payload === 'object') {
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

  // Public launcher configuration: paints the workspace brand color, localized
  // call-to-action, and page visibility rules before chat.js ever loads.
  const fetchConfig = () => {
    const requestId = ++configRequest
    fetch(
      `${apiBase}/api/v1/widget/config?workspaceId=${encodeURIComponent(workspaceId)}${settings.locale ? `&locale=${encodeURIComponent(settings.locale)}` : ''}`
    )
      .then((res) => (res.ok ? (res.json() as Promise<WidgetConfigPayload>) : null))
      .then((config) => {
        if (!config) throw Error()
        if (destroyed || requestId !== configRequest) return
        configBrand = config.brandColor
        configLabel = config.launcherText ?? config.launcherLabel
        configPosition = config.position
        applyVisualSettings()
        applyVisibilityRules(config.visibility)
      })
      .catch(() => {
        // Offline or a stale self-hosted server without /config: degrade to the
        // embedder override or the English default rather than hiding the launcher.
        if (destroyed || requestId !== configRequest) return
        configLabel ??= 'Chat with us'
        rulesResolved = true
        applyVisualSettings()
      })
  }

  const update = (next: SubizaWidgetSettings) => {
    if (destroyed) return
    const previousLocale = settings.locale
    if (next.hideLauncher !== settings.hideLauncher) imperativeHidden = null
    settings = { ...next, workspaceId, apiUrl }
    ctx.settings = settings
    if (settings.userId) returning = true
    applyVisualSettings()
    if (settings.locale !== previousLocale) fetchConfig()
    chatController?.updateSettings(settings)
  }

  applyVisualSettings()
  fetchConfig()

  return {
    workspaceId,
    apiUrl,
    update,
    destroy: () => {
      if (destroyed) return
      destroyed = true
      configRequest += 1
      visRequest += 1
      if (warmTimer !== null) clearTimeout(warmTimer)
      visWatcher?.destroy()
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

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => mountWidget())
} else {
  mountWidget()
}

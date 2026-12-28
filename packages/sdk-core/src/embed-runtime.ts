export type SubizaWidgetThemeMode = 'auto' | 'light' | 'dark'
export type SubizaWidgetPosition = 'right' | 'left'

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
  theme?: SubizaWidgetThemeMode | undefined
  position?: SubizaWidgetPosition | undefined
  greeting?: string | undefined
  subtitle?: string | undefined
  quickPrompts?: string[] | undefined
  voiceNotes?: boolean | undefined
  sound?: boolean | undefined
  launcherText?: string | undefined
  /** Overrides workspace page visibility rules to hide or show the floating launcher button. */
  hideLauncher?: boolean | undefined
}

export interface SubizaEmbedOptions extends Omit<SubizaWidgetSettings, 'apiUrl'> {
  apiUrl: string
  onError?: ((error: Error) => void) | undefined
}

export interface SubizaIdentifyInput {
  userId: string
  userHash: string
  name?: string | undefined
  email?: string | undefined
  attributes?: Record<string, unknown> | undefined
}

export type SubizaEmbedUpdate = Partial<Omit<SubizaWidgetSettings, 'workspaceId' | 'apiUrl'>>

export interface SubizaEmbedController {
  update: (settings: SubizaEmbedUpdate) => void
  open: () => void
  close: () => void
  toggle: () => void
  hide: () => void
  show: () => void
  identify: (payload: SubizaIdentifyInput) => void
  destroy: () => void
}

type SubizaCommand = 'open' | 'close' | 'toggle' | 'identify' | 'hide' | 'show'

type SubizaQueueFn = ((cmd: SubizaCommand, payload?: unknown) => void) & {
  q?: Array<[SubizaCommand, unknown]>
}

interface SubizaWindow extends Window {
  SubizaSettings?: SubizaWidgetSettings
  Subiza?: SubizaQueueFn
}

export interface SubizaWidgetModule {
  mountWidget?: (settings: SubizaWidgetSettings) => void
  destroyWidget?: () => void
}

interface EmbedSession {
  id: number
  workspaceId: string
  apiUrl: string
  loaderUrl: string
  settings: SubizaWidgetSettings
  onError: ((error: Error) => void) | undefined
  cancelled: boolean
  module: SubizaWidgetModule | null
}

export interface SubizaEmbedRuntimeState {
  activeSession: EmbedSession | null
  nextSessionId: number
  loaderPromises: Map<string, Promise<SubizaWidgetModule>>
}

export interface SubizaEmbedRuntimeOptions {
  importModule?: ((loaderUrl: string) => Promise<SubizaWidgetModule>) | undefined
  state?: SubizaEmbedRuntimeState | undefined
}

const SHARED_STATE_KEY = '__subizaEmbedRuntimeV1' as const

const UPDATABLE_SETTING_KEYS = [
  'brandColor',
  'locale',
  'userId',
  'userHash',
  'name',
  'email',
  'attributes',
  'theme',
  'position',
  'greeting',
  'subtitle',
  'quickPrompts',
  'voiceNotes',
  'sound',
  'launcherText',
  'hideLauncher'
] as const

function createRuntimeState(): SubizaEmbedRuntimeState {
  return {
    activeSession: null,
    nextSessionId: 1,
    loaderPromises: new Map()
  }
}

function getSharedRuntimeState(): SubizaEmbedRuntimeState {
  const host = globalThis as typeof globalThis & {
    [SHARED_STATE_KEY]?: SubizaEmbedRuntimeState
  }
  host[SHARED_STATE_KEY] ??= createRuntimeState()
  return host[SHARED_STATE_KEY]
}

function getBrowserWindow(): SubizaWindow | null {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null
  return window as SubizaWindow
}

function normalizeApiUrl(apiUrl: string): string {
  return apiUrl.trim().replace(/\/+$/, '')
}

function buildSettings(
  options: SubizaEmbedOptions,
  workspaceId: string,
  apiUrl: string
): SubizaWidgetSettings {
  return {
    workspaceId,
    apiUrl,
    ...(options.brandColor !== undefined ? { brandColor: options.brandColor } : {}),
    ...(options.locale !== undefined ? { locale: options.locale } : {}),
    ...(options.userId !== undefined ? { userId: options.userId } : {}),
    ...(options.userHash !== undefined ? { userHash: options.userHash } : {}),
    ...(options.name !== undefined ? { name: options.name } : {}),
    ...(options.email !== undefined ? { email: options.email } : {}),
    ...(options.attributes !== undefined ? { attributes: options.attributes } : {}),
    ...(options.theme !== undefined ? { theme: options.theme } : {}),
    ...(options.position !== undefined ? { position: options.position } : {}),
    ...(options.greeting !== undefined ? { greeting: options.greeting } : {}),
    ...(options.subtitle !== undefined ? { subtitle: options.subtitle } : {}),
    ...(options.quickPrompts !== undefined ? { quickPrompts: options.quickPrompts } : {}),
    ...(options.voiceNotes !== undefined ? { voiceNotes: options.voiceNotes } : {}),
    ...(options.sound !== undefined ? { sound: options.sound } : {}),
    ...(options.launcherText !== undefined ? { launcherText: options.launcherText } : {}),
    ...(options.hideLauncher !== undefined ? { hideLauncher: options.hideLauncher } : {})
  }
}

function applySettingsPatch(
  current: SubizaWidgetSettings,
  patch: SubizaEmbedUpdate
): SubizaWidgetSettings {
  const next: SubizaWidgetSettings = { ...current }
  for (const key of UPDATABLE_SETTING_KEYS) {
    if (!Object.hasOwn(patch, key)) continue
    const value = patch[key]
    if (value === undefined) delete next[key]
    else (next as unknown as Record<string, unknown>)[key] = value
  }
  return next
}

function reportEmbedError(onError: ((error: Error) => void) | undefined, error: Error): void {
  if (!onError) {
    console.error(error)
    return
  }
  try {
    onError(error)
  } catch (handlerError) {
    console.error(handlerError)
  }
}

function createLoaderError(error: unknown): Error {
  return new Error('[Subiza] Failed to load widget loader', { cause: error })
}

function createOutdatedLoaderError(): Error {
  return new Error('[Subiza] Widget loader is outdated; upgrade the Subiza server')
}

function dispatchWidgetCommand(cmd: SubizaCommand, payload?: unknown): void {
  const win = getBrowserWindow()
  if (!win) return
  if (typeof win.Subiza === 'function') {
    win.Subiza(cmd, payload)
    return
  }
  const queued: SubizaQueueFn = (command, commandPayload) => {
    queued.q = queued.q ?? []
    queued.q.push([command, commandPayload])
  }
  queued.q = [[cmd, payload]]
  win.Subiza = queued
}

function cleanupWithoutLoader(win: SubizaWindow): void {
  document.getElementById('subiza-widget-root')?.remove()
  // Only remove our pre-loader queue stub; loader.js installs a permanent
  // dispatcher that stays valid across mount/destroy cycles.
  if (Array.isArray(win.Subiza?.q)) delete win.Subiza
}

function importWidgetModule(loaderUrl: string): Promise<SubizaWidgetModule> {
  return import(
    /* webpackIgnore: true */ /* @vite-ignore */ loaderUrl
  ) as Promise<SubizaWidgetModule>
}

function createNoopController(): SubizaEmbedController {
  return {
    update: () => undefined,
    open: () => undefined,
    close: () => undefined,
    toggle: () => undefined,
    hide: () => undefined,
    show: () => undefined,
    identify: () => undefined,
    destroy: () => undefined
  }
}

export function createSubizaEmbedRuntime(runtimeOptions: SubizaEmbedRuntimeOptions = {}): {
  mountSubizaWidget: (options: SubizaEmbedOptions) => SubizaEmbedController
} {
  const importModule = runtimeOptions.importModule ?? importWidgetModule
  const state = runtimeOptions.state ?? getSharedRuntimeState()

  function loadWidgetModule(loaderUrl: string): Promise<SubizaWidgetModule> {
    const cached = state.loaderPromises.get(loaderUrl)
    if (cached) return cached
    // The remote loader is a versioned server artifact rather than an npm dependency.
    // Cache failures only for the current attempt so a later mount can recover after
    // a network or offline-server failure without requiring a page reload.
    let promise: Promise<SubizaWidgetModule>
    try {
      promise = Promise.resolve(importModule(loaderUrl))
    } catch (error) {
      promise = Promise.reject(error)
    }
    promise = promise.catch((error) => {
      state.loaderPromises.delete(loaderUrl)
      throw error
    })
    state.loaderPromises.set(loaderUrl, promise)
    return promise
  }

  function callDestroyWidget(session: EmbedSession, widgetModule: SubizaWidgetModule | null): void {
    const win = getBrowserWindow()
    if (!win) return
    try {
      if (typeof widgetModule?.destroyWidget === 'function') widgetModule.destroyWidget()
      else cleanupWithoutLoader(win)
    } catch (error) {
      reportEmbedError(
        session.onError,
        error instanceof Error ? error : new Error('[Subiza] Failed to destroy widget')
      )
    }
  }

  function destroySession(
    session: EmbedSession,
    { preserveSettings = false }: { preserveSettings?: boolean } = {}
  ): void {
    if (!session.cancelled) {
      session.cancelled = true
      callDestroyWidget(session, session.module)
    }
    if (state.activeSession === session) state.activeSession = null
    if (!preserveSettings) {
      const win = getBrowserWindow()
      if (win) delete win.SubizaSettings
    }
  }

  function undoOrphanedMount(session: EmbedSession, widgetModule: SubizaWidgetModule): void {
    // Module evaluation can auto-mount before the dynamic-import promise resolves. If
    // this session was cancelled while loading, undo only that orphaned mount; never
    // tear down a newer session that happens to reuse the same loader URL.
    if (state.activeSession && state.activeSession.loaderUrl === session.loaderUrl) return
    callDestroyWidget(session, widgetModule)
  }

  function mountLoadedModule(session: EmbedSession, widgetModule: SubizaWidgetModule): void {
    session.module = widgetModule
    if (session.cancelled) {
      undoOrphanedMount(session, widgetModule)
      return
    }
    if (state.activeSession !== session) return
    if (typeof widgetModule.mountWidget === 'function') {
      try {
        widgetModule.mountWidget(session.settings)
      } catch (error) {
        reportEmbedError(
          session.onError,
          error instanceof Error ? error : new Error('[Subiza] Failed to mount widget')
        )
      }
      return
    }
    if (!document.getElementById('subiza-widget-root')) {
      reportEmbedError(session.onError, createOutdatedLoaderError())
    }
  }

  function updateSessionSettings(session: EmbedSession, settings: SubizaWidgetSettings): void {
    session.settings = settings
    const win = getBrowserWindow()
    if (!win) return
    win.SubizaSettings = { ...settings }
    if (!session.module || typeof session.module.mountWidget !== 'function') return
    try {
      session.module.mountWidget(session.settings)
    } catch (error) {
      reportEmbedError(
        session.onError,
        error instanceof Error ? error : new Error('[Subiza] Failed to update widget')
      )
    }
  }

  function createController(session: EmbedSession): SubizaEmbedController {
    let handleDestroyed = false

    function isUsable(): boolean {
      return !handleDestroyed && !session.cancelled
    }

    return {
      update(settings) {
        if (!isUsable()) return
        updateSessionSettings(session, applySettingsPatch(session.settings, settings))
      },
      open() {
        if (isUsable()) dispatchWidgetCommand('open')
      },
      close() {
        if (isUsable()) dispatchWidgetCommand('close')
      },
      toggle() {
        if (isUsable()) dispatchWidgetCommand('toggle')
      },
      hide() {
        if (isUsable()) dispatchWidgetCommand('hide')
      },
      show() {
        if (isUsable()) dispatchWidgetCommand('show')
      },
      identify(payload) {
        if (!isUsable()) return
        session.settings = {
          ...session.settings,
          userId: payload.userId,
          userHash: payload.userHash,
          ...(payload.name ? { name: payload.name } : {}),
          ...(payload.email ? { email: payload.email } : {}),
          ...(payload.attributes ? { attributes: payload.attributes } : {})
        }
        const win = getBrowserWindow()
        if (win) win.SubizaSettings = { ...session.settings }
        dispatchWidgetCommand('identify', payload)
      },
      destroy() {
        if (handleDestroyed) return
        handleDestroyed = true
        destroySession(session)
      }
    }
  }

  function mountSubizaWidget(options: SubizaEmbedOptions): SubizaEmbedController {
    const win = getBrowserWindow()
    if (!win) return createNoopController()

    const workspaceId = options.workspaceId.trim()
    const apiUrl = normalizeApiUrl(options.apiUrl)
    if (!workspaceId || !apiUrl) {
      reportEmbedError(
        options.onError,
        new Error('[Subiza] mountSubizaWidget requires workspaceId and apiUrl')
      )
      return createNoopController()
    }

    const settings = buildSettings(options, workspaceId, apiUrl)
    const active = state.activeSession
    if (active && active.workspaceId === workspaceId && active.apiUrl === apiUrl) {
      active.onError = options.onError
      updateSessionSettings(active, settings)
      return createController(active)
    }
    if (active) destroySession(active, { preserveSettings: true })

    const loaderUrl = `${apiUrl}/widget/loader.js`
    const session: EmbedSession = {
      id: state.nextSessionId++,
      workspaceId,
      apiUrl,
      loaderUrl,
      settings,
      onError: options.onError,
      cancelled: false,
      module: null
    }
    state.activeSession = session
    win.SubizaSettings = { ...settings }

    void loadWidgetModule(loaderUrl)
      .then((widgetModule) => mountLoadedModule(session, widgetModule))
      .catch((error) => {
        if (!session.cancelled) reportEmbedError(session.onError, createLoaderError(error))
      })

    return createController(session)
  }

  return { mountSubizaWidget }
}

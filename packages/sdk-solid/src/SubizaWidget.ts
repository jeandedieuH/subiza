import {
  mountSubizaWidget,
  type SubizaEmbedController,
  type SubizaEmbedOptions,
  type SubizaEmbedUpdate,
  type SubizaIdentifyInput,
  type SubizaWidgetPosition,
  type SubizaWidgetThemeMode
} from '@subiza/core/embed'
import {
  createContext,
  createEffect,
  type JSX,
  onCleanup,
  type ParentProps,
  untrack,
  useContext
} from 'solid-js'

export interface SubizaWidgetProps {
  workspaceId: string
  apiUrl: string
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
  hideLauncher?: boolean | undefined
}

export interface SubizaContextValue {
  open: () => void
  close: () => void
  toggle: () => void
  hide: () => void
  show: () => void
  identify: (payload: SubizaIdentifyInput) => void
}

const SubizaContext = createContext<SubizaContextValue | null>(null)

function buildEmbedOptions(props: SubizaWidgetProps): SubizaEmbedOptions {
  return {
    workspaceId: props.workspaceId,
    apiUrl: props.apiUrl,
    brandColor: props.brandColor,
    locale: props.locale,
    userId: props.userId,
    userHash: props.userHash,
    name: props.name,
    email: props.email,
    attributes: props.attributes,
    theme: props.theme,
    position: props.position,
    greeting: props.greeting,
    subtitle: props.subtitle,
    quickPrompts: props.quickPrompts,
    voiceNotes: props.voiceNotes,
    sound: props.sound,
    launcherText: props.launcherText,
    hideLauncher: props.hideLauncher
  }
}

function buildEmbedUpdate(props: SubizaWidgetProps): SubizaEmbedUpdate {
  return {
    brandColor: props.brandColor,
    locale: props.locale,
    userId: props.userId,
    userHash: props.userHash,
    name: props.name,
    email: props.email,
    attributes: props.attributes,
    theme: props.theme,
    position: props.position,
    greeting: props.greeting,
    subtitle: props.subtitle,
    quickPrompts: props.quickPrompts,
    voiceNotes: props.voiceNotes,
    sound: props.sound,
    launcherText: props.launcherText,
    hideLauncher: props.hideLauncher
  }
}

function identifyKey(props: SubizaWidgetProps): string {
  return `${props.workspaceId}:${props.userId ?? ''}:${props.userHash ?? ''}:${props.name ?? ''}:${props.email ?? ''}:${JSON.stringify(props.attributes ?? {})}`
}

/**
 * Headless lifecycle wrapper around the hosted widget embed — renders its
 * children without adding markup, exactly like the React/Vue/Svelte SDKs.
 *
 * Written in plain TypeScript with no JSX on purpose: the component produces no
 * DOM of its own (the widget mounts into `document.body` through the loader),
 * so the published artifact needs no Solid-specific compilation and consumers'
 * bundlers treat it like any other library code.
 *
 * SSR-safe: `createEffect` never runs on the server, so the embed only ever
 * mounts in the browser.
 */
export function SubizaWidget(props: ParentProps<SubizaWidgetProps>): JSX.Element {
  let controller: SubizaEmbedController | null = null
  let lastIdentifyKey: string | null = null

  function identifyFromProps(target: SubizaEmbedController | null): void {
    if (!props.userId || !props.userHash) {
      lastIdentifyKey = null
      return
    }
    const key = identifyKey(props)
    if (lastIdentifyKey === key) return
    lastIdentifyKey = key
    target?.identify({
      userId: props.userId,
      userHash: props.userHash,
      name: props.name,
      email: props.email,
      attributes: props.attributes
    })
  }

  // Mount lifecycle: keyed ONLY on workspaceId/apiUrl. The hosted loader has
  // one visible widget per page, so identity-level changes replace the whole
  // lifecycle session rather than patching settings — same as the Vue SDK.
  // The initial effect run doubles as `onMount`, and Solid's per-effect
  // `onCleanup` gives us exact teardown ordering on re-runs and disposal.
  createEffect(() => {
    const workspaceId = props.workspaceId
    const apiUrl = props.apiUrl
    if (!workspaceId || !apiUrl) return

    // Untracked: the other props must not trigger a remount — they are
    // delivered through `update()` by the effect below instead.
    const mounted = untrack(() => {
      const instance = mountSubizaWidget(buildEmbedOptions(props))
      lastIdentifyKey = null
      identifyFromProps(instance)
      return instance
    })
    controller = mounted

    onCleanup(() => {
      mounted.destroy()
      if (controller === mounted) controller = null
      lastIdentifyKey = null
    })
  })

  // Settings updates: every updatable prop is tracked, but the initial run is
  // skipped because mount already consumed fresh props. Reads must happen
  // before the skip check so tracking registers regardless.
  let initialUpdate = true
  createEffect(() => {
    const update = buildEmbedUpdate(props)
    if (initialUpdate) {
      initialUpdate = false
      return
    }
    controller?.update(update)
  })

  // Identify on identity changes without remounting. Dedupe by payload key
  // makes the initial run a no-op (mount already identified), so no skip
  // logic is needed here.
  createEffect(() => {
    identifyFromProps(controller)
  })

  // Controls delegate through the indirection so they always hit the current
  // controller even across remounts.
  const controls: SubizaContextValue = {
    open: () => controller?.open(),
    close: () => controller?.close(),
    toggle: () => controller?.toggle(),
    hide: () => controller?.hide(),
    show: () => controller?.show(),
    identify: (payload) => controller?.identify(payload)
  }

  // Invoking the provider as a plain function is exactly what Solid's JSX
  // compilation lowers `<Context.Provider>` into; the lazy children getter
  // keeps descendant evaluation inside the provider's owner so `useSubiza`
  // resolves for consumers.
  return SubizaContext.Provider({
    value: controls,
    get children() {
      return props.children
    }
  })
}

export function useSubiza(): SubizaContextValue {
  const context = useContext(SubizaContext)
  if (!context) throw new Error('useSubiza must be used within a SubizaWidget')
  return context
}

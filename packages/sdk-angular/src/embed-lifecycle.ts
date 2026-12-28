import {
  mountSubizaWidget,
  type SubizaEmbedController,
  type SubizaEmbedOptions,
  type SubizaEmbedUpdate,
  type SubizaIdentifyInput,
  type SubizaWidgetPosition,
  type SubizaWidgetThemeMode
} from '@subiza/core/embed'

/**
 * All embed-facing inputs the Angular wrapper accepts. Mirrors the prop
 * surface of the React/Vue/Svelte/Solid SDKs exactly — the wire contract with
 * the hosted widget is shared across every framework.
 */
export interface SubizaEmbedInputs {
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

/**
 * Framework-agnostic lifecycle state machine behind the Angular component.
 *
 * Kept free of Angular imports on purpose: the reactive wiring (signal inputs,
 * effects) is the thin adapter's job, while every behavioral rule — remount
 * only on workspaceId/apiUrl changes, update forwarding, identify dedupe,
 * teardown ordering — lives here where `bun:test` can verify it without
 * Angular's TestBed. The same rules govern the React/Vue/Svelte/Solid
 * wrappers, which implement them inline.
 */
export class SubizaEmbedLifecycle {
  private controller: SubizaEmbedController | null = null
  private lastIdentifyKey: string | null = null

  /** Currently mounted controller, exposed for control delegation. */
  get active(): SubizaEmbedController | null {
    return this.controller
  }

  /**
   * Mounts a fresh embed session, destroying any previous one. Callers decide
   * when identity-level inputs changed — this method always replaces.
   */
  mount(inputs: SubizaEmbedInputs): void {
    this.controller?.destroy()
    this.controller = mountSubizaWidget(buildEmbedOptions(inputs))
    this.lastIdentifyKey = null
    this.syncIdentify(inputs)
  }

  /** Forwards updatable settings to the live widget. No-op before mount. */
  syncUpdate(inputs: SubizaEmbedUpdate | SubizaEmbedInputs): void {
    this.controller?.update(buildEmbedUpdate(inputs))
  }

  /**
   * Identifies the visitor when both credentials are present, deduplicated per
   * distinct payload so reactive re-runs never re-identify unchanged users.
   */
  syncIdentify(inputs: SubizaEmbedInputs): void {
    if (!inputs.userId || !inputs.userHash) {
      this.lastIdentifyKey = null
      return
    }
    const key = identifyKey(inputs)
    if (this.lastIdentifyKey === key) return
    this.lastIdentifyKey = key
    this.controller?.identify({
      userId: inputs.userId,
      userHash: inputs.userHash,
      name: inputs.name,
      email: inputs.email,
      attributes: inputs.attributes
    })
  }

  identify(payload: SubizaIdentifyInput): void {
    this.controller?.identify(payload)
  }

  open(): void {
    this.controller?.open()
  }

  close(): void {
    this.controller?.close()
  }

  toggle(): void {
    this.controller?.toggle()
  }

  hide(): void {
    this.controller?.hide()
  }

  show(): void {
    this.controller?.show()
  }

  /** Tears the session down. Idempotent — safe on double-destroy. */
  destroy(): void {
    this.controller?.destroy()
    this.controller = null
    this.lastIdentifyKey = null
  }
}

export function buildEmbedOptions(inputs: SubizaEmbedInputs): SubizaEmbedOptions {
  return {
    workspaceId: inputs.workspaceId,
    apiUrl: inputs.apiUrl,
    brandColor: inputs.brandColor,
    locale: inputs.locale,
    userId: inputs.userId,
    userHash: inputs.userHash,
    name: inputs.name,
    email: inputs.email,
    attributes: inputs.attributes,
    theme: inputs.theme,
    position: inputs.position,
    greeting: inputs.greeting,
    subtitle: inputs.subtitle,
    quickPrompts: inputs.quickPrompts,
    voiceNotes: inputs.voiceNotes,
    sound: inputs.sound,
    launcherText: inputs.launcherText,
    hideLauncher: inputs.hideLauncher
  }
}

export function buildEmbedUpdate(inputs: SubizaEmbedUpdate | SubizaEmbedInputs): SubizaEmbedUpdate {
  return {
    brandColor: inputs.brandColor,
    locale: inputs.locale,
    userId: inputs.userId,
    userHash: inputs.userHash,
    name: inputs.name,
    email: inputs.email,
    attributes: inputs.attributes,
    theme: inputs.theme,
    position: inputs.position,
    greeting: inputs.greeting,
    subtitle: inputs.subtitle,
    quickPrompts: inputs.quickPrompts,
    voiceNotes: inputs.voiceNotes,
    sound: inputs.sound,
    launcherText: inputs.launcherText,
    hideLauncher: inputs.hideLauncher
  }
}

export function identifyKey(inputs: SubizaEmbedInputs): string {
  return `${inputs.workspaceId}:${inputs.userId ?? ''}:${inputs.userHash ?? ''}:${inputs.name ?? ''}:${inputs.email ?? ''}:${JSON.stringify(inputs.attributes ?? {})}`
}

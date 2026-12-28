import { Component, effect, forwardRef, InjectionToken, input, untracked } from '@angular/core'
import type { SubizaEmbedUpdate, SubizaIdentifyInput } from '@subiza/core/embed'
import { type SubizaEmbedInputs, SubizaEmbedLifecycle } from './embed-lifecycle'

/**
 * Narrow control surface descendants receive through DI — the Angular
 * equivalent of `useSubiza()` in the other framework SDKs.
 */
export interface SubizaControls {
  open: () => void
  close: () => void
  toggle: () => void
  hide: () => void
  show: () => void
  identify: (payload: SubizaIdentifyInput) => void
}

/** Injection token resolved to the nearest ancestor `SubizaWidget`'s controls. */
export const SUBIZA_CONTROLS = new InjectionToken<SubizaControls>('SUBIZA_CONTROLS')

/**
 * Headless lifecycle wrapper around the hosted widget embed — projects its
 * content without adding visible markup, exactly like the React/Vue/Svelte/
 * Solid SDKs. All behavioral rules (remount keys, update forwarding, identify
 * dedupe, teardown) live in `SubizaEmbedLifecycle`; this class is only the
 * reactive adapter from signal inputs to that state machine.
 *
 * SSR-safe: `mountSubizaWidget` no-ops when `window` is unavailable, so
 * rendering this component during Angular SSR never touches browser APIs.
 */
@Component({
  selector: 'subiza-widget',
  standalone: true,
  template: '<ng-content />',
  providers: [{ provide: SUBIZA_CONTROLS, useExisting: forwardRef(() => SubizaWidget) }]
})
export class SubizaWidget implements SubizaControls {
  readonly workspaceId = input.required<string>()
  readonly apiUrl = input.required<string>()
  readonly brandColor = input<string>()
  readonly locale = input<string>()
  readonly userId = input<string>()
  readonly userHash = input<string>()
  readonly name = input<string>()
  readonly email = input<string>()
  readonly attributes = input<Record<string, unknown>>()
  readonly theme = input<'auto' | 'light' | 'dark'>()
  readonly position = input<'right' | 'left'>()
  readonly greeting = input<string>()
  readonly subtitle = input<string>()
  readonly quickPrompts = input<string[]>()
  readonly voiceNotes = input<boolean>()
  readonly sound = input<boolean>()
  readonly launcherText = input<string>()
  readonly hideLauncher = input<boolean>()

  private readonly lifecycle = new SubizaEmbedLifecycle()

  constructor() {
    // Mount lifecycle: keyed ONLY on workspaceId/apiUrl (tracked); every other
    // input is read untracked so it can't trigger a remount. The hosted loader
    // supports one visible widget per page, so identity-level changes replace
    // the whole session. The effect's cleanup gives exact teardown ordering
    // both on re-runs and when the component is destroyed.
    effect((onCleanup) => {
      const workspaceId = this.workspaceId()
      const apiUrl = this.apiUrl()
      if (!workspaceId || !apiUrl) return
      untracked(() => this.lifecycle.mount(this.readAllInputs()))
      onCleanup(() => this.lifecycle.destroy())
    })

    // Settings updates: every updatable input is tracked, but the initial run
    // is skipped because mount already consumed fresh values. Reads happen
    // before the skip check so tracking registers regardless.
    let initialUpdate = true
    effect(() => {
      const inputs = this.readUpdatableInputs()
      if (initialUpdate) {
        initialUpdate = false
        return
      }
      this.lifecycle.syncUpdate(inputs)
    })

    // Identify on identity changes without remounting. Dedupe inside the
    // lifecycle makes the initial run a no-op, so no skip logic is needed.
    effect(() => {
      this.lifecycle.syncIdentify(this.readIdentityInputs())
    })
  }

  // --- SubizaControls: delegate through the lifecycle so consumers always
  // hit the current controller even across remounts. ---
  open(): void {
    this.lifecycle.open()
  }

  close(): void {
    this.lifecycle.close()
  }

  toggle(): void {
    this.lifecycle.toggle()
  }

  hide(): void {
    this.lifecycle.hide()
  }

  show(): void {
    this.lifecycle.show()
  }

  identify(payload: SubizaIdentifyInput): void {
    this.lifecycle.identify(payload)
  }

  private readIdentityInputs(): SubizaEmbedInputs {
    return {
      workspaceId: this.workspaceId(),
      apiUrl: this.apiUrl(),
      userId: this.userId(),
      userHash: this.userHash(),
      name: this.name(),
      email: this.email(),
      attributes: this.attributes()
    }
  }

  private readUpdatableInputs(): SubizaEmbedUpdate {
    return {
      brandColor: this.brandColor(),
      locale: this.locale(),
      userId: this.userId(),
      userHash: this.userHash(),
      name: this.name(),
      email: this.email(),
      attributes: this.attributes(),
      theme: this.theme(),
      position: this.position(),
      greeting: this.greeting(),
      subtitle: this.subtitle(),
      quickPrompts: this.quickPrompts(),
      voiceNotes: this.voiceNotes(),
      sound: this.sound(),
      launcherText: this.launcherText(),
      hideLauncher: this.hideLauncher()
    }
  }

  private readAllInputs(): SubizaEmbedInputs {
    return {
      workspaceId: this.workspaceId(),
      apiUrl: this.apiUrl(),
      ...this.readUpdatableInputs()
    }
  }
}

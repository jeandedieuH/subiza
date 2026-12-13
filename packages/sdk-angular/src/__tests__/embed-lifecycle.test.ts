import { beforeAll, beforeEach, describe, expect, it, mock } from 'bun:test'
import type { SubizaEmbedOptions, SubizaEmbedUpdate, SubizaIdentifyInput } from '@subiza/core/embed'

interface MockController {
  updates: SubizaEmbedUpdate[]
  identifies: SubizaIdentifyInput[]
  events: string[]
  destroyed: boolean
  update: (settings: SubizaEmbedUpdate) => void
  open: () => void
  close: () => void
  toggle: () => void
  identify: (payload: SubizaIdentifyInput) => void
  destroy: () => void
}

const mountedOptions: SubizaEmbedOptions[] = []
const controllers: MockController[] = []

void mock.module('@subiza/core/embed', () => ({
  mountSubizaWidget: (options: SubizaEmbedOptions) => {
    mountedOptions.push({ ...options })
    const controller: MockController = {
      updates: [],
      identifies: [],
      events: [],
      destroyed: false,
      update(settings) {
        this.updates.push({ ...settings })
      },
      open() {
        this.events.push('open')
      },
      close() {
        this.events.push('close')
      },
      toggle() {
        this.events.push('toggle')
      },
      identify(payload) {
        this.identifies.push({ ...payload })
      },
      destroy() {
        this.destroyed = true
      }
    }
    controllers.push(controller)
    return controller
  }
}))

let SubizaEmbedLifecycle: typeof import('../embed-lifecycle').SubizaEmbedLifecycle
type SubizaEmbedInputs = import('../embed-lifecycle').SubizaEmbedInputs

beforeAll(async () => {
  const module = await import('../embed-lifecycle')
  SubizaEmbedLifecycle = module.SubizaEmbedLifecycle
})

beforeEach(() => {
  mountedOptions.length = 0
  controllers.length = 0
})

function inputs(overrides: Partial<SubizaEmbedInputs> = {}): SubizaEmbedInputs {
  return { workspaceId: 'ws_1', apiUrl: 'https://api.example', ...overrides }
}

describe('SubizaEmbedLifecycle', () => {
  it('mounts the shared embed runtime with the full input surface', () => {
    const lifecycle = new SubizaEmbedLifecycle()
    lifecycle.mount(
      inputs({
        brandColor: '#112233',
        locale: 'rw',
        launcherText: 'Chat',
        theme: 'dark',
        quickPrompts: ['Hi']
      })
    )

    expect(mountedOptions[0]).toMatchObject({
      workspaceId: 'ws_1',
      apiUrl: 'https://api.example',
      brandColor: '#112233',
      locale: 'rw',
      launcherText: 'Chat',
      theme: 'dark',
      quickPrompts: ['Hi']
    })
    lifecycle.destroy()
  })

  it('remount destroys the previous controller before replacing it', () => {
    const lifecycle = new SubizaEmbedLifecycle()
    lifecycle.mount(inputs())
    lifecycle.mount(inputs({ workspaceId: 'ws_2' }))

    expect(controllers).toHaveLength(2)
    expect(controllers[0]?.destroyed).toBe(true)
    expect(mountedOptions[1]).toMatchObject({ workspaceId: 'ws_2' })
    lifecycle.destroy()
  })

  it('forwards updates to the live controller including cleared props', () => {
    const lifecycle = new SubizaEmbedLifecycle()
    lifecycle.mount(inputs({ brandColor: '#112233' }))
    lifecycle.syncUpdate(inputs({ brandColor: undefined, locale: 'fr' }))

    const latest = controllers[0]?.updates.at(-1)
    expect(latest).toMatchObject({ locale: 'fr' })
    expect(latest && 'brandColor' in latest).toBe(true)
    expect(latest?.brandColor).toBeUndefined()
    lifecycle.destroy()
  })

  it('syncUpdate is a no-op before mount', () => {
    const lifecycle = new SubizaEmbedLifecycle()
    expect(() => lifecycle.syncUpdate(inputs())).not.toThrow()
  })

  it('identifies verified users once per distinct identity payload', () => {
    const lifecycle = new SubizaEmbedLifecycle()
    const base = inputs({ userId: 'u_1', userHash: 'hash', email: 'user@example.com' })
    lifecycle.mount(base)

    expect(controllers[0]?.identifies).toHaveLength(1)
    expect(controllers[0]?.identifies[0]).toMatchObject({
      userId: 'u_1',
      userHash: 'hash',
      email: 'user@example.com'
    })

    // Same payload re-synced (reactive frameworks re-run effects): no re-identify.
    lifecycle.syncIdentify(base)
    expect(controllers[0]?.identifies).toHaveLength(1)

    lifecycle.syncIdentify(inputs({ userId: 'u_1', userHash: 'hash', email: 'new@example.com' }))
    expect(controllers[0]?.identifies).toHaveLength(2)
    expect(controllers[0]?.identifies[1]).toMatchObject({ email: 'new@example.com' })

    // Logout clears credentials; re-login with the same payload re-identifies.
    lifecycle.syncIdentify(inputs())
    lifecycle.syncIdentify(inputs({ userId: 'u_1', userHash: 'hash', email: 'new@example.com' }))
    expect(controllers[0]?.identifies).toHaveLength(3)
    lifecycle.destroy()
  })

  it('does not identify when credentials are incomplete', () => {
    const lifecycle = new SubizaEmbedLifecycle()
    lifecycle.mount(inputs({ userId: 'u_1' }))
    expect(controllers[0]?.identifies).toHaveLength(0)

    lifecycle.syncIdentify(inputs({ userHash: 'hash-only' }))
    expect(controllers[0]?.identifies).toHaveLength(0)
    lifecycle.destroy()
  })

  it('re-identifies after a remount even with an unchanged payload', () => {
    const lifecycle = new SubizaEmbedLifecycle()
    const base = inputs({ userId: 'u_1', userHash: 'hash' })
    lifecycle.mount(base)
    lifecycle.mount(inputs({ workspaceId: 'ws_2', userId: 'u_1', userHash: 'hash' }))

    // The remount resets dedupe state: the fresh widget must learn the identity.
    expect(controllers[1]?.identifies).toHaveLength(1)
    lifecycle.destroy()
  })

  it('delegates controls to the current controller across remounts', () => {
    const lifecycle = new SubizaEmbedLifecycle()
    lifecycle.mount(inputs())

    lifecycle.open()
    lifecycle.close()
    lifecycle.toggle()
    lifecycle.identify({ userId: 'u_2', userHash: 'hash-2' })
    expect(controllers[0]?.events).toEqual(['open', 'close', 'toggle'])
    expect(controllers[0]?.identifies.at(-1)).toMatchObject({ userId: 'u_2' })

    lifecycle.mount(inputs({ workspaceId: 'ws_2' }))
    lifecycle.open()
    expect(controllers[0]?.events).toHaveLength(3) // unchanged — old controller
    expect(controllers[1]?.events).toEqual(['open'])
    lifecycle.destroy()
  })

  it('destroy tears down the controller and is idempotent', () => {
    const lifecycle = new SubizaEmbedLifecycle()
    lifecycle.mount(inputs())
    lifecycle.destroy()
    expect(controllers[0]?.destroyed).toBe(true)
    expect(lifecycle.active).toBeNull()
    expect(() => lifecycle.destroy()).not.toThrow()
    // Controls after destroy are silent no-ops, matching the other SDKs.
    expect(() => lifecycle.open()).not.toThrow()
  })
})

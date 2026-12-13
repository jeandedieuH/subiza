import './test-dom'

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

let SubizaWidget: typeof import('../SubizaWidget').SubizaWidget
let useSubiza: typeof import('../SubizaWidget').useSubiza
type SubizaWidgetProps = import('../SubizaWidget').SubizaWidgetProps
type SetProps = (partial: Partial<SubizaWidgetProps>) => void

beforeAll(async () => {
  const module = await import('../SubizaWidget')
  SubizaWidget = module.SubizaWidget
  useSubiza = module.useSubiza
})

beforeEach(() => {
  mountedOptions.length = 0
  controllers.length = 0
  document.body.replaceChildren()
})

interface MountedWidget {
  setProps: SetProps
  unmount: () => void
}

// Solid effects triggered by store writes run synchronously, but a flushed
// microtask keeps the tests robust across scheduling nuances (transitions,
// batched effects inside render disposal).
async function flushSolid(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

/**
 * Mounts the widget with per-key signal-backed getter props — exactly what
 * Solid's JSX compilation emits in a real app (`get brandColor() { return
 * brandColorSignal() }`). A store object is NOT used: store reconciliation
 * merges rather than deletes, which would make "cleared prop" assertions
 * unfaithful.
 */
async function mountWidget(initialProps: SubizaWidgetProps): Promise<MountedWidget> {
  const { createSignal } = await import('solid-js')
  const { render } = await import('solid-js/web')
  const host = document.createElement('div')
  document.body.appendChild(host)

  type Slot = [() => unknown, (value: unknown) => void]
  const slots = new Map<string, Slot>()
  const values: Record<string, unknown> = { ...initialProps }
  function slot(key: string): Slot {
    let entry = slots.get(key)
    if (!entry) {
      const [get, set] = createSignal(values[key])
      entry = [get, (value: unknown) => set(() => value)]
      slots.set(key, entry)
    }
    return entry
  }
  const props = new Proxy(
    {},
    {
      get: (_, key: string) => slot(key)[0]()
    }
  ) as SubizaWidgetProps

  const dispose = render(() => SubizaWidget(props), host)
  await flushSolid()
  return {
    setProps: (partial) => {
      for (const [key, value] of Object.entries(partial)) {
        values[key] = value
        slot(key)[1](value)
      }
    },
    unmount: () => {
      dispose()
      host.remove()
    }
  }
}

describe('@subiza/solid SubizaWidget', () => {
  it('mounts the shared embed runtime with component props and destroys on unmount', async () => {
    const mounted = await mountWidget({
      workspaceId: 'ws_1',
      apiUrl: 'https://api.example/',
      brandColor: '#112233',
      locale: 'rw',
      launcherText: 'Chat'
    })

    expect(mountedOptions[0]).toMatchObject({
      workspaceId: 'ws_1',
      apiUrl: 'https://api.example/',
      brandColor: '#112233',
      locale: 'rw',
      launcherText: 'Chat'
    })
    expect(mountedOptions[0]?.voiceNotes).toBeUndefined()
    expect(mountedOptions[0]?.sound).toBeUndefined()

    mounted.unmount()
    expect(controllers[0]?.destroyed).toBe(true)
  })

  it('updates the active controller when reactive props change and removes cleared props', async () => {
    const mounted = await mountWidget({
      workspaceId: 'ws_1',
      apiUrl: 'https://api.example',
      brandColor: '#112233'
    })

    mounted.setProps({ brandColor: undefined, locale: 'fr' })
    await flushSolid()

    const latest = controllers[0]?.updates.at(-1)
    expect(latest).toMatchObject({ locale: 'fr' })
    expect(latest && 'brandColor' in latest).toBe(true)
    expect(latest?.brandColor).toBeUndefined()

    mounted.unmount()
  })

  it('does not remount when only updatable props change', async () => {
    const mounted = await mountWidget({
      workspaceId: 'ws_1',
      apiUrl: 'https://api.example'
    })

    mounted.setProps({ brandColor: '#445566', locale: 'fr' })
    await flushSolid()

    expect(controllers).toHaveLength(1)
    expect(mountedOptions).toHaveLength(1)

    mounted.unmount()
  })

  it('remounts when workspaceId or apiUrl changes', async () => {
    const mounted = await mountWidget({
      workspaceId: 'ws_1',
      apiUrl: 'https://api.example'
    })

    mounted.setProps({ workspaceId: 'ws_2' })
    await flushSolid()

    expect(controllers).toHaveLength(2)
    expect(controllers[0]?.destroyed).toBe(true)
    expect(mountedOptions[1]).toMatchObject({ workspaceId: 'ws_2' })

    mounted.unmount()
  })

  it('identifies verified users once per distinct identity payload', async () => {
    const mounted = await mountWidget({
      workspaceId: 'ws_1',
      apiUrl: 'https://api.example',
      userId: 'u_1',
      userHash: 'hash',
      email: 'user@example.com'
    })

    expect(controllers[0]?.identifies).toHaveLength(1)
    expect(controllers[0]?.identifies[0]).toMatchObject({
      userId: 'u_1',
      userHash: 'hash',
      email: 'user@example.com'
    })

    mounted.setProps({ email: 'changed@example.com' })
    await flushSolid()
    expect(controllers[0]?.identifies).toHaveLength(2)
    expect(controllers[0]?.identifies[1]).toMatchObject({ email: 'changed@example.com' })

    mounted.setProps({ userId: undefined, userHash: undefined })
    await flushSolid()
    mounted.setProps({ userId: 'u_1', userHash: 'hash' })
    await flushSolid()
    expect(controllers[0]?.identifies).toHaveLength(3)

    mounted.unmount()
  })

  it('exposes stable widget controls through useSubiza', async () => {
    const { render } = await import('solid-js/web')
    const captured: { api: ReturnType<typeof useSubiza> | null } = { api: null }

    // A descendant component consuming the context — invoked lazily through
    // the children getter, exactly as compiled JSX would evaluate it.
    function Capture() {
      captured.api = useSubiza()
      return null
    }

    const host = document.createElement('div')
    document.body.appendChild(host)
    const dispose = render(
      () =>
        SubizaWidget({
          workspaceId: 'ws_1',
          apiUrl: 'https://api.example',
          get children() {
            return Capture()
          }
        }),
      host
    )
    await flushSolid()

    expect(captured.api).not.toBeNull()
    captured.api?.open()
    captured.api?.close()
    captured.api?.toggle()
    captured.api?.identify({ userId: 'u_2', userHash: 'hash-2' })

    expect(controllers[0]?.events).toEqual(['open', 'close', 'toggle'])
    expect(controllers[0]?.identifies.at(-1)).toMatchObject({ userId: 'u_2' })

    dispose()
    host.remove()
  })

  it('useSubiza throws outside a SubizaWidget tree', async () => {
    expect(() => useSubiza()).toThrow('useSubiza must be used within a SubizaWidget')
  })
})

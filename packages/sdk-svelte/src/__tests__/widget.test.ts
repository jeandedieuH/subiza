import { beforeAll, beforeEach, describe, expect, it, mock } from 'bun:test'
import type { SubizaEmbedOptions, SubizaEmbedUpdate, SubizaIdentifyInput } from '@subiza/core/embed'
import { flushSync, mount, unmount } from 'svelte'
import type { SubizaContextValue } from '../lib/context'
import type { SubizaWidgetSettingsProps } from '../lib/settings'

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

let WidgetHarness: typeof import('./WidgetHarness.svelte').default

beforeAll(async () => {
  WidgetHarness = (await import('./WidgetHarness.svelte')).default
})

beforeEach(() => {
  mountedOptions.length = 0
  controllers.length = 0
  document.body.replaceChildren()
})

interface MountedHarness {
  updateProps: (patch: Partial<SubizaWidgetSettingsProps>) => void
  destroy: () => Promise<void>
}

async function mountHarness(
  initialProps: SubizaWidgetSettingsProps,
  captureApi?: (api: SubizaContextValue) => void
): Promise<MountedHarness> {
  const target = document.createElement('div')
  document.body.appendChild(target)
  const instance = mount(WidgetHarness, {
    target,
    props: {
      initialProps,
      ...(captureApi ? { captureApi } : {})
    }
  })
  flushSync()

  return {
    updateProps(patch) {
      instance.updateProps(patch)
      flushSync()
    },
    async destroy() {
      await unmount(instance)
      target.remove()
    }
  }
}

describe('@subiza/svelte SubizaWidget', () => {
  it('mounts the shared embed runtime with component props', async () => {
    const mounted = await mountHarness({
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

    await mounted.destroy()
    expect(controllers[0]?.destroyed).toBe(true)
  })

  it('updates the active controller when reactive props change and removes cleared props', async () => {
    const mounted = await mountHarness({
      workspaceId: 'ws_1',
      apiUrl: 'https://api.example',
      brandColor: '#112233'
    })

    mounted.updateProps({ brandColor: undefined, locale: 'fr' })

    const latest = controllers[0]?.updates.at(-1)
    expect(latest).toMatchObject({ locale: 'fr' })
    expect(latest && 'brandColor' in latest).toBe(true)
    expect(latest?.brandColor).toBeUndefined()

    await mounted.destroy()
  })

  it('remounts when workspaceId or apiUrl changes', async () => {
    const mounted = await mountHarness({
      workspaceId: 'ws_1',
      apiUrl: 'https://api.example'
    })

    mounted.updateProps({ workspaceId: 'ws_2' })

    expect(controllers).toHaveLength(2)
    expect(controllers[0]?.destroyed).toBe(true)
    expect(mountedOptions[1]).toMatchObject({ workspaceId: 'ws_2' })

    await mounted.destroy()
  })

  it('identifies verified users once per distinct identity payload', async () => {
    const mounted = await mountHarness({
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

    mounted.updateProps({ email: 'changed@example.com' })
    expect(controllers[0]?.identifies).toHaveLength(2)
    expect(controllers[0]?.identifies[1]).toMatchObject({ email: 'changed@example.com' })

    mounted.updateProps({ userId: undefined, userHash: undefined })
    mounted.updateProps({ userId: 'u_1', userHash: 'hash' })
    expect(controllers[0]?.identifies).toHaveLength(3)

    await mounted.destroy()
  })

  it('skips mounting when workspaceId or apiUrl is empty', async () => {
    const mounted = await mountHarness({
      workspaceId: '',
      apiUrl: 'https://api.example'
    })
    expect(mountedOptions).toHaveLength(0)

    mounted.updateProps({ workspaceId: 'ws_1' })
    expect(mountedOptions).toHaveLength(1)

    await mounted.destroy()
  })

  it('exposes stable widget controls through getSubiza', async () => {
    const captured: { api: SubizaContextValue | null } = { api: null }
    const mounted = await mountHarness(
      { workspaceId: 'ws_1', apiUrl: 'https://api.example' },
      (api) => {
        captured.api = api
      }
    )

    captured.api?.open()
    captured.api?.close()
    captured.api?.toggle()
    captured.api?.identify({ userId: 'u_2', userHash: 'hash-2' })

    expect(controllers[0]?.events).toEqual(['open', 'close', 'toggle'])
    expect(controllers[0]?.identifies.at(-1)).toMatchObject({ userId: 'u_2' })

    await mounted.destroy()
  })
})

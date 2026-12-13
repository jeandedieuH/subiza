import './test-dom'

import { beforeAll, beforeEach, describe, expect, it, mock } from 'bun:test'
import type { SubizaEmbedOptions, SubizaEmbedUpdate, SubizaIdentifyInput } from '@subiza/core/embed'
import { type Component, createApp, defineComponent, h, nextTick, reactive } from 'vue'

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
  props: SubizaWidgetProps
  unmount: () => void
}

async function flushVue(): Promise<void> {
  await nextTick()
  await nextTick()
}

async function mountWidget(initialProps: SubizaWidgetProps): Promise<MountedWidget> {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const props = reactive({ ...initialProps }) as SubizaWidgetProps
  const widgetComponent = SubizaWidget as Component
  const app = createApp({
    render: () => h(widgetComponent, { ...props })
  })
  app.mount(host)
  await flushVue()
  return {
    props,
    unmount: () => {
      app.unmount()
      host.remove()
    }
  }
}

describe('@subiza/vue SubizaWidget', () => {
  it('mounts the shared embed runtime with component props', async () => {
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

    mounted.props.brandColor = undefined
    mounted.props.locale = 'fr'
    await flushVue()

    const latest = controllers[0]?.updates.at(-1)
    expect(latest).toMatchObject({ locale: 'fr' })
    expect(latest && 'brandColor' in latest).toBe(true)
    expect(latest?.brandColor).toBeUndefined()

    mounted.unmount()
  })

  it('remounts when workspaceId or apiUrl changes', async () => {
    const mounted = await mountWidget({
      workspaceId: 'ws_1',
      apiUrl: 'https://api.example'
    })

    mounted.props.workspaceId = 'ws_2'
    await flushVue()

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

    mounted.props.email = 'changed@example.com'
    await flushVue()
    expect(controllers[0]?.identifies).toHaveLength(2)
    expect(controllers[0]?.identifies[1]).toMatchObject({ email: 'changed@example.com' })

    mounted.props.userId = undefined
    mounted.props.userHash = undefined
    await flushVue()
    mounted.props.userId = 'u_1'
    mounted.props.userHash = 'hash'
    await flushVue()
    expect(controllers[0]?.identifies).toHaveLength(3)

    mounted.unmount()
  })

  it('skips mounting when workspaceId or apiUrl is empty', async () => {
    const mounted = await mountWidget({
      workspaceId: '',
      apiUrl: 'https://api.example'
    })
    expect(mountedOptions).toHaveLength(0)

    mounted.props.workspaceId = 'ws_1'
    await flushVue()
    expect(mountedOptions).toHaveLength(1)

    mounted.unmount()
  })

  it('exposes stable widget controls through useSubiza', async () => {
    const captured: { api: ReturnType<typeof useSubiza> | null } = { api: null }
    const Capture = defineComponent({
      setup() {
        captured.api = useSubiza()
        return () => null
      }
    })
    const host = document.createElement('div')
    document.body.appendChild(host)
    const app = createApp({
      render: () =>
        h(
          SubizaWidget,
          { workspaceId: 'ws_1', apiUrl: 'https://api.example' },
          { default: () => h(Capture) }
        )
    })
    app.mount(host)
    await flushVue()

    captured.api?.open()
    captured.api?.close()
    captured.api?.toggle()
    captured.api?.identify({ userId: 'u_2', userHash: 'hash-2' })

    expect(controllers[0]?.events).toEqual(['open', 'close', 'toggle'])
    expect(controllers[0]?.identifies.at(-1)).toMatchObject({ userId: 'u_2' })

    app.unmount()
    host.remove()
  })
})

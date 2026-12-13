import './test-dom'

import { beforeAll, beforeEach, describe, expect, it, mock } from 'bun:test'
import type { SubizaEmbedOptions, SubizaEmbedUpdate, SubizaIdentifyInput } from '@subiza/core/embed'
import { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'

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

const globalActEnvironment = globalThis as typeof globalThis & {
  IS_REACT_ACT_ENVIRONMENT?: boolean
}
globalActEnvironment.IS_REACT_ACT_ENVIRONMENT = true

let SubizaProvider: typeof import('../SubizaProvider').SubizaProvider
let useSubiza: typeof import('../SubizaProvider').useSubiza

type CapturedSubizaApi = ReturnType<typeof useSubiza>
const capturedApis: CapturedSubizaApi[] = []

function Capture() {
  capturedApis.push(useSubiza())
  return null
}

beforeAll(async () => {
  const module = await import('../SubizaProvider')
  SubizaProvider = module.SubizaProvider
  useSubiza = module.useSubiza
})

beforeEach(() => {
  mountedOptions.length = 0
  controllers.length = 0
  capturedApis.length = 0
  document.body.replaceChildren()
})

interface RenderedComponent {
  root: Root
  container: HTMLDivElement
}

async function render(element: ReactElement): Promise<RenderedComponent> {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(element)
  })
  return { root, container }
}

async function rerender(rendered: RenderedComponent, element: ReactElement): Promise<void> {
  await act(async () => {
    rendered.root.render(element)
  })
}

async function unmount(rendered: RenderedComponent): Promise<void> {
  await act(async () => {
    rendered.root.unmount()
  })
  rendered.container.remove()
}

describe('@subiza/react SubizaProvider', () => {
  it('mounts the shared embed runtime with the provider settings', async () => {
    const rendered = await render(
      <SubizaProvider
        workspaceId="ws_1"
        apiUrl="https://api.example/"
        brandColor="#112233"
        locale="rw"
        launcherText="Chat"
      >
        <div />
      </SubizaProvider>
    )

    expect(mountedOptions[0]).toMatchObject({
      workspaceId: 'ws_1',
      apiUrl: 'https://api.example/',
      brandColor: '#112233',
      locale: 'rw',
      launcherText: 'Chat'
    })

    await unmount(rendered)
    expect(controllers[0]?.destroyed).toBe(true)
  })

  it('updates the active controller when appearance props change and removes cleared props', async () => {
    const rendered = await render(
      <SubizaProvider workspaceId="ws_1" apiUrl="https://api.example" brandColor="#112233">
        <div />
      </SubizaProvider>
    )

    await rerender(
      rendered,
      <SubizaProvider workspaceId="ws_1" apiUrl="https://api.example" locale="fr">
        <div />
      </SubizaProvider>
    )

    const latest = controllers[0]?.updates.at(-1)
    expect(latest).toMatchObject({ locale: 'fr' })
    expect(latest && 'brandColor' in latest).toBe(true)
    expect(latest?.brandColor).toBeUndefined()

    await unmount(rendered)
  })

  it('remounts when workspaceId or apiUrl changes', async () => {
    const rendered = await render(
      <SubizaProvider workspaceId="ws_1" apiUrl="https://api.example">
        <div />
      </SubizaProvider>
    )

    await rerender(
      rendered,
      <SubizaProvider workspaceId="ws_2" apiUrl="https://api.example">
        <div />
      </SubizaProvider>
    )

    expect(controllers).toHaveLength(2)
    expect(controllers[0]?.destroyed).toBe(true)
    expect(mountedOptions[1]).toMatchObject({ workspaceId: 'ws_2' })

    await unmount(rendered)
  })

  it('identifies verified users once per distinct identity payload', async () => {
    const rendered = await render(
      <SubizaProvider
        workspaceId="ws_1"
        apiUrl="https://api.example"
        userId="u_1"
        userHash="hash"
        email="user@example.com"
      >
        <div />
      </SubizaProvider>
    )

    expect(controllers[0]?.identifies).toHaveLength(1)
    expect(controllers[0]?.identifies[0]).toMatchObject({
      userId: 'u_1',
      userHash: 'hash',
      email: 'user@example.com'
    })

    await rerender(
      rendered,
      <SubizaProvider
        workspaceId="ws_1"
        apiUrl="https://api.example"
        userId="u_1"
        userHash="hash"
        email="user@example.com"
      >
        <div />
      </SubizaProvider>
    )
    expect(controllers[0]?.identifies).toHaveLength(1)

    await rerender(
      rendered,
      <SubizaProvider
        workspaceId="ws_1"
        apiUrl="https://api.example"
        userId="u_1"
        userHash="hash"
        email="changed@example.com"
      >
        <div />
      </SubizaProvider>
    )
    expect(controllers[0]?.identifies).toHaveLength(2)

    // Logout clears credentials; re-login with the same user must re-identify.
    await rerender(
      rendered,
      <SubizaProvider workspaceId="ws_1" apiUrl="https://api.example">
        <div />
      </SubizaProvider>
    )
    await rerender(
      rendered,
      <SubizaProvider
        workspaceId="ws_1"
        apiUrl="https://api.example"
        userId="u_1"
        userHash="hash"
        email="changed@example.com"
      >
        <div />
      </SubizaProvider>
    )
    expect(controllers[0]?.identifies).toHaveLength(3)

    // apiUrl change remounts and re-identifies.
    await rerender(
      rendered,
      <SubizaProvider
        workspaceId="ws_1"
        apiUrl="https://api2.example"
        userId="u_1"
        userHash="hash"
        email="changed@example.com"
      >
        <div />
      </SubizaProvider>
    )
    expect(controllers).toHaveLength(2)
    expect(controllers[1]?.identifies).toHaveLength(1)

    await unmount(rendered)
  })

  it('exposes stable widget controls through useSubiza', async () => {
    const rendered = await render(
      <SubizaProvider workspaceId="ws_1" apiUrl="https://api.example">
        <Capture />
      </SubizaProvider>
    )

    act(() => {
      capturedApis[0]?.open()
      capturedApis[0]?.close()
      capturedApis[0]?.toggle()
      capturedApis[0]?.identify({ userId: 'u_2', userHash: 'hash-2' })
    })

    expect(controllers[0]?.events).toEqual(['open', 'close', 'toggle'])
    expect(controllers[0]?.identifies.at(-1)).toMatchObject({ userId: 'u_2' })

    await unmount(rendered)
  })
})

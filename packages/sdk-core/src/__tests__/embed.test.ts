import { afterEach, describe, expect, it } from 'bun:test'
import {
  createSubizaEmbedRuntime,
  type SubizaEmbedRuntimeState,
  type SubizaWidgetModule,
  type SubizaWidgetSettings
} from '../embed-runtime'

const originalWindowDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'window')
const originalDocumentDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'document')

function restoreGlobal(name: 'window' | 'document', descriptor: PropertyDescriptor | undefined) {
  if (descriptor) Object.defineProperty(globalThis, name, descriptor)
  else Reflect.deleteProperty(globalThis, name)
}

afterEach(() => {
  restoreGlobal('window', originalWindowDescriptor)
  restoreGlobal('document', originalDocumentDescriptor)
})

function removeBrowserGlobals() {
  Reflect.deleteProperty(globalThis, 'window')
  Reflect.deleteProperty(globalThis, 'document')
}

function installBrowserGlobals() {
  const win = {} as Window & {
    SubizaSettings?: SubizaWidgetSettings
    Subiza?: ((cmd: string, payload?: unknown) => void) & { q?: Array<[string, unknown]> }
  }
  const fakeDocument = {
    getElementById: () => null
  } as unknown as Document
  Object.defineProperty(globalThis, 'window', {
    value: win,
    configurable: true,
    writable: true
  })
  Object.defineProperty(globalThis, 'document', {
    value: fakeDocument,
    configurable: true,
    writable: true
  })
  return win
}

function createState(): SubizaEmbedRuntimeState {
  return {
    activeSession: null,
    nextSessionId: 1,
    loaderPromises: new Map()
  }
}

function createModuleMock() {
  const mounted: SubizaWidgetSettings[] = []
  const commands: Array<[string, unknown]> = []
  const module: SubizaWidgetModule = {
    mountWidget(settings) {
      mounted.push({ ...settings })
      const win = window as Window & {
        Subiza?: (cmd: string, payload?: unknown) => void
      }
      win.Subiza = (cmd, payload) => {
        commands.push([cmd, payload])
      }
    },
    destroyWidget() {
      destroyed += 1
    }
  }
  let destroyed = 0
  return {
    module,
    mounted,
    commands,
    get destroyed() {
      return destroyed
    }
  }
}

async function flushLoader() {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

describe('@subiza/core embed runtime', () => {
  it('is a no-op on the server and never imports the loader', async () => {
    removeBrowserGlobals()
    let imported = false
    const runtime = createSubizaEmbedRuntime({
      state: createState(),
      importModule: async () => {
        imported = true
        return {}
      }
    })

    const controller = runtime.mountSubizaWidget({
      workspaceId: 'ws_1',
      apiUrl: 'https://api.example'
    })
    controller.open()
    controller.identify({ userId: 'u_1', userHash: 'hash' })
    controller.destroy()
    await flushLoader()

    expect(imported).toBe(false)
  })

  it('mounts the remote loader with normalized settings and without SDK-only options', async () => {
    installBrowserGlobals()
    const mock = createModuleMock()
    const runtime = createSubizaEmbedRuntime({
      state: createState(),
      importModule: async () => mock.module
    })

    runtime.mountSubizaWidget({
      workspaceId: 'ws_1',
      apiUrl: 'https://api.example/',
      brandColor: '#112233',
      onError: () => undefined
    })
    await flushLoader()

    expect(mock.mounted).toHaveLength(1)
    const settings = mock.mounted[0]
    expect(settings).toMatchObject({
      workspaceId: 'ws_1',
      apiUrl: 'https://api.example',
      brandColor: '#112233'
    })
    expect(settings && 'onError' in settings).toBe(false)
  })

  it('updates settings as a patch and treats explicit undefined as removal', async () => {
    installBrowserGlobals()
    const mock = createModuleMock()
    const runtime = createSubizaEmbedRuntime({
      state: createState(),
      importModule: async () => mock.module
    })
    const controller = runtime.mountSubizaWidget({
      workspaceId: 'ws_1',
      apiUrl: 'https://api.example',
      brandColor: '#112233',
      locale: 'en'
    })
    await flushLoader()

    controller.update({ locale: 'fr' })
    expect(mock.mounted.at(-1)).toMatchObject({ brandColor: '#112233', locale: 'fr' })

    controller.update({ brandColor: undefined })
    const latest = mock.mounted.at(-1)
    expect(latest).toMatchObject({ locale: 'fr' })
    expect(latest && 'brandColor' in latest).toBe(false)
  })

  it('updates rather than destroys when mounting again for the same workspace and API URL', async () => {
    installBrowserGlobals()
    const mock = createModuleMock()
    const runtime = createSubizaEmbedRuntime({
      state: createState(),
      importModule: async () => mock.module
    })

    runtime.mountSubizaWidget({ workspaceId: 'ws_1', apiUrl: 'https://api.example' })
    await flushLoader()
    runtime.mountSubizaWidget({
      workspaceId: 'ws_1',
      apiUrl: 'https://api.example',
      locale: 'rw'
    })

    expect(mock.destroyed).toBe(0)
    expect(mock.mounted.at(-1)).toMatchObject({ locale: 'rw' })
  })

  it('replaces the active widget when the workspace or API URL changes', async () => {
    installBrowserGlobals()
    const first = createModuleMock()
    const second = createModuleMock()
    const runtime = createSubizaEmbedRuntime({
      state: createState(),
      importModule: async (loaderUrl) =>
        loaderUrl.includes('first') ? first.module : second.module
    })

    runtime.mountSubizaWidget({ workspaceId: 'ws_1', apiUrl: 'https://first.example' })
    await flushLoader()
    runtime.mountSubizaWidget({ workspaceId: 'ws_1', apiUrl: 'https://second.example' })
    await flushLoader()

    expect(first.destroyed).toBe(1)
    expect(second.mounted).toHaveLength(1)
  })

  it('dispatches commands and identify through the loaded widget command API', async () => {
    installBrowserGlobals()
    const mock = createModuleMock()
    const runtime = createSubizaEmbedRuntime({
      state: createState(),
      importModule: async () => mock.module
    })
    const controller = runtime.mountSubizaWidget({
      workspaceId: 'ws_1',
      apiUrl: 'https://api.example'
    })
    await flushLoader()

    controller.open()
    controller.hide()
    controller.show()
    controller.update({ hideLauncher: true })
    controller.identify({ userId: 'u_1', userHash: 'hash', email: 'user@example.com' })

    expect(mock.commands).toContainEqual(['open', undefined])
    expect(mock.commands).toContainEqual(['hide', undefined])
    expect(mock.commands).toContainEqual(['show', undefined])
    expect(mock.mounted.at(-1)).toMatchObject({ hideLauncher: true })
    expect(mock.commands).toContainEqual([
      'identify',
      { userId: 'u_1', userHash: 'hash', email: 'user@example.com' }
    ])
  })

  it('queues commands emitted before the loader command API is installed', () => {
    const win = installBrowserGlobals()
    let resolveModule: ((module: SubizaWidgetModule) => void) | undefined
    const runtime = createSubizaEmbedRuntime({
      state: createState(),
      importModule: () =>
        new Promise<SubizaWidgetModule>((resolve) => {
          resolveModule = resolve
        })
    })
    const controller = runtime.mountSubizaWidget({
      workspaceId: 'ws_1',
      apiUrl: 'https://api.example'
    })

    controller.open()

    expect(typeof win.Subiza).toBe('function')
    expect(win.Subiza?.q).toEqual([['open', undefined]])
    resolveModule?.({ mountWidget: () => undefined })
  })

  it('cleans up an orphaned auto-mount when destroyed before the loader resolves', async () => {
    installBrowserGlobals()
    const mock = createModuleMock()
    let resolveModule: ((module: SubizaWidgetModule) => void) | undefined
    const runtime = createSubizaEmbedRuntime({
      state: createState(),
      importModule: () =>
        new Promise<SubizaWidgetModule>((resolve) => {
          resolveModule = resolve
        })
    })
    const controller = runtime.mountSubizaWidget({
      workspaceId: 'ws_1',
      apiUrl: 'https://api.example'
    })

    controller.destroy()
    mock.module.mountWidget?.({ workspaceId: 'ws_1', apiUrl: 'https://api.example' })
    resolveModule?.(mock.module)
    await flushLoader()

    expect(mock.destroyed).toBe(1)
  })

  it('reports loader import failures through onError', async () => {
    installBrowserGlobals()
    const errors: Error[] = []
    const runtime = createSubizaEmbedRuntime({
      state: createState(),
      importModule: async () => {
        throw new Error('network offline')
      }
    })

    runtime.mountSubizaWidget({
      workspaceId: 'ws_1',
      apiUrl: 'https://api.example',
      onError: (error) => errors.push(error)
    })
    await flushLoader()

    expect(errors).toHaveLength(1)
    expect(errors[0]?.message).toContain('Failed to load widget loader')
  })

  it('reports invalid mount input without throwing during application render', () => {
    installBrowserGlobals()
    const errors: Error[] = []
    const runtime = createSubizaEmbedRuntime({
      state: createState(),
      importModule: async () => ({})
    })

    const controller = runtime.mountSubizaWidget({
      workspaceId: '',
      apiUrl: 'https://api.example',
      onError: (error) => errors.push(error)
    })
    controller.open()

    expect(errors[0]?.message).toContain('requires workspaceId and apiUrl')
  })

  it('preserves loader.js window.Subiza dispatcher on destroy before cached module settles', async () => {
    const win = installBrowserGlobals()
    const mock = createModuleMock()
    const state = createState()
    const runtime = createSubizaEmbedRuntime({
      state,
      importModule: async () => mock.module
    })

    // First mount loads the module and installs loader.js window.Subiza dispatcher.
    const c1 = runtime.mountSubizaWidget({ workspaceId: 'ws_1', apiUrl: 'https://api.example' })
    await flushLoader()
    expect(typeof win.Subiza).toBe('function')

    // Switching workspace creates a fresh session whose module ref starts null;
    // destroying immediately must not delete loader.js's window.Subiza function.
    const c2 = runtime.mountSubizaWidget({ workspaceId: 'ws_2', apiUrl: 'https://api.example' })
    c2.destroy()
    expect(typeof win.Subiza).toBe('function')
    c1.destroy()
  })
})

import type { InstanceInfo, WorkspaceSummary } from '@subiza/shared'
import { create } from 'zustand'
import { DEFAULT_CLOUD_URL } from '../lib/server-url'
import type { ThemePreference } from '../lib/theme'

const KEYS = {
  serverUrl: 'subiza.mobile.serverUrl',
  authToken: 'subiza.mobile.authToken',
  activeWorkspaceId: 'subiza.mobile.activeWorkspaceId',
  themePreference: 'subiza.mobile.themePreference'
} as const

export interface SessionUser {
  id: string
  name: string
  email: string
  image?: string | null
  twoFactorEnabled?: boolean | null
}

// SecureStore pulls in native RN Flow modules; lazy-load only in React Native runtime
// so Bun unit tests can import the store and API client without a Metro transform.
const memoryFallback = new Map<string, string>()

function isReactNativeRuntime(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    (navigator as { product?: string }).product === 'ReactNative'
  )
}

async function applyThemeIfNative(mode: ThemePreference): Promise<void> {
  if (!isReactNativeRuntime()) return
  try {
    const { applyAppTheme } = await import('../lib/theme')
    applyAppTheme(mode)
  } catch {
    // Ignore outside native runtime
  }
}

async function readSecureItem(key: string): Promise<string | null> {
  if (!isReactNativeRuntime()) {
    return memoryFallback.get(key) ?? null
  }
  try {
    const SecureStore = await import('expo-secure-store')
    return await SecureStore.getItemAsync(key)
  } catch {
    return memoryFallback.get(key) ?? null
  }
}

async function writeSecureItem(key: string, value: string | null): Promise<void> {
  if (!isReactNativeRuntime()) {
    if (value === null) memoryFallback.delete(key)
    else memoryFallback.set(key, value)
    return
  }
  try {
    const SecureStore = await import('expo-secure-store')
    if (value === null) {
      await SecureStore.deleteItemAsync(key)
    } else {
      await SecureStore.setItemAsync(key, value)
    }
  } catch {
    if (value === null) {
      memoryFallback.delete(key)
    } else {
      memoryFallback.set(key, value)
    }
  }
}

interface SessionStoreState {
  hydrated: boolean
  serverUrl: string
  authToken: string | null
  user: SessionUser | null
  instanceInfo: InstanceInfo | null
  workspaces: WorkspaceSummary[]
  activeWorkspaceId: string | null
  themePreference: ThemePreference
  hydrate: () => Promise<void>
  setServerConfig: (serverUrl: string, instanceInfo: InstanceInfo | null) => Promise<void>
  setAuthSession: (token: string, user: SessionUser) => Promise<void>
  setUser: (user: SessionUser | null) => void
  setWorkspaces: (workspaces: WorkspaceSummary[]) => Promise<void>
  setActiveWorkspaceId: (workspaceId: string) => Promise<void>
  setThemePreference: (mode: ThemePreference) => Promise<void>
  signOut: () => Promise<void>
}

export const useSessionStore = create<SessionStoreState>((set, get) => ({
  hydrated: false,
  serverUrl: DEFAULT_CLOUD_URL,
  authToken: null,
  user: null,
  instanceInfo: null,
  workspaces: [],
  activeWorkspaceId: null,
  themePreference: 'system',

  hydrate: async () => {
    const [storedUrl, storedToken, storedWorkspaceId, storedTheme] = await Promise.all([
      readSecureItem(KEYS.serverUrl),
      readSecureItem(KEYS.authToken),
      readSecureItem(KEYS.activeWorkspaceId),
      readSecureItem(KEYS.themePreference)
    ])

    const themePref: ThemePreference =
      storedTheme === 'light' || storedTheme === 'dark' || storedTheme === 'system'
        ? storedTheme
        : 'system'
    void applyThemeIfNative(themePref)

    set({
      hydrated: true,
      serverUrl: storedUrl || DEFAULT_CLOUD_URL,
      authToken: storedToken,
      activeWorkspaceId: storedWorkspaceId,
      themePreference: themePref
    })
  },

  setServerConfig: async (serverUrl, instanceInfo) => {
    await writeSecureItem(KEYS.serverUrl, serverUrl)
    set({ serverUrl, instanceInfo })
  },

  setAuthSession: async (authToken, user) => {
    await writeSecureItem(KEYS.authToken, authToken)
    set({ authToken, user })
  },

  setUser: (user) => set({ user }),

  setWorkspaces: async (workspaces) => {
    const currentId = get().activeWorkspaceId
    const validCurrent = workspaces.some((ws) => ws.id === currentId) ? currentId : null
    const nextId = validCurrent ?? workspaces[0]?.id ?? null
    await writeSecureItem(KEYS.activeWorkspaceId, nextId)
    set({ workspaces, activeWorkspaceId: nextId })
  },

  setActiveWorkspaceId: async (workspaceId) => {
    await writeSecureItem(KEYS.activeWorkspaceId, workspaceId)
    set({ activeWorkspaceId: workspaceId })
  },

  setThemePreference: async (themePreference) => {
    await writeSecureItem(KEYS.themePreference, themePreference)
    await applyThemeIfNative(themePreference)
    set({ themePreference })
  },

  signOut: async () => {
    await Promise.all([
      writeSecureItem(KEYS.authToken, null),
      writeSecureItem(KEYS.activeWorkspaceId, null)
    ])
    set({
      authToken: null,
      user: null,
      workspaces: [],
      activeWorkspaceId: null
    })
  }
}))

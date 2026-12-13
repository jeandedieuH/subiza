/**
 * Pluggable persistence for session continuity.
 *
 * The adapter shape is deliberately compatible with both React Native's
 * AsyncStorage (fully async) and the browser's localStorage (fully synchronous):
 * implementations may return values directly or as promises.
 *
 * In self-service mode the SDK persists the visitor's `anonymousToken` so a
 * returning user keeps their contact identity and conversation history across
 * app restarts. Externally-minted token mode does not use storage — the host's
 * token provider owns freshness.
 */
export interface SubizaStorageAdapter {
  getItem(key: string): string | null | Promise<string | null>
  setItem(key: string, value: string): void | Promise<void>
  removeItem(key: string): void | Promise<void>
}

/** Volatile in-memory adapter — the default, and the right choice for tests/Node. */
export function createMemoryStorage(): SubizaStorageAdapter {
  const map = new Map<string, string>()
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value)
    },
    removeItem: (key) => {
      map.delete(key)
    }
  }
}

/**
 * Wraps a synchronous Web Storage object (localStorage/sessionStorage).
 * Access is guarded so private-mode browsers that throw on touch degrade to
 * in-memory behavior instead of crashing the session.
 */
export function createWebStorageAdapter(storage: {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}): SubizaStorageAdapter {
  const fallback = createMemoryStorage()
  return {
    getItem: (key) => {
      try {
        return storage.getItem(key)
      } catch {
        return fallback.getItem(key)
      }
    },
    setItem: (key, value) => {
      try {
        storage.setItem(key, value)
      } catch {
        fallback.setItem(key, value)
      }
    },
    removeItem: (key) => {
      try {
        storage.removeItem(key)
      } catch {
        fallback.removeItem(key)
      }
    }
  }
}

/**
 * Picks a sensible default for the current runtime: localStorage in browsers,
 * memory elsewhere. React Native apps should pass AsyncStorage explicitly —
 * importing it here would create a hard dependency.
 */
export function createDefaultStorage(): SubizaStorageAdapter {
  try {
    if (typeof localStorage !== 'undefined') {
      return createWebStorageAdapter(localStorage)
    }
  } catch {
    // Restricted environments (sandboxed iframes, Node with unconfigured webstorage) throw on access.
  }
  return createMemoryStorage()
}

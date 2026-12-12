package xyz.subiza.sdk

/**
 * Pluggable persistence for session continuity (PROTOCOL.md §2.1).
 *
 * In self-service mode the SDK persists the visitor's `anonymousToken` so a
 * returning user keeps their contact identity and conversation history across
 * app restarts. Externally-minted token mode does not use storage — the
 * host's token provider owns freshness.
 *
 * Host apps should back this with their persistence of choice
 * (SharedPreferences, DataStore, a file — anything). The interface is async
 * because real persistence always is.
 */
interface SubizaStorageAdapter {
    suspend fun getItem(key: String): String?
    suspend fun setItem(key: String, value: String)
    suspend fun removeItem(key: String)
}

/** Volatile in-memory adapter — the default, and the right choice for tests. */
class MemoryStorage : SubizaStorageAdapter {
    private val map = mutableMapOf<String, String>()

    override suspend fun getItem(key: String): String? = synchronized(map) { map[key] }

    override suspend fun setItem(key: String, value: String) {
        synchronized(map) { map[key] = value }
    }

    override suspend fun removeItem(key: String) {
        synchronized(map) { map.remove(key) }
    }
}

import Foundation

// Pluggable persistence for session continuity (PROTOCOL.md §2.1).
//
// In self-service mode the SDK persists the visitor's `anonymousToken` so a
// returning user keeps their contact identity and conversation history across
// app restarts. Externally-minted token mode does not use storage — the
// host's token provider owns freshness.
//
// Host apps should back this with their persistence of choice
// (UserDefaults, Keychain, a file — anything). The interface is async
// because real persistence always is.
public protocol SubizaStorageAdapter: Sendable {
    func getItem(_ key: String) async -> String?
    func setItem(_ key: String, _ value: String) async
    func removeItem(_ key: String) async
}

/// Volatile in-memory adapter — the default, and the right choice for tests.
public final class MemoryStorage: SubizaStorageAdapter, @unchecked Sendable {
    private let lock = NSLock()
    private var map: [String: String] = [:]

    public init() {}

    public func getItem(_ key: String) async -> String? {
        lock.lock()
        defer { lock.unlock() }
        return map[key]
    }

    public func setItem(_ key: String, _ value: String) async {
        lock.lock()
        map[key] = value
        lock.unlock()
    }

    public func removeItem(_ key: String) async {
        lock.lock()
        map.removeValue(forKey: key)
        lock.unlock()
    }
}

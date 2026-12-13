import Foundation
import os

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
///
/// Locking uses `OSAllocatedUnfairLock` (available at exactly this package's
/// iOS 16/macOS 13 floor): unlike NSLock its scoped `withLock` is async-safe
/// and it is itself Sendable.
public final class MemoryStorage: SubizaStorageAdapter, @unchecked Sendable {
    private let lock = OSAllocatedUnfairLock<[String: String]>(initialState: [:])

    public init() {}

    public func getItem(_ key: String) async -> String? {
        lock.withLock { $0[key] }
    }

    public func setItem(_ key: String, _ value: String) async {
        lock.withLock { $0[key] = value }
    }

    public func removeItem(_ key: String) async {
        lock.withLock { _ = $0.removeValue(forKey: key) }
    }
}

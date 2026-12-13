import Foundation

// Typed error model for the end-user client (PROTOCOL.md §3).

/// The server responded with a non-2xx status.
public struct SubizaApiError: Error, LocalizedError, Equatable {
    public let status: Int
    public let message: String
    /// Raw response body text, useful for debugging unexpected error shapes.
    public let body: String?

    public init(status: Int, message: String, body: String? = nil) {
        self.status = status
        self.message = message
        self.body = body
    }

    /// True when the server rejected the token (expired, malformed, or revoked).
    public var isUnauthorized: Bool { status == 401 }

    public var errorDescription: String? { message }
}

/// The request never completed (offline, DNS, TLS, aborted connection).
public struct SubizaNetworkError: Error, LocalizedError, Equatable {
    public let message: String

    public init(_ message: String) {
        self.message = message
    }

    public var errorDescription: String? { message }
}

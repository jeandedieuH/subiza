import Foundation

// Client-side decoding of `sw1` widget tokens (PROTOCOL.md §2.3).
//
// Tokens are `sw1.<base64url-json>.<hmac>` where the payload carries `exp`.
// The signature is never verified here — the server does that — but reading
// the expiry is safe for *scheduling renewal*: a corrupted payload at worst
// makes the client renew slightly early or fall back to the reactive 401 path.

/// Parsed payload of a `sw1` token.
public struct SubizaTokenClaims: Equatable, Sendable {
    public let workspaceId: String
    public let contactId: String
    /// Expiry in unix seconds.
    public let exp: Int64
    public let anonymousToken: String?

    public init(
        workspaceId: String,
        contactId: String,
        exp: Int64,
        anonymousToken: String? = nil
    ) {
        self.workspaceId = workspaceId
        self.contactId = contactId
        self.exp = exp
        self.anonymousToken = anonymousToken
    }
}

/// Base64url → base64 translation with padding restoration. Foundation's
/// base64 decoder rejects unpadded input, unlike the JVM/ Dart decoders.
private func decodeBase64Url(_ input: String) -> Data? {
    var base64 = input
        .replacingOccurrences(of: "-", with: "+")
        .replacingOccurrences(of: "_", with: "/")
    let remainder = base64.count % 4
    if remainder != 0 {
        base64 += String(repeating: "=", count: 4 - remainder)
    }
    return Data(base64Encoded: base64)
}

/// Parses the payload of a `sw1` token. Returns nil for malformed input.
public func decodeSubizaToken(_ token: String) -> SubizaTokenClaims? {
    let parts = token.split(separator: ".", omittingEmptySubsequences: false).map(String.init)
    guard parts.count == 3, parts[0] == "sw1", !parts[1].isEmpty else { return nil }
    guard let bodyData = decodeBase64Url(parts[1]),
          let raw = try? JSONSerialization.jsonObject(with: bodyData),
          let json = raw as? [String: Any] else { return nil }
    let workspaceId = optString(json, "workspaceId")
    let contactId = optString(json, "contactId")
    let exp = optInt64(json, "exp")
    guard !workspaceId.isEmpty, !contactId.isEmpty, exp > 0 else { return nil }
    return SubizaTokenClaims(
        workspaceId: workspaceId,
        contactId: contactId,
        exp: exp,
        anonymousToken: optNullableString(json, "anonymousToken")
    )
}

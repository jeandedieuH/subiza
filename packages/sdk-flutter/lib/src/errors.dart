/// Typed error model for the end-user client (PROTOCOL.md §3).
///
/// Two classes only, both type-checkable:
/// - [SubizaApiError] — the server responded with a non-2xx status.
/// - [SubizaNetworkError] — the request never completed (offline, DNS, TLS,
///   aborted connection). Retrying is usually safe after connectivity returns.
library;

/// The server responded with a non-2xx status. Carries the machine-readable
/// [status] plus the server's `{ error }` message when present.
class SubizaApiError implements Exception {
  const SubizaApiError(this.status, this.message, [this.body]);

  /// HTTP status code returned by the server.
  final int status;
  final String message;

  /// Raw response body text, useful for debugging unexpected error shapes.
  final String? body;

  /// True when the server rejected the token (expired, malformed, or revoked).
  bool get isUnauthorized => status == 401;

  @override
  String toString() => 'SubizaApiError($status): $message';
}

/// The request never completed (offline, DNS, TLS, aborted connection).
class SubizaNetworkError implements Exception {
  const SubizaNetworkError(this.message, [this.cause]);

  final String message;
  final Object? cause;

  @override
  String toString() => 'SubizaNetworkError: $message';
}

package xyz.subiza.sdk

/**
 * Typed error model for the end-user client (PROTOCOL.md §3).
 */

/** The server responded with a non-2xx status. */
class SubizaApiError(
    val status: Int,
    message: String,
    /** Raw response body text, useful for debugging unexpected error shapes. */
    val body: String? = null,
) : Exception("SubizaApiError($status): $message") {

    /** True when the server rejected the token (expired, malformed, or revoked). */
    val isUnauthorized: Boolean get() = status == 401
}

/** The request never completed (offline, DNS, TLS, aborted connection). */
class SubizaNetworkError(
    message: String,
    cause: Throwable? = null,
) : Exception("SubizaNetworkError: $message", cause)

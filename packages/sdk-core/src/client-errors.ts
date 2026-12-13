/**
 * Typed error model for the end-user client.
 *
 * Two classes only, both instanceof-checkable:
 * - `SubizaApiError` — the server responded with a non-2xx status. Carries the
 *   machine-readable `status` plus the server's `{ error }` message when present.
 * - `SubizaNetworkError` — the request never completed (offline, DNS, CORS,
 *   aborted connection). Retrying is usually safe after connectivity returns.
 */
export class SubizaApiError extends Error {
  readonly name = 'SubizaApiError'

  constructor(
    /** HTTP status code returned by the server. */
    readonly status: number,
    message: string,
    /** Raw response body text, useful for debugging unexpected error shapes. */
    readonly body: string | null = null
  ) {
    super(message)
  }

  /** True when the server rejected the token (expired, malformed, or revoked). */
  get isUnauthorized(): boolean {
    return this.status === 401
  }
}

export class SubizaNetworkError extends Error {
  readonly name = 'SubizaNetworkError'

  constructor(message: string, cause?: unknown) {
    super(message, cause !== undefined ? { cause } : undefined)
  }
}

import { SubizaApiError, SubizaNetworkError } from './client-errors'

/**
 * Stateless HTTP layer. All authentication and renewal logic lives in the
 * session layer above; the transport only knows how to serialize requests and
 * map failures onto the typed error model.
 */
export interface ClientTransport {
  baseUrl: string
  requestJson<T>(input: {
    method?: string
    path: string
    body?: unknown
    token?: string | null
  }): Promise<T>
  requestForm<T>(input: { path: string; form: FormData; token?: string | null }): Promise<T>
}

export function createClientTransport({
  apiUrl,
  fetcher = fetch
}: {
  apiUrl: string
  fetcher?: typeof fetch
}): ClientTransport {
  const baseUrl = apiUrl.trim().replace(/\/+$/, '')

  async function execute<T>(path: string, init: RequestInit, token?: string | null): Promise<T> {
    const headers = new Headers(init.headers)
    if (token) headers.set('authorization', `Bearer ${token}`)

    let response: Response
    try {
      response = await fetcher(`${baseUrl}${path}`, { ...init, headers })
    } catch (cause) {
      // fetch only rejects on transport failure — never for HTTP error statuses.
      throw new SubizaNetworkError(
        `Network request to Subiza failed: ${cause instanceof Error ? cause.message : String(cause)}`,
        cause
      )
    }

    if (!response.ok) {
      const text = await response.text().catch(() => '')
      // The API consistently answers errors as `{ error: string }`; fall back to
      // the raw body or status line when a proxy/edge produced something else.
      let message = text
      try {
        const parsed = JSON.parse(text) as { error?: unknown }
        if (typeof parsed.error === 'string') message = parsed.error
      } catch {
        // keep raw text
      }
      throw new SubizaApiError(
        response.status,
        message || `Subiza API request failed with status ${response.status}`,
        text || null
      )
    }

    return (await response.json()) as T
  }

  return {
    baseUrl,
    requestJson<T>({
      method = 'GET',
      path,
      body,
      token
    }: {
      method?: string
      path: string
      body?: unknown
      token?: string | null
    }): Promise<T> {
      const headers = new Headers()
      let serialized: string | undefined
      if (body !== undefined) {
        headers.set('content-type', 'application/json')
        serialized = JSON.stringify(body)
      }
      return execute<T>(path, { method, headers, body: serialized ?? null }, token)
    },
    requestForm<T>({
      path,
      form,
      token
    }: {
      path: string
      form: FormData
      token?: string | null
    }): Promise<T> {
      // Content-Type is deliberately unset: fetch fills in the multipart boundary.
      return execute<T>(path, { method: 'POST', body: form as never }, token)
    }
  }
}

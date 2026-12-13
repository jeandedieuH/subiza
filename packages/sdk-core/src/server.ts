import { SubizaApiError, SubizaNetworkError } from './client-errors'

export { SubizaApiError, SubizaNetworkError }

/**
 * Backend-only helpers for bespoke headless integrations.
 *
 * NOTHING in this subpath may ever ship to an end-user bundle: the workspace
 * API key it requires grants workspace-scoped privileges. Integrators call
 * `mintClientToken` inside their own backend and pass the resulting token to
 * the end-user app, which consumes it through `createSubizaSession` with a
 * token provider. This is the single workspace-automation call the
 * customer-facing lane depends on — it is not the start of an automation SDK.
 */

export interface MintClientTokenInput {
  apiUrl: string
  workspaceId: string
  /** Workspace API key (`szk_...`) with the `contacts:write` scope. */
  apiKey: string
  /** Contact id, with or without its public-id prefix. */
  contactId: string
  /** Token lifetime: 300 seconds minimum, 30 days maximum; defaults to 24h server-side. */
  ttlSeconds?: number
  fetcher?: typeof fetch
}

export interface MintClientTokenResult {
  token: string
  expiresInSeconds: number
}

export async function mintClientToken({
  apiUrl,
  workspaceId,
  apiKey,
  contactId,
  ttlSeconds,
  fetcher = fetch
}: MintClientTokenInput): Promise<MintClientTokenResult> {
  const baseUrl = apiUrl.trim().replace(/\/+$/, '')

  let response: Response
  try {
    response = await fetcher(
      `${baseUrl}/api/v1/public/workspaces/${encodeURIComponent(workspaceId)}/client-tokens`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          contactId,
          ...(ttlSeconds !== undefined ? { ttlSeconds } : {})
        })
      }
    )
  } catch (cause) {
    throw new SubizaNetworkError(
      `Network request to Subiza failed: ${cause instanceof Error ? cause.message : String(cause)}`,
      cause
    )
  }

  if (!response.ok) {
    const text = await response.text().catch(() => '')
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

  return (await response.json()) as MintClientTokenResult
}

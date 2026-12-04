export interface ApiClientConfig {
  baseUrl: string
  workspaceId: string
  apiKey: string
}

/** Thin fetch wrapper for the API-key authenticated public surface. */
export async function apiRequest<T>({
  config,
  method = 'GET',
  path,
  body
}: {
  config: ApiClientConfig
  method?: string
  path: string
  body?: unknown
}): Promise<T> {
  const url = `${config.baseUrl.replace(/\/+$/, '')}/api/v1/public/workspaces/${encodeURIComponent(config.workspaceId)}${path}`
  const response = await fetch(url, {
    method,
    headers: {
      authorization: `Bearer ${config.apiKey}`,
      ...(body !== undefined ? { 'content-type': 'application/json' } : {})
    },
    body: body !== undefined ? JSON.stringify(body) : undefined
  })
  const text = await response.text()
  let parsed: unknown = {}
  if (text) {
    try {
      parsed = JSON.parse(text)
    } catch {
      parsed = { error: text.slice(0, 500) }
    }
  }
  if (!response.ok) {
    const message =
      parsed && typeof parsed === 'object' && 'error' in parsed
        ? String((parsed as { error: unknown }).error)
        : `HTTP ${response.status}`
    throw new Error(`API request failed: ${message}`)
  }
  return parsed as T
}

export function resolveApiConfig(flags: Record<string, string | boolean>): ApiClientConfig {
  const baseUrl =
    (typeof flags.url === 'string' ? flags.url : undefined) ??
    process.env.SUBIZA_API_URL ??
    process.env.APP_URL
  const workspaceId =
    (typeof flags.workspace === 'string' ? flags.workspace : undefined) ??
    process.env.SUBIZA_WORKSPACE_ID
  const apiKey =
    (typeof flags.key === 'string' ? flags.key : undefined) ?? process.env.SUBIZA_API_KEY
  const missing = [
    ['url', baseUrl],
    ['workspace', workspaceId],
    ['key', apiKey]
  ]
    .filter(([, value]) => !value)
    .map(([key]) => `--${key}`)
  if (missing.length) {
    throw new Error(
      `Missing ${missing.join(', ')}. Pass flags or set SUBIZA_API_URL, SUBIZA_WORKSPACE_ID and SUBIZA_API_KEY.`
    )
  }
  return {
    baseUrl: baseUrl as string,
    workspaceId: workspaceId as string,
    apiKey: apiKey as string
  }
}

import { createSsrfSafeFetch, safeOutboundFetch } from '@subiza/auth'
import type { EmbeddingConfig } from '@subiza/shared'
import { createGateway, embedMany } from 'ai'

export interface EmbeddingClient {
  embed(input: string[]): Promise<number[][]>
}

function assertDimensions(vectors: number[][], expected: number): number[][] {
  for (const vector of vectors) {
    if (vector.length !== expected) {
      throw new Error(
        `Embedding provider returned ${vector.length} dimensions; expected ${expected}`
      )
    }
  }
  return vectors
}

async function postEmbeddingJson<T>({
  url,
  headers,
  body,
  provider,
  allowlist
}: {
  url: string
  headers: Record<string, string>
  body: unknown
  provider: string
  allowlist?: string | undefined
}): Promise<T> {
  const { response, bytes } = await safeOutboundFetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    maxBytes: 10 * 1024 * 1024,
    maxRedirects: 0,
    allowlist: allowlist ?? process.env.SUBIZA_SSRF_ALLOWLIST
  })
  if (!response.ok) {
    throw new Error(
      `${provider} embedding request failed (${response.status}): ${new TextDecoder().decode(bytes).slice(0, 240)}`
    )
  }
  return JSON.parse(new TextDecoder().decode(bytes)) as T
}

/** Small provider-neutral client; configured keys remain server-side only. */
export function createEmbeddingClient(
  config: EmbeddingConfig,
  options?: { allowEnvGatewayFallback?: boolean; allowlist?: string | undefined }
): EmbeddingClient {
  const effectiveAllowlist = options?.allowlist ?? process.env.SUBIZA_SSRF_ALLOWLIST

  return {
    async embed(input) {
      if (input.length === 0) return []

      if (config.provider === 'gateway') {
        const apiKey =
          config.apiKey ||
          (options?.allowEnvGatewayFallback === true ? process.env.AI_GATEWAY_API_KEY : undefined)
        if (!apiKey) {
          throw new Error('Vercel AI Gateway embedding configuration requires an API key')
        }
        const gateway = createGateway({
          apiKey,
          ...(config.baseUrl ? { baseURL: config.baseUrl } : {}),
          fetch: createSsrfSafeFetch({ allowlist: effectiveAllowlist }) as typeof fetch
        })
        const { embeddings } = await embedMany({
          model: gateway.textEmbeddingModel(config.model),
          values: input
        })
        return assertDimensions(embeddings, config.dimensions)
      }

      if (config.provider === 'openai' || config.provider === 'openai_compatible') {
        if (!config.apiKey)
          throw new Error('OpenAI-compatible embedding configuration requires an API key')
        const baseUrl = config.baseUrl?.replace(/\/+$/, '') ?? 'https://api.openai.com/v1'
        const payload = await postEmbeddingJson<{ data: Array<{ embedding: number[] }> }>({
          url: `${baseUrl}/embeddings`,
          headers: {
            authorization: `Bearer ${config.apiKey}`,
            'content-type': 'application/json'
          },
          body: { model: config.model, input },
          provider: 'OpenAI-compatible',
          allowlist: effectiveAllowlist
        })
        return assertDimensions(
          payload.data.map((item) => item.embedding),
          config.dimensions
        )
      }

      if (config.provider === 'gemini') {
        if (!config.apiKey) throw new Error('Gemini embedding configuration requires an API key')
        const vectors: number[][] = []
        for (const text of input) {
          const payload = await postEmbeddingJson<{ embedding: { values: number[] } }>({
            url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(config.model)}:embedContent?key=${encodeURIComponent(config.apiKey)}`,
            headers: { 'content-type': 'application/json' },
            body: { content: { parts: [{ text }] } },
            provider: 'Gemini',
            allowlist: effectiveAllowlist
          })
          vectors.push(payload.embedding.values)
        }
        return assertDimensions(vectors, config.dimensions)
      }

      const baseUrl = config.baseUrl?.replace(/\/+$/, '') ?? 'http://localhost:11434'
      const vectors: number[][] = []
      for (const text of input) {
        const payload = await postEmbeddingJson<{ embedding: number[] }>({
          url: `${baseUrl}/api/embeddings`,
          headers: { 'content-type': 'application/json' },
          body: { model: config.model, prompt: text },
          provider: 'Ollama',
          allowlist: effectiveAllowlist
        })
        vectors.push(payload.embedding)
      }
      return assertDimensions(vectors, config.dimensions)
    }
  }
}

export function modelKey(
  config: Pick<EmbeddingConfig, 'provider' | 'model' | 'dimensions'>
): string {
  return `${config.provider}:${config.model}:${config.dimensions}`
}

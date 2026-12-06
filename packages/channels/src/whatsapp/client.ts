import { createSsrfSafeFetch, safeOutboundFetch } from '@subiza/auth'
import type { WhatsAppCloudConfig, WhatsAppSendResult, WhatsAppTemplateSummary } from './types'

type Fetcher = typeof fetch
const MAX_WHATSAPP_MEDIA_BYTES = 25 * 1024 * 1024

function extractVariables(text: string): string[] {
  return [
    ...new Set(
      [...text.matchAll(/\{\{\s*(\w+)\s*\}\}/g)]
        .map((m) => m[1])
        .filter((v): v is string => Boolean(v))
    )
  ]
}

/** Small dependency-free Meta Cloud API client; fetch is injectable for deterministic tests. */
export function createWhatsAppCloudClient({
  config,
  fetcher,
  allowlist
}: {
  config: WhatsAppCloudConfig
  fetcher?: Fetcher
  allowlist?: string | undefined
}) {
  const effectiveAllowlist = allowlist ?? process.env.SUBIZA_SSRF_ALLOWLIST
  const resolvedFetcher: Fetcher =
    fetcher ?? (createSsrfSafeFetch({ allowlist: effectiveAllowlist, maxRedirects: 0 }) as Fetcher)

  async function request<T>(
    path: string,
    init: { method?: string; body?: unknown } = {}
  ): Promise<T> {
    const base = config.apiBaseUrl.replace(/\/+$/, '')
    const requestInit: RequestInit = {
      method: init.method ?? 'GET',
      headers: {
        authorization: `Bearer ${config.accessToken}`,
        ...(init.body !== undefined ? { 'content-type': 'application/json' } : {})
      },
      signal: AbortSignal.timeout(15_000)
    }
    if (init.body !== undefined) requestInit.body = JSON.stringify(init.body)
    const res = await resolvedFetcher(
      `${base}/${config.apiVersion}/${path.replace(/^\/+/, '')}`,
      requestInit
    )
    if (!res.ok) {
      const text = await res.text().catch(() => '')
      throw new Error(`WhatsApp Cloud API ${res.status}: ${text.slice(0, 400)}`)
    }
    return (await res.json()) as T
  }

  async function sendMessage(payload: Record<string, unknown>): Promise<WhatsAppSendResult> {
    const result = await request<{ messages?: Array<{ id?: string }> }>(
      `${config.phoneNumberId}/messages`,
      {
        method: 'POST',
        body: { messaging_product: 'whatsapp', ...payload }
      }
    )
    return { waMessageId: result.messages?.[0]?.id ?? '' }
  }

  return {
    config,
    sendTextMessage({ to, text }: { to: string; text: string }) {
      return sendMessage({ to, type: 'text', text: { body: text.slice(0, 4096) } })
    },
    sendTemplateMessage({
      to,
      templateName,
      language = config.defaultTemplateLanguage,
      bodyVariables = []
    }: {
      to: string
      templateName: string
      language?: string | undefined
      bodyVariables?: string[] | undefined
    }) {
      return sendMessage({
        to,
        type: 'template',
        template: {
          name: templateName,
          language: { code: language },
          components:
            bodyVariables.length > 0
              ? [
                  {
                    type: 'body',
                    parameters: bodyVariables.map((value) => ({
                      type: 'text',
                      text: value.slice(0, 1024)
                    }))
                  }
                ]
              : []
        }
      })
    },
    async downloadMedia(
      mediaId: string
    ): Promise<{ bytes: Uint8Array; mimeType: string; filename: string }> {
      const meta = await request<{ url?: string; mime_type?: string }>(mediaId)
      if (!meta.url) throw new Error('WhatsApp media metadata did not include a download URL')
      if (fetcher) {
        const mediaRes = await fetcher(meta.url, {
          headers: { authorization: `Bearer ${config.accessToken}` },
          redirect: 'error',
          signal: AbortSignal.timeout(15_000)
        })
        if (!mediaRes.ok) throw new Error(`WhatsApp media download failed (${mediaRes.status})`)
        const contentLength = Number(mediaRes.headers.get('content-length') ?? '0')
        if (Number.isFinite(contentLength) && contentLength > MAX_WHATSAPP_MEDIA_BYTES) {
          throw new Error('WhatsApp media exceeds maximum allowed size')
        }
        const bytes = new Uint8Array(await mediaRes.arrayBuffer())
        if (bytes.byteLength > MAX_WHATSAPP_MEDIA_BYTES) {
          throw new Error('WhatsApp media exceeds maximum allowed size')
        }
        return {
          bytes,
          mimeType:
            meta.mime_type ?? mediaRes.headers.get('content-type') ?? 'application/octet-stream',
          filename: mediaId
        }
      }
      const { response, bytes } = await safeOutboundFetch(meta.url, {
        headers: { authorization: `Bearer ${config.accessToken}` },
        allowlist: effectiveAllowlist,
        maxBytes: MAX_WHATSAPP_MEDIA_BYTES,
        maxRedirects: 2,
        timeoutMs: 15_000
      })
      if (!response.ok) throw new Error(`WhatsApp media download failed (${response.status})`)
      return {
        bytes,
        mimeType:
          meta.mime_type ?? response.headers.get('content-type') ?? 'application/octet-stream',
        filename: mediaId
      }
    },
    async listTemplates(): Promise<WhatsAppTemplateSummary[]> {
      const result = await request<{ data?: Array<Record<string, unknown>> }>(
        `${config.businessAccountId}/message_templates?limit=100`
      )
      return (result.data ?? [])
        .map((row) => {
          const components = Array.isArray(row.components) ? row.components : []
          const body = components.find((component) => {
            const item = component as Record<string, unknown>
            return item.type === 'BODY'
          }) as Record<string, unknown> | undefined
          const bodyText = typeof body?.text === 'string' ? body.text : ''
          return {
            name: String(row.name ?? ''),
            language: String(row.language ?? config.defaultTemplateLanguage),
            category: String(row.category ?? 'utility').toLowerCase(),
            status: String(row.status ?? 'unknown').toLowerCase(),
            bodyText,
            components,
            variables: extractVariables(bodyText)
          }
        })
        .filter((template) => template.name.length > 0)
    }
  }
}

export type WhatsAppCloudClient = ReturnType<typeof createWhatsAppCloudClient>

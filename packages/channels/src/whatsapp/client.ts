import type { WhatsAppCloudConfig, WhatsAppSendResult, WhatsAppTemplateSummary } from './types'

type Fetcher = typeof fetch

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
  fetcher = fetch
}: {
  config: WhatsAppCloudConfig
  fetcher?: Fetcher
}) {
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
      }
    }
    if (init.body !== undefined) requestInit.body = JSON.stringify(init.body)
    const res = await fetcher(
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
      const mediaRes = await fetcher(meta.url, {
        headers: { authorization: `Bearer ${config.accessToken}` }
      })
      if (!mediaRes.ok) throw new Error(`WhatsApp media download failed (${mediaRes.status})`)
      return {
        bytes: new Uint8Array(await mediaRes.arrayBuffer()),
        mimeType:
          meta.mime_type ?? mediaRes.headers.get('content-type') ?? 'application/octet-stream',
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

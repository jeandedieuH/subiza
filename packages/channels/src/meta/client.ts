import { createSsrfSafeFetch } from '@subiza/auth'
import type { MetaConnectionConfig, MetaSendResult } from './types'

type Fetcher = typeof fetch

/** Dependency-free Meta Graph API client with injectable fetch for deterministic contract tests. */
export function createMetaClient({
  config,
  fetcher
}: {
  config: MetaConnectionConfig
  fetcher?: Fetcher
}) {
  const resolvedFetcher =
    fetcher ??
    (createSsrfSafeFetch({
      allowlist: process.env.SUBIZA_SSRF_ALLOWLIST,
      maxRedirects: 0
    }) as Fetcher)
  const apiVersion = config.apiVersion ?? 'v22.0'
  const baseUrl = (config.apiBaseUrl ?? 'https://graph.facebook.com').replace(/\/+$/, '')

  async function request<T>(
    path: string,
    init: { method?: string; body?: unknown } = {}
  ): Promise<T> {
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
      `${baseUrl}/${apiVersion}/${path.replace(/^\/+/, '')}`,
      requestInit
    )
    if (!res.ok) {
      const text = await res.text().catch(() => '')
      throw new Error(`Meta Graph API ${res.status}: ${text.slice(0, 400)}`)
    }
    return (await res.json()) as T
  }

  async function sendPayload(body: Record<string, unknown>): Promise<MetaSendResult> {
    const result = await request<{ message_id?: string; recipient_id?: string }>('me/messages', {
      method: 'POST',
      body: { messaging_type: 'RESPONSE', ...body }
    })
    return {
      externalMessageId: result.message_id ?? '',
      recipientId:
        result.recipient_id ??
        String((body.recipient as Record<string, unknown> | undefined)?.id ?? '')
    }
  }

  return {
    config,
    sendTextMessage({
      recipientId,
      text,
      replyToExternalMessageId
    }: {
      recipientId: string
      text: string
      replyToExternalMessageId?: string | undefined
    }): Promise<MetaSendResult> {
      // Keep provider-specific DM text caps deterministic before hitting the Graph API.
      const maxLength = config.provider === 'instagram' ? 1000 : 2000
      return sendPayload({
        recipient: { id: recipientId },
        ...(replyToExternalMessageId ? { reply_to: { mid: replyToExternalMessageId } } : {}),
        message: { text: text.slice(0, maxLength) }
      })
    },
    sendAttachmentMessage({
      recipientId,
      attachmentType,
      attachmentUrl,
      replyToExternalMessageId
    }: {
      recipientId: string
      attachmentType: 'image' | 'video' | 'audio' | 'file'
      attachmentUrl: string
      replyToExternalMessageId?: string | undefined
    }): Promise<MetaSendResult> {
      return sendPayload({
        recipient: { id: recipientId },
        ...(replyToExternalMessageId ? { reply_to: { mid: replyToExternalMessageId } } : {}),
        message: {
          attachment: {
            type: attachmentType,
            payload: { url: attachmentUrl, is_reusable: true }
          }
        }
      })
    },
    async verifyConnection(): Promise<{ ok: boolean; error?: string }> {
      try {
        await request(`${config.pageId}?fields=id,name`)
        return { ok: true }
      } catch (error) {
        return {
          ok: false,
          error: error instanceof Error ? error.message : 'Meta verification failed'
        }
      }
    }
  }
}

export type MetaClient = ReturnType<typeof createMetaClient>

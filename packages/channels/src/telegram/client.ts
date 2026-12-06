import { createSsrfSafeFetch } from '@subiza/auth'
import type { TelegramConnectionConfig, TelegramSendResult } from './types'

type Fetcher = typeof fetch

/** Small Telegram Bot API client; outbound media is URL-based so sending stays memory-efficient. */
export function createTelegramClient({
  config,
  fetcher
}: {
  config: TelegramConnectionConfig
  fetcher?: Fetcher
}) {
  const resolvedFetcher =
    fetcher ??
    (createSsrfSafeFetch({
      allowlist: process.env.SUBIZA_SSRF_ALLOWLIST,
      maxRedirects: 0
    }) as Fetcher)
  const base = (config.apiBaseUrl ?? 'https://api.telegram.org').replace(/\/+$/, '')
  const apiRoot = `${base}/bot${config.botToken}`

  async function request<T>(method: string, body?: Record<string, unknown>): Promise<T> {
    const res = await resolvedFetcher(`${apiRoot}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(15_000)
    })
    const payload = (await res.json().catch(() => null)) as {
      ok?: boolean
      result?: T
      description?: string
    } | null
    if (!res.ok || payload?.ok === false) {
      throw new Error(
        `Telegram API ${method} failed: ${payload?.description ?? `HTTP ${res.status}`}`
      )
    }
    return (payload?.result ?? ({} as T)) as T
  }

  function replyParameters(replyToExternalMessageId?: string) {
    const id = Number(replyToExternalMessageId)
    return Number.isFinite(id) ? { reply_parameters: { message_id: id } } : {}
  }

  return {
    config,
    async verifyConnection(): Promise<{
      ok: boolean
      username?: string | undefined
      error?: string
    }> {
      try {
        const me = await request<{ id?: number; username?: string }>('getMe', {})
        return { ok: Boolean(me.id), username: me.username }
      } catch (error) {
        return {
          ok: false,
          error: error instanceof Error ? error.message : 'Telegram verification failed'
        }
      }
    },
    setWebhook({ url, secretToken }: { url: string; secretToken?: string | undefined }) {
      return request<true>('setWebhook', {
        url,
        secret_token: secretToken ?? config.webhookSecretToken,
        allowed_updates: ['message', 'edited_message', 'channel_post'],
        drop_pending_updates: false
      })
    },
    async sendTextMessage({
      chatId,
      text,
      replyToExternalMessageId
    }: {
      chatId: string
      text: string
      replyToExternalMessageId?: string | undefined
    }): Promise<TelegramSendResult> {
      const result = await request<{ message_id?: number }>('sendMessage', {
        chat_id: chatId,
        text: text.slice(0, 4096),
        ...replyParameters(replyToExternalMessageId)
      })
      return { externalMessageId: String(result.message_id ?? ''), chatId }
    },
    async sendMediaByUrl({
      chatId,
      mediaType,
      url,
      caption,
      replyToExternalMessageId
    }: {
      chatId: string
      mediaType: 'photo' | 'video' | 'audio' | 'voice' | 'document'
      url: string
      caption?: string | undefined
      replyToExternalMessageId?: string | undefined
    }): Promise<TelegramSendResult> {
      const method = `send${mediaType.charAt(0).toUpperCase()}${mediaType.slice(1)}`
      const result = await request<{ message_id?: number }>(method, {
        chat_id: chatId,
        [mediaType]: url,
        ...(caption ? { caption: caption.slice(0, 1024) } : {}),
        ...replyParameters(replyToExternalMessageId)
      })
      return { externalMessageId: String(result.message_id ?? ''), chatId }
    },
    async getFilePath(fileId: string): Promise<string | null> {
      const result = await request<{ file_path?: string }>('getFile', { file_id: fileId })
      return result.file_path ?? null
    },
    getFileDownloadUrl(filePath: string): string {
      return `${base}/file/bot${config.botToken}/${filePath.replace(/^\/+/, '')}`
    }
  }
}

export type TelegramClient = ReturnType<typeof createTelegramClient>

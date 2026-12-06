import { createSsrfSafeFetch } from '@subiza/auth'
import type { TwilioSendResult, TwilioSmsConnectionConfig } from './types'

type Fetcher = typeof fetch

/** Minimal Twilio REST client using form-encoded requests and injectable fetch for tests. */
export function createTwilioSmsClient({
  config,
  fetcher
}: {
  config: TwilioSmsConnectionConfig
  fetcher?: Fetcher
}) {
  const resolvedFetcher =
    fetcher ??
    (createSsrfSafeFetch({
      allowlist: process.env.SUBIZA_SSRF_ALLOWLIST,
      maxRedirects: 0
    }) as Fetcher)
  const base = (config.apiBaseUrl ?? 'https://api.twilio.com').replace(/\/+$/, '')
  const authorization = `Basic ${Buffer.from(`${config.accountSid}:${config.authToken}`).toString('base64')}`

  return {
    config,
    async sendSms({
      to,
      text,
      mediaUrls = []
    }: {
      to: string
      text: string
      mediaUrls?: string[] | undefined
    }): Promise<TwilioSendResult> {
      const form = new URLSearchParams()
      form.set('To', to)
      form.set('From', config.fromNumber)
      form.set('Body', text.slice(0, 1600))
      if (config.statusCallbackUrl) form.set('StatusCallback', config.statusCallbackUrl)
      for (const mediaUrl of mediaUrls.slice(0, 10)) form.append('MediaUrl', mediaUrl)

      const res = await resolvedFetcher(
        `${base}/2010-04-01/Accounts/${encodeURIComponent(config.accountSid)}/Messages.json`,
        {
          method: 'POST',
          headers: {
            authorization,
            'content-type': 'application/x-www-form-urlencoded'
          },
          body: form.toString(),
          signal: AbortSignal.timeout(15_000)
        }
      )
      const payload = (await res.json().catch(() => null)) as {
        sid?: string
        status?: string
        message?: string
      } | null
      if (!res.ok) {
        throw new Error(`Twilio SMS send failed: ${payload?.message ?? `HTTP ${res.status}`}`)
      }
      return { externalMessageId: payload?.sid ?? '', status: payload?.status ?? 'queued' }
    },
    async verifyConnection(): Promise<{ ok: boolean; error?: string }> {
      try {
        const res = await resolvedFetcher(
          `${base}/2010-04-01/Accounts/${encodeURIComponent(config.accountSid)}.json`,
          { headers: { authorization }, signal: AbortSignal.timeout(15_000) }
        )
        if (!res.ok) throw new Error(`Twilio verification failed (${res.status})`)
        return { ok: true }
      } catch (error) {
        return {
          ok: false,
          error: error instanceof Error ? error.message : 'Twilio verification failed'
        }
      }
    }
  }
}

export type TwilioSmsClient = ReturnType<typeof createTwilioSmsClient>

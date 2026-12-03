import type { KeyRingConfig } from '@subiza/auth'
import { channelConnections, type DbClients, eq } from '@subiza/db'
import { safeParsePublicId } from '@subiza/shared'
import { Elysia } from 'elysia'
import { z } from 'zod'
import type { RealtimeHub } from '../../libs/realtime-hub'
import {
  decryptConnectionConfig,
  ingestExternalMessage,
  verifyDiscordSignature,
  verifySlackSignature
} from './sync'

const paramsSchema = z.object({ connectionId: z.string().min(1) })

async function loadConnection(dbClients: DbClients, connectionId: string) {
  const uuid = safeParsePublicId('channelConnection', connectionId) ?? connectionId
  if (!/^[0-9a-f-]{36}$/i.test(uuid)) return null
  const [row] = await dbClients.adminDb
    .select()
    .from(channelConnections)
    .where(eq(channelConnections.id, uuid))
    .limit(1)
  return row ?? null
}

function jsonResponse(payload: unknown, statusCode = 200) {
  return new Response(JSON.stringify(payload), {
    status: statusCode,
    headers: { 'content-type': 'application/json' }
  })
}

export function createIntegrationWebhooksModule({
  dbClients,
  keyConfig,
  realtimeHub
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  realtimeHub: RealtimeHub
}) {
  return new Elysia({
    name: 'module:integration-webhooks',
    prefix: '/api/v1/integrations/webhooks'
  }).post('/:connectionId', { params: paramsSchema }, async ({ params, request }) => {
    const connection = await loadConnection(dbClients, params.connectionId)
    if (!connection) return jsonResponse({ error: 'Connection not found' }, 404)
    const rawBody = await request.text()

    if (connection.provider === 'slack') {
      const config = decryptConnectionConfig<{ signingSecret: string; botToken: string }>(
        connection,
        keyConfig
      )
      const valid = verifySlackSignature({
        signingSecret: config.signingSecret,
        timestamp: request.headers.get('x-slack-request-timestamp'),
        signature: request.headers.get('x-slack-signature'),
        body: rawBody
      })
      if (!valid) return jsonResponse({ error: 'Invalid Slack signature' }, 401)

      const payload = JSON.parse(rawBody) as {
        type?: string
        challenge?: string
        event?: {
          type?: string
          subtype?: string
          bot_id?: string
          channel?: string
          user?: string
          text?: string
          ts?: string
          thread_ts?: string
        }
      }
      if (payload.type === 'url_verification') return jsonResponse({ challenge: payload.challenge })
      const event = payload.event
      if (
        payload.type === 'event_callback' &&
        event?.type === 'message' &&
        !event.subtype &&
        !event.bot_id &&
        event.channel &&
        event.user &&
        event.text?.trim() &&
        event.ts
      ) {
        const result = await ingestExternalMessage({
          dbClients,
          realtimeHub,
          workspaceId: connection.workspaceId,
          provider: 'slack',
          connectionId: connection.id,
          channelId: event.channel,
          threadId: event.thread_ts ?? event.ts,
          messageId: event.ts,
          authorId: event.user,
          authorName: `Slack user ${event.user}`,
          bodyMarkdown: event.text,
          authorMeta: { slackUserId: event.user }
        })
        return jsonResponse({ ok: true, deduplicated: result.deduplicated })
      }
      return jsonResponse({ ok: true, ignored: true })
    }

    if (connection.provider === 'discord') {
      const config = decryptConnectionConfig<{ publicKey?: string; botToken: string }>(
        connection,
        keyConfig
      )
      if (!config.publicKey)
        return jsonResponse({ error: 'Discord public key is not configured' }, 400)
      const valid = verifyDiscordSignature({
        publicKey: config.publicKey,
        timestamp: request.headers.get('x-signature-timestamp'),
        signature: request.headers.get('x-signature-ed25519'),
        body: rawBody
      })
      if (!valid) return jsonResponse({ error: 'Invalid Discord signature' }, 401)

      const payload = JSON.parse(rawBody) as {
        type?: number
        id?: string
        channel_id?: string
        data?: { name?: string; options?: Array<{ name?: string; value?: unknown }> }
        member?: { user?: { id?: string; username?: string; global_name?: string } }
        user?: { id?: string; username?: string; global_name?: string }
      }
      if (payload.type === 1) return jsonResponse({ type: 1 })

      // Optional application-command path: normal channel messages are covered by the REST poller,
      // while /subiza gives teams an immediate way to open a ticket from Discord interactions.
      if (payload.type === 2 && payload.channel_id) {
        const user = payload.member?.user ?? payload.user
        const text = payload.data?.options?.find((option) => option.name === 'message')?.value
        if (!user?.id || typeof text !== 'string' || !text.trim()) {
          return jsonResponse({ type: 4, data: { content: 'Missing message text.', flags: 64 } })
        }
        const result = await ingestExternalMessage({
          dbClients,
          realtimeHub,
          workspaceId: connection.workspaceId,
          provider: 'discord',
          connectionId: connection.id,
          channelId: payload.channel_id,
          messageId: payload.id ?? crypto.randomUUID(),
          authorId: user.id,
          authorName: user.global_name ?? user.username ?? 'Discord user',
          bodyMarkdown: text,
          authorMeta: { username: user.username }
        })
        return jsonResponse({
          type: 4,
          data: {
            content: result.deduplicated ? 'Ticket already exists.' : 'Ticket created in Subiza.',
            flags: 64
          }
        })
      }
      return jsonResponse({ type: 4, data: { content: 'Unsupported interaction.', flags: 64 } })
    }

    return jsonResponse({ error: 'Provider webhook is not supported by this endpoint' }, 400)
  })
}

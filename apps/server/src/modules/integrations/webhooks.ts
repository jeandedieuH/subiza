import { createHmac, timingSafeEqual } from 'node:crypto'
import type { KeyRingConfig } from '@subiza/auth'
import {
  and,
  channelConnections,
  conversations,
  type DbClients,
  eq,
  externalThreadLinks,
  timelineEvents,
  withWorkspace
} from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import { generateUuidV7, safeParsePublicId } from '@subiza/shared'
import { Elysia } from 'elysia'
import { z } from 'zod'
import { workspaceHasFeature } from '../../libs/entitlements'
import type { RealtimeHub } from '../../libs/realtime-hub'
import { allocateWorkspaceSeq } from '../conversations/sequence'
import { loadConversationSummary, mapTimelineEventRow } from '../conversations/service'
import {
  decryptConnectionConfig,
  ingestExternalMessage,
  resolveSlackUserName,
  verifyDiscordSignature,
  verifySlackSignature
} from './sync'

const paramsSchema = z.object({ connectionId: z.string().min(1) })

function safeEqualHex(left: string, right: string): boolean {
  const a = Buffer.from(left.toLowerCase(), 'utf8')
  const b = Buffer.from(right.toLowerCase(), 'utf8')
  return a.length === b.length && timingSafeEqual(a, b)
}

function parseJsonBody<T>(rawBody: string): T | null {
  try {
    return JSON.parse(rawBody) as T
  } catch {
    return null
  }
}

async function recordIssueWebhookUpdate({
  dbClients,
  realtimeHub,
  workspaceId,
  provider,
  externalId,
  nextStatus,
  externalUrl,
  summaryText
}: {
  dbClients: DbClients
  realtimeHub: RealtimeHub
  workspaceId: string
  provider: 'github' | 'linear'
  externalId: string
  nextStatus?: string | undefined
  externalUrl?: string | undefined
  summaryText: string
}) {
  const updatedEvents = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const links = await tx
      .select()
      .from(externalThreadLinks)
      .where(
        and(
          eq(externalThreadLinks.workspaceId, workspaceId),
          eq(externalThreadLinks.provider, provider),
          eq(externalThreadLinks.externalId, externalId)
        )
      )
    if (links.length === 0) return []

    const now = new Date()
    const events: Array<{
      event: typeof timelineEvents.$inferSelect
      summary: Awaited<ReturnType<typeof loadConversationSummary>>
    }> = []

    for (const link of links) {
      await tx
        .update(externalThreadLinks)
        .set({
          ...(nextStatus !== undefined ? { status: nextStatus } : {}),
          ...(externalUrl !== undefined ? { externalUrl } : {}),
          updatedAt: now
        })
        .where(eq(externalThreadLinks.id, link.id))

      const seqNum = await allocateWorkspaceSeq({ tx, workspaceId })
      const eventId = generateUuidV7()
      const [event] = await tx
        .insert(timelineEvents)
        .values({
          id: eventId,
          workspaceId,
          conversationId: link.conversationId,
          seqNum,
          actorType: 'system',
          actorId: null,
          actorName: provider === 'github' ? 'GitHub' : 'Linear',
          eventType: 'issue_link',
          visibility: 'internal',
          bodyMarkdown: summaryText,
          channelMetaJson: {
            provider,
            externalId,
            externalUrl: externalUrl ?? link.externalUrl,
            status: nextStatus ?? link.status
          },
          createdAt: now
        })
        .returning()

      await tx
        .update(conversations)
        .set({
          lastEventId: eventId,
          lastEventAt: now,
          updatedAt: now
        })
        .where(
          and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, link.conversationId))
        )

      if (event) {
        const summary = await loadConversationSummary({
          tx,
          workspaceId,
          conversationId: link.conversationId
        })
        events.push({ event, summary })
      }
    }
    return events
  })

  for (const item of updatedEvents) {
    await realtimeHub.publishTimelineEvent({
      workspaceId,
      event: mapTimelineEventRow(item.event)
    })
    if (item.summary) {
      await realtimeHub.publishConversationUpdated({ workspaceId, conversation: item.summary })
    }
  }
  return updatedEvents.length
}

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
  realtimeHub,
  env
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  realtimeHub: RealtimeHub
  env: Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE' | 'ADMIN_ALLOWLIST_EMAILS'>
}) {
  return new Elysia({
    name: 'module:integration-webhooks',
    prefix: '/api/v1/integrations/webhooks'
  }).post(
    '/:connectionId',
    { parse: 'none', params: paramsSchema },
    async ({ params, request }) => {
      const connection = await loadConnection(dbClients, params.connectionId)
      if (connection?.status !== 'active') {
        return jsonResponse({ error: 'Connection not found' }, 404)
      }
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

        const payload = parseJsonBody<{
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
        }>(rawBody)
        if (!payload) return jsonResponse({ error: 'Invalid Slack JSON payload' }, 400)
        if (payload.type === 'url_verification')
          return jsonResponse({ challenge: payload.challenge })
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
          const resolvedName = config.botToken
            ? await resolveSlackUserName(config.botToken, event.user)
            : null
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
            authorName: resolvedName ?? `Slack user ${event.user}`,
            bodyMarkdown: event.text,
            authorMeta: { slackUserId: event.user },
            env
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

        const payload = parseJsonBody<{
          type?: number
          id?: string
          channel_id?: string
          data?: { name?: string; options?: Array<{ name?: string; value?: unknown }> }
          member?: { user?: { id?: string; username?: string; global_name?: string } }
          user?: { id?: string; username?: string; global_name?: string }
        }>(rawBody)
        if (!payload) return jsonResponse({ error: 'Invalid Discord JSON payload' }, 400)
        if (payload.type === 1) return jsonResponse({ type: 1 })

        // Optional application-command path: normal channel messages are covered by the REST poller,
        // while /subiza gives teams an immediate way to open a ticket from Discord interactions.
        if (payload.type === 2 && payload.channel_id) {
          const user = payload.member?.user ?? payload.user
          const text = payload.data?.options?.find((option) => option.name === 'message')?.value
          if (!user?.id || typeof text !== 'string' || !text.trim()) {
            return jsonResponse({ type: 4, data: { content: 'Missing message text.', flags: 64 } })
          }
          const allowed = env
            ? await workspaceHasFeature({
                dbClients,
                workspaceId: connection.workspaceId,
                env,
                feature: 'integrations'
              })
            : true
          if (!allowed) {
            return jsonResponse({
              type: 4,
              data: {
                content: 'Discord integration requires the Growth plan or higher.',
                flags: 64
              }
            })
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
            authorMeta: { username: user.username },
            env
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

      if (connection.provider === 'github') {
        if (
          env &&
          !(await workspaceHasFeature({
            dbClients,
            workspaceId: connection.workspaceId,
            env,
            feature: 'integrations'
          }))
        ) {
          return jsonResponse({ error: 'Integrations require Growth plan or higher' }, 403)
        }
        const config = decryptConnectionConfig<{ webhookSecret?: string }>(connection, keyConfig)
        const signature = request.headers.get('x-hub-signature-256')
        if (!config.webhookSecret || !signature?.startsWith('sha256=')) {
          return jsonResponse({ error: 'Invalid GitHub webhook signature' }, 401)
        }
        const expected = createHmac('sha256', config.webhookSecret)
          .update(rawBody, 'utf8')
          .digest('hex')
        if (!safeEqualHex(expected, signature.slice('sha256='.length))) {
          return jsonResponse({ error: 'Invalid GitHub webhook signature' }, 401)
        }

        const payload = parseJsonBody<{
          action?: string
          issue?: { number?: number; state?: string; title?: string; html_url?: string }
        }>(rawBody)
        if (!payload) return jsonResponse({ error: 'Invalid GitHub JSON payload' }, 400)
        const eventType = request.headers.get('x-github-event')
        if (eventType === 'issues' && payload.issue?.number !== undefined) {
          const externalId = String(payload.issue.number)
          const nextStatus = payload.issue.state
          const action = payload.action ?? 'updated'
          const updatedCount = await recordIssueWebhookUpdate({
            dbClients,
            realtimeHub,
            workspaceId: connection.workspaceId,
            provider: 'github',
            externalId,
            nextStatus,
            externalUrl: payload.issue.html_url,
            summaryText: `GitHub issue #${externalId} ${action}${nextStatus ? ` (state: ${nextStatus})` : ''}`
          })
          return jsonResponse({ ok: true, updated: updatedCount })
        }
        return jsonResponse({ ok: true, ignored: true })
      }

      if (connection.provider === 'linear') {
        if (
          env &&
          !(await workspaceHasFeature({
            dbClients,
            workspaceId: connection.workspaceId,
            env,
            feature: 'integrations'
          }))
        ) {
          return jsonResponse({ error: 'Integrations require Growth plan or higher' }, 403)
        }
        const config = decryptConnectionConfig<{ webhookSecret?: string }>(connection, keyConfig)
        const signature = request.headers.get('linear-signature')
        if (!config.webhookSecret || !signature) {
          return jsonResponse({ error: 'Invalid Linear webhook signature' }, 401)
        }
        const expected = createHmac('sha256', config.webhookSecret)
          .update(rawBody, 'utf8')
          .digest('hex')
        if (!safeEqualHex(expected, signature)) {
          return jsonResponse({ error: 'Invalid Linear webhook signature' }, 401)
        }

        const payload = parseJsonBody<{
          type?: string
          action?: string
          webhookTimestamp?: number
          data?: {
            identifier?: string
            url?: string
            state?: { name?: string }
          }
        }>(rawBody)
        if (!payload) return jsonResponse({ error: 'Invalid Linear JSON payload' }, 400)
        if (
          typeof payload.webhookTimestamp === 'number' &&
          Math.abs(Date.now() - payload.webhookTimestamp) > 300_000
        ) {
          return jsonResponse({ error: 'Stale Linear webhook timestamp' }, 401)
        }
        if (payload.type === 'Issue' && payload.data?.identifier) {
          const externalId = payload.data.identifier
          const nextStatus = payload.data.state?.name
          const action = payload.action ?? 'updated'
          const updatedCount = await recordIssueWebhookUpdate({
            dbClients,
            realtimeHub,
            workspaceId: connection.workspaceId,
            provider: 'linear',
            externalId,
            nextStatus,
            externalUrl: payload.data.url,
            summaryText: `Linear issue ${externalId} ${action}${nextStatus ? ` (status: ${nextStatus})` : ''}`
          })
          return jsonResponse({ ok: true, updated: updatedCount })
        }
        return jsonResponse({ ok: true, ignored: true })
      }

      return jsonResponse({ error: 'Provider webhook is not supported by this endpoint' }, 400)
    }
  )
}

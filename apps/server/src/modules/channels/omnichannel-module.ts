import { timingSafeEqual } from 'node:crypto'
import type { KeyRingConfig } from '@subiza/auth'
import {
  type ApiChannelConnectionConfig,
  createTelegramClient,
  type MetaConnectionConfig,
  normalizeApiChannelInboundMessage,
  parseFormEncodedBody,
  parseMetaWebhookPayload,
  parseTelegramWebhookPayload,
  parseTwilioInboundSms,
  parseTwilioStatusCallback,
  type TelegramConnectionConfig,
  type TwilioSmsConnectionConfig,
  verifyApiChannelSignature,
  verifyMetaSignature,
  verifyTelegramSecretToken,
  verifyTwilioSignature
} from '@subiza/channels'
import { channelConnections, type DbClients, eq } from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import { flexibleIdSchema, safeParsePublicId } from '@subiza/shared'
import { Elysia } from 'elysia'
import { z } from 'zod'
import { featureError, workspaceHasFeature } from '../../libs/entitlements'
import type { RealtimeHub } from '../../libs/realtime-hub'
import type { createAuthPlugin } from '../../plugins/auth'
import { requireWorkspaceAccess } from '../workspaces/service'
import {
  createOmnichannelConnection,
  decryptChannelConnectionConfig,
  deleteOmnichannelConnection,
  findOmnichannelConnection,
  ingestOmnichannelMessage,
  listOmnichannelConnections,
  OMNICHANNEL_PROVIDERS,
  testOmnichannelConnection,
  updateOmnichannelDeliveryStatus
} from './omnichannel-service'

const metaConfigSchema = z.object({
  accessToken: z.string().trim().min(1),
  appSecret: z.string().trim().min(1),
  webhookVerifyToken: z.string().trim().min(1),
  pageId: z.string().trim().min(1).optional(),
  instagramAccountId: z.string().trim().min(1).optional(),
  apiVersion: z.string().trim().min(1).optional()
})

const telegramConfigSchema = z.object({
  botToken: z.string().trim().min(1),
  webhookSecretToken: z.string().trim().min(8).optional(),
  autoRegisterWebhook: z.boolean().optional()
})

const twilioConfigSchema = z.object({
  accountSid: z.string().trim().min(1),
  authToken: z.string().trim().min(1),
  fromNumber: z.string().trim().min(4),
  messagingServiceSid: z.string().trim().min(1).optional()
})

const apiChannelConfigSchema = z.object({
  callbackUrl: z.string().trim().url(),
  signingSecret: z.string().trim().min(8).optional(),
  inboundSecret: z.string().trim().min(8).optional()
})

function validateProviderConfig(provider: string, config: Record<string, unknown>) {
  if (provider === 'instagram' || provider === 'facebook_messenger') {
    return metaConfigSchema.safeParse(config)
  }
  if (provider === 'telegram') return telegramConfigSchema.safeParse(config)
  if (provider === 'twilio_sms') return twilioConfigSchema.safeParse(config)
  return apiChannelConfigSchema.safeParse(config)
}

const errorModel = z.object({ error: z.string() })
const connectionSummaryModel = z.object({
  id: z.string(),
  workspaceId: z.string(),
  provider: z.string(),
  name: z.string(),
  status: z.string(),
  details: z.record(z.string(), z.string()),
  webhookUrl: z.string().nullable(),
  lastHealthCheckAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string()
})

const model = {
  workspaceParams: z.object({ workspaceId: flexibleIdSchema('workspace') }),
  connectionParams: z.object({
    workspaceId: flexibleIdSchema('workspace'),
    connectionId: flexibleIdSchema('channelConnection')
  }),
  listResponse: z.object({ connections: z.array(connectionSummaryModel) }),
  createBody: z.object({
    provider: z.enum(OMNICHANNEL_PROVIDERS),
    name: z.string().trim().min(1).max(120),
    config: z.record(z.string(), z.unknown())
  }),
  createResponse: z.object({
    connection: connectionSummaryModel.extend({
      createdSecrets: z.record(z.string(), z.string()).optional()
    })
  }),
  ack: z.object({ ok: z.boolean(), deduplicated: z.boolean().optional() }),
  error: errorModel
}

function jsonResponse(payload: unknown, statusCode = 200) {
  return new Response(JSON.stringify(payload), {
    status: statusCode,
    headers: { 'content-type': 'application/json; charset=utf-8' }
  })
}

async function loadConnectionByPublicId(dbClients: DbClients, connectionId: string) {
  const uuid = safeParsePublicId('channelConnection', connectionId) ?? connectionId
  if (!/^[0-9a-f-]{36}$/i.test(uuid)) return null
  const [row] = await dbClients.adminDb
    .select()
    .from(channelConnections)
    .where(eq(channelConnections.id, uuid))
    .limit(1)
  return row ?? null
}

function providerFromMetaObject(value: unknown, fallback: MetaConnectionConfig['provider']) {
  return value === 'instagram' ? 'instagram' : fallback
}

export function createOmnichannelModule({
  dbClients,
  authPlugin,
  keyConfig,
  realtimeHub,
  env
}: {
  dbClients: DbClients
  authPlugin: ReturnType<typeof createAuthPlugin>
  keyConfig: KeyRingConfig
  realtimeHub: RealtimeHub
  env: AppEnv
}) {
  const adminRoutes = new Elysia({
    name: 'module:omnichannel:admin',
    prefix: '/api/v1/workspaces/:workspaceId/channels/omnichannel'
  })
    .use(authPlugin)
    .get(
      '/',
      {
        requireAuth: true,
        params: model.workspaceParams,
        response: { 200: model.listResponse, 401: model.error, 403: model.error }
      },
      async ({ params, user, status }) => {
        const access = await requireWorkspaceAccess({
          db: dbClients.appDb,
          workspaceId: params.workspaceId,
          userId: user.id,
          requiredRole: 'admin',
          resource: 'channels',
          env
        })
        if (!access) return status(403, { error: 'Admin role required' })
        return {
          connections: await listOmnichannelConnections({
            dbClients,
            keyConfig,
            workspaceId: params.workspaceId
          })
        }
      }
    )
    .post(
      '/',
      {
        requireAuth: true,
        params: model.workspaceParams,
        body: model.createBody,
        response: {
          201: model.createResponse,
          401: model.error,
          403: model.error,
          422: model.error
        }
      },
      async ({ params, body, user, status }) => {
        const access = await requireWorkspaceAccess({
          db: dbClients.appDb,
          workspaceId: params.workspaceId,
          userId: user.id,
          requiredRole: 'admin',
          resource: 'channels',
          env
        })
        if (!access) return status(403, { error: 'Admin role required' })
        if (
          !(await workspaceHasFeature({
            dbClients,
            workspaceId: params.workspaceId,
            env,
            feature: 'integrations'
          }))
        ) {
          return status(403, { error: featureError('integrations') })
        }
        const validated = validateProviderConfig(body.provider, body.config)
        if (!validated.success) {
          return status(422, {
            error: `Invalid ${body.provider} configuration: ${validated.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join(', ')}`
          })
        }
        const connection = await createOmnichannelConnection({
          dbClients,
          keyConfig,
          workspaceId: params.workspaceId,
          provider: body.provider,
          name: body.name,
          config: validated.data as Record<string, unknown>
        })
        if (!connection) return status(422, { error: 'Could not create channel connection' })

        // Best-effort Telegram webhook auto-registration when APP_URL is HTTPS.
        if (
          body.provider === 'telegram' &&
          (validated.data as { autoRegisterWebhook?: boolean }).autoRegisterWebhook !== false &&
          env.APP_URL.startsWith('https://') &&
          connection.webhookUrl &&
          'createdSecrets' in connection &&
          connection.createdSecrets?.webhookSecretToken
        ) {
          try {
            const client = createTelegramClient({
              config: {
                provider: 'telegram',
                botToken: String((validated.data as { botToken: string }).botToken),
                webhookSecretToken: connection.createdSecrets.webhookSecretToken
              }
            })
            await client.setWebhook({
              url: connection.webhookUrl,
              secretToken: connection.createdSecrets.webhookSecretToken
            })
          } catch {
            // Leave connection active; user still receives webhookUrl + secret to register manually.
          }
        }
        return status(201, { connection })
      }
    )
    .post(
      '/:connectionId/test',
      {
        requireAuth: true,
        params: model.connectionParams
      },
      async ({ params, user, status }) => {
        const access = await requireWorkspaceAccess({
          db: dbClients.appDb,
          workspaceId: params.workspaceId,
          userId: user.id,
          requiredRole: 'admin',
          resource: 'channels',
          env
        })
        if (!access) return status(403, { error: 'Admin role required' })
        return testOmnichannelConnection({
          dbClients,
          keyConfig,
          workspaceId: params.workspaceId,
          connectionId: params.connectionId,
          allowlist: env.SUBIZA_SSRF_ALLOWLIST
        })
      }
    )
    .delete(
      '/:connectionId',
      {
        requireAuth: true,
        params: model.connectionParams
      },
      async ({ params, user, status }) => {
        const access = await requireWorkspaceAccess({
          db: dbClients.appDb,
          workspaceId: params.workspaceId,
          userId: user.id,
          requiredRole: 'admin',
          resource: 'channels',
          env
        })
        if (!access) return status(403, { error: 'Admin role required' })
        const ok = await deleteOmnichannelConnection({
          dbClients,
          workspaceId: params.workspaceId,
          connectionId: params.connectionId
        })
        if (!ok) return status(404, { error: 'Connection not found' })
        return { deleted: true }
      }
    )

  const webhookRoutes = new Elysia({
    name: 'module:omnichannel:webhooks',
    prefix: '/api/v1/webhooks/channels'
  })
    .get('/meta/:workspaceId', async ({ params, query, status }) => {
      const workspaceId =
        safeParsePublicId('workspace', params.workspaceId) ??
        (/^[0-9a-f-]{36}$/i.test(params.workspaceId) ? params.workspaceId.toLowerCase() : null)
      if (!workspaceId) return status(404, { error: 'Workspace not found' })
      const verifyToken =
        typeof query['hub.verify_token'] === 'string' ? query['hub.verify_token'] : ''
      const challenge = typeof query['hub.challenge'] === 'string' ? query['hub.challenge'] : ''
      const candidates = [
        ...(await findOmnichannelConnection({
          dbClients,
          keyConfig,
          workspaceId,
          provider: 'instagram'
        })),
        ...(await findOmnichannelConnection({
          dbClients,
          keyConfig,
          workspaceId,
          provider: 'facebook_messenger'
        }))
      ]
      const verifyBuf = Buffer.from(verifyToken, 'utf8')
      const matches =
        verifyToken.length > 0 &&
        candidates.some(({ config }) => {
          const expected = Buffer.from(String(config.webhookVerifyToken ?? ''), 'utf8')
          return expected.length === verifyBuf.length && timingSafeEqual(expected, verifyBuf)
        })
      if (!matches || !challenge) return status(403, { error: 'Meta webhook verification failed' })
      return new Response(challenge, { headers: { 'content-type': 'text/plain' } })
    })
    .post('/meta/:workspaceId', { parse: 'none' }, async ({ params, request }) => {
      const workspaceId =
        safeParsePublicId('workspace', params.workspaceId) ??
        (/^[0-9a-f-]{36}$/i.test(params.workspaceId) ? params.workspaceId.toLowerCase() : null)
      if (!workspaceId) return jsonResponse({ error: 'Workspace not found' }, 404)
      const rawBody = await request.text()
      const signature = request.headers.get('x-hub-signature-256')
      const candidates = [
        ...(await findOmnichannelConnection({
          dbClients,
          keyConfig,
          workspaceId,
          provider: 'instagram'
        })),
        ...(await findOmnichannelConnection({
          dbClients,
          keyConfig,
          workspaceId,
          provider: 'facebook_messenger'
        }))
      ]
      let payload: unknown = null
      try {
        payload = JSON.parse(rawBody)
      } catch {
        return jsonResponse({ error: 'Invalid JSON payload' }, 400)
      }
      const verified = candidates.find(({ config }) =>
        verifyMetaSignature({
          appSecret: String(config.appSecret ?? ''),
          rawBody,
          signatureHeader: signature
        })
      )
      if (!verified) return jsonResponse({ error: 'Meta signature verification failed' }, 401)

      const configured = verified.config as unknown as MetaConnectionConfig
      const provider = providerFromMetaObject(
        (payload as { object?: unknown } | null)?.object,
        configured.provider
      )
      const normalized = parseMetaWebhookPayload({ payload, provider })
      let deduplicated = false
      for (const statusUpdate of normalized.statuses) {
        await updateOmnichannelDeliveryStatus({
          dbClients,
          realtimeHub,
          workspaceId,
          externalMessageId: statusUpdate.externalMessageId,
          status: statusUpdate.status,
          occurredAt: statusUpdate.timestamp
        })
      }
      for (const message of normalized.messages) {
        if (message.isEcho) continue
        const result = await ingestOmnichannelMessage({
          dbClients,
          env,
          realtimeHub,
          workspaceId,
          provider,
          connectionId: verified.row.id,
          externalMessageId: message.externalMessageId,
          externalContactId: message.senderId,
          externalConversationId: message.senderId,
          contactName: provider === 'instagram' ? 'Instagram user' : 'Messenger user',
          text: message.text ?? '',
          attachments: message.attachments.flatMap((attachment) =>
            attachment.url
              ? [
                  {
                    url: attachment.url,
                    filename: attachment.filename,
                    mimeType: attachment.mimeType
                  }
                ]
              : []
          ),
          replyToExternalMessageId: message.replyToExternalMessageId,
          occurredAt: message.timestamp,
          metadata: {
            storyId: message.storyId ?? null,
            isStoryMention: message.isStoryMention
          }
        })
        deduplicated ||= 'deduplicated' in result && result.deduplicated === true
      }
      return jsonResponse({ ok: true, deduplicated })
    })
    .post('/telegram/:connectionId', { parse: 'none' }, async ({ params, request }) => {
      const row = await loadConnectionByPublicId(dbClients, params.connectionId)
      if (row?.provider !== 'telegram') return jsonResponse({ error: 'Connection not found' }, 404)
      const config = decryptChannelConnectionConfig<TelegramConnectionConfig>(row, keyConfig)
      if (
        !verifyTelegramSecretToken({
          expectedSecret: config.webhookSecretToken,
          headerValue: request.headers.get('x-telegram-bot-api-secret-token')
        })
      ) {
        return jsonResponse({ error: 'Telegram secret verification failed' }, 401)
      }
      let payload: unknown = null
      try {
        payload = JSON.parse(await request.text())
      } catch {
        return jsonResponse({ error: 'Invalid JSON payload' }, 400)
      }
      let deduplicated = false
      for (const message of parseTelegramWebhookPayload(payload)) {
        // Resolve Telegram attachment download URLs best-effort so inbound media is visible to agents.
        const resolvedAttachments: Array<{
          filename: string
          mimeType: string
          sizeBytes: number
          url: string
        }> = []
        if (message.attachments.length > 0) {
          const tgClient = createTelegramClient({ config })
          for (const att of message.attachments) {
            try {
              const filePath = await tgClient.getFilePath(att.fileId)
              if (filePath) {
                resolvedAttachments.push({
                  filename: att.filename ?? filePath.split('/').pop() ?? `${att.type}.bin`,
                  mimeType: att.mimeType ?? 'application/octet-stream',
                  sizeBytes: att.fileSize ?? 0,
                  url: tgClient.getFileDownloadUrl(filePath)
                })
              }
            } catch {
              // Best-effort attachment resolution; never drop the inbound message.
            }
          }
        }
        const result = await ingestOmnichannelMessage({
          dbClients,
          env,
          realtimeHub,
          workspaceId: row.workspaceId,
          provider: 'telegram',
          connectionId: row.id,
          externalMessageId: message.externalMessageId,
          externalContactId: message.senderId,
          externalConversationId: message.chatId,
          contactName: message.senderName ?? message.username,
          text: message.text ?? '',
          attachments: resolvedAttachments,
          replyToExternalMessageId: message.replyToExternalMessageId,
          occurredAt: message.timestamp,
          metadata: {
            chatId: message.chatId,
            username: message.username ?? null,
            telegramAttachments: message.attachments
          }
        })
        deduplicated ||= 'deduplicated' in result && result.deduplicated === true
      }
      return jsonResponse({ ok: true, deduplicated })
    })
    .post('/twilio/:connectionId', { parse: 'none' }, async ({ params, request }) => {
      const row = await loadConnectionByPublicId(dbClients, params.connectionId)
      if (row?.provider !== 'twilio_sms')
        return jsonResponse({ error: 'Connection not found' }, 404)
      const config = decryptChannelConnectionConfig<TwilioSmsConnectionConfig>(row, keyConfig)
      const rawBody = await request.text()
      const form = parseFormEncodedBody(rawBody)
      const url = new URL(request.url)
      const signedUrl = `${env.APP_URL.replace(/\/+$/, '')}${url.pathname}${url.search}`
      if (
        !verifyTwilioSignature({
          authToken: config.authToken,
          url: signedUrl,
          params: form,
          signatureHeader: request.headers.get('x-twilio-signature')
        })
      ) {
        return jsonResponse({ error: 'Twilio signature verification failed' }, 401)
      }

      const statusUpdate = parseTwilioStatusCallback(form)
      if (statusUpdate) {
        await updateOmnichannelDeliveryStatus({
          dbClients,
          realtimeHub,
          workspaceId: row.workspaceId,
          externalMessageId: statusUpdate.externalMessageId,
          status:
            statusUpdate.status === 'delivered'
              ? 'delivered'
              : statusUpdate.status === 'failed' || statusUpdate.status === 'undelivered'
                ? 'failed'
                : 'sent',
          occurredAt: statusUpdate.timestamp,
          error: statusUpdate.errorCode
        })
        return jsonResponse({ ok: true })
      }

      const inbound = parseTwilioInboundSms(form)
      if (!inbound) return jsonResponse({ error: 'Invalid Twilio payload' }, 400)
      const result = await ingestOmnichannelMessage({
        dbClients,
        env,
        realtimeHub,
        workspaceId: row.workspaceId,
        provider: 'twilio_sms',
        connectionId: row.id,
        externalMessageId: inbound.externalMessageId,
        externalContactId: inbound.from,
        externalConversationId: inbound.from,
        contactPhone: inbound.from,
        contactName: inbound.from,
        text: inbound.text,
        attachments: inbound.media.map((media) => ({
          url: media.url,
          mimeType: media.contentType,
          filename: media.url.split('/').pop() ?? 'sms-media'
        })),
        occurredAt: inbound.receivedAt
      })
      return jsonResponse({
        ok: true,
        deduplicated: 'deduplicated' in result && result.deduplicated === true
      })
    })
    .post('/api/:connectionId', { parse: 'none' }, async ({ params, request }) => {
      const row = await loadConnectionByPublicId(dbClients, params.connectionId)
      if (row?.provider !== 'api_channel')
        return jsonResponse({ error: 'Connection not found' }, 404)
      const config = decryptChannelConnectionConfig<ApiChannelConnectionConfig>(row, keyConfig)
      const rawBody = await request.text()
      const timestamp = Number(request.headers.get('x-subiza-timestamp') ?? '')
      if (
        !verifyApiChannelSignature({
          secret: config.inboundSecret ?? config.signingSecret,
          timestamp,
          signature: request.headers.get('x-subiza-signature'),
          rawBody
        })
      ) {
        return jsonResponse({ error: 'API channel signature verification failed' }, 401)
      }
      let payload: unknown = null
      try {
        payload = JSON.parse(rawBody)
      } catch {
        return jsonResponse({ error: 'Invalid JSON payload' }, 400)
      }
      const inbound = normalizeApiChannelInboundMessage(payload)
      if (!inbound) return jsonResponse({ error: 'Invalid API channel payload' }, 422)
      const result = await ingestOmnichannelMessage({
        dbClients,
        env,
        realtimeHub,
        workspaceId: row.workspaceId,
        provider: 'api_channel',
        connectionId: row.id,
        externalMessageId: inbound.externalMessageId,
        externalContactId: inbound.externalContactId,
        externalConversationId: inbound.conversationExternalId,
        contactName: inbound.contactName,
        contactEmail: inbound.contactEmail,
        text: inbound.text,
        attachments: (inbound.attachments ?? []).map((attachment) => ({
          url: attachment.url,
          filename: attachment.filename,
          mimeType: attachment.mimeType
        })),
        replyToExternalMessageId: inbound.replyToExternalMessageId,
        occurredAt: inbound.timestamp
      })
      return jsonResponse({
        ok: true,
        deduplicated: 'deduplicated' in result && result.deduplicated === true
      })
    })

  return new Elysia({ name: 'module:omnichannel' }).use(adminRoutes).use(webhookRoutes)
}

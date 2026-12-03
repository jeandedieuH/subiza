import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { decryptSecret, encryptSecret, type KeyRingConfig, safeOutboundFetch } from '@subiza/auth'
import {
  and,
  apiKeys,
  type DbClient,
  type DbClients,
  desc,
  eq,
  liveCardCache,
  liveCardEndpoints,
  webhookDeliveries,
  webhookEndpoints,
  withWorkspace
} from '@subiza/db'
import {
  type ApiKeyScope,
  generateUuidV7,
  type LiveCardRemotePayload,
  type LiveCardResultDto,
  liveCardRemotePayloadSchema,
  type StandardWebhookEventType,
  toPublicId,
  type WebhookDeliveryDto,
  type WebhookEndpointDto
} from '@subiza/shared'
import type { JobQueue } from '../../libs/job-queue'
import { requireWorkspaceAccess } from '../workspaces/service'
import { developerJobNames } from './jobs'

interface AccessInput {
  dbClients: DbClients
  workspaceId: string
  userId: string
}

async function requireAdmin({ dbClients, workspaceId, userId }: AccessInput) {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'admin'
  })
  return Boolean(access)
}

async function requireAgent({ dbClients, workspaceId, userId }: AccessInput) {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'agent'
  })
  return Boolean(access)
}

function mapWebhook(row: typeof webhookEndpoints.$inferSelect): WebhookEndpointDto {
  return {
    id: toPublicId('webhook', row.id),
    workspaceId: toPublicId('workspace', row.workspaceId),
    url: row.url,
    events: row.eventsText as StandardWebhookEventType[],
    enabled: row.enabled,
    failureCount: row.failureCount,
    lastDeliveryAt: row.lastDeliveryAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  }
}

function mapDelivery(row: typeof webhookDeliveries.$inferSelect): WebhookDeliveryDto {
  return {
    id: row.id,
    workspaceId: toPublicId('workspace', row.workspaceId),
    endpointId: toPublicId('webhook', row.endpointId),
    eventId: row.eventId,
    eventType: row.eventType as StandardWebhookEventType,
    status: row.status as 'pending' | 'delivered' | 'dlq',
    attemptCount: row.attemptCount,
    lastStatusCode: row.lastStatusCode,
    lastError: row.lastError,
    nextRetryAt: row.nextRetryAt?.toISOString() ?? null,
    payload: row.payloadJson,
    createdAt: row.createdAt.toISOString(),
    deliveredAt: row.deliveredAt?.toISOString() ?? null
  }
}

function mapApiKey(row: typeof apiKeys.$inferSelect) {
  return {
    id: toPublicId('apiKey', row.id),
    workspaceId: toPublicId('workspace', row.workspaceId),
    name: row.name,
    keyPrefix: row.keyPrefix,
    scopes: row.scopesJson as ApiKeyScope[],
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    expiresAt: row.expiresAt?.toISOString() ?? null,
    revokedAt: row.revokedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString()
  }
}

function mapLiveCardEndpoint(row: typeof liveCardEndpoints.$inferSelect) {
  return {
    id: toPublicId('liveCard', row.id),
    workspaceId: toPublicId('workspace', row.workspaceId),
    name: row.name,
    webhookUrl: row.webhookUrl,
    cacheTtlSeconds: row.cacheTtlSeconds,
    timeoutMs: row.timeoutMs,
    enabled: row.enabled,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  }
}

function hashApiKey(plaintext: string) {
  return createHash('sha256').update(plaintext).digest('hex')
}

function signStandardWebhook(secret: string, id: string, timestamp: string, body: string) {
  const digest = createHmac('sha256', secret).update(`${id}.${timestamp}.${body}`).digest('base64')
  return `v1,${digest}`
}

export function signLiveCardBody(secret: string, timestamp: string, body: string) {
  return createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')
}

export async function createWorkspaceApiKey({
  dbClients,
  workspaceId,
  userId,
  input
}: AccessInput & {
  input: { name: string; scopes: ApiKeyScope[]; expiresAt: string | null }
}) {
  if (!(await requireAdmin({ dbClients, workspaceId, userId }))) {
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  }
  const plaintextKey = `szk_${randomBytes(32).toString('base64url')}`
  const row = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [created] = await tx
      .insert(apiKeys)
      .values({
        workspaceId,
        createdByUserId: userId,
        name: input.name,
        keyPrefix: plaintextKey.slice(0, 14),
        keyHash: hashApiKey(plaintextKey),
        scopesJson: input.scopes,
        expiresAt: input.expiresAt ? new Date(input.expiresAt) : null
      })
      .returning()
    return created
  })
  if (!row)
    return { ok: false as const, statusCode: 500 as const, error: 'Could not create API key' }
  return { ok: true as const, apiKey: mapApiKey(row), plaintextKey }
}

export async function listWorkspaceApiKeys({ dbClients, workspaceId, userId }: AccessInput) {
  if (!(await requireAgent({ dbClients, workspaceId, userId }))) {
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  }
  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .select()
      .from(apiKeys)
      .where(eq(apiKeys.workspaceId, workspaceId))
      .orderBy(desc(apiKeys.createdAt))
  )
  return { ok: true as const, apiKeys: rows.map(mapApiKey) }
}

export async function revokeWorkspaceApiKey({
  dbClients,
  workspaceId,
  userId,
  apiKeyId
}: AccessInput & { apiKeyId: string }) {
  if (!(await requireAdmin({ dbClients, workspaceId, userId }))) {
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  }
  const row = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [updated] = await tx
      .update(apiKeys)
      .set({ revokedAt: new Date() })
      .where(and(eq(apiKeys.workspaceId, workspaceId), eq(apiKeys.id, apiKeyId)))
      .returning()
    return updated
  })
  if (!row) return { ok: false as const, statusCode: 404 as const, error: 'API key not found' }
  return { ok: true as const, apiKey: mapApiKey(row) }
}

export interface WorkspaceApiKeyAuth {
  workspaceId: string
  scopes: ApiKeyScope[]
  apiKeyId: string
}

export async function authenticateWorkspaceApiKey({
  db,
  workspaceId,
  authorization,
  scope
}: {
  db: DbClient
  workspaceId: string
  authorization: string | null
  scope: ApiKeyScope
}): Promise<WorkspaceApiKeyAuth | null> {
  const token = authorization?.startsWith('Bearer ') ? authorization.slice('Bearer '.length) : null
  if (!token?.startsWith('szk_')) return null
  const keyHash = hashApiKey(token)

  return withWorkspace({ db, workspaceId }, async (tx) => {
    const [row] = await tx
      .select()
      .from(apiKeys)
      .where(and(eq(apiKeys.workspaceId, workspaceId), eq(apiKeys.keyHash, keyHash)))
      .limit(1)
    if (!row || row.revokedAt) return null
    if (row.expiresAt && row.expiresAt.getTime() <= Date.now()) return null

    const presented = Buffer.from(row.keyHash)
    const expected = Buffer.from(keyHash)
    if (presented.length !== expected.length || !timingSafeEqual(presented, expected)) return null

    const scopes = row.scopesJson as ApiKeyScope[]
    if (!scopes.includes('*') && !scopes.includes(scope)) return null
    tx.update(apiKeys)
      .set({ lastUsedAt: new Date() })
      .where(eq(apiKeys.id, row.id))
      .catch(() => undefined)
    return { workspaceId, scopes, apiKeyId: row.id }
  })
}

export async function listWebhookEndpoints({ dbClients, workspaceId, userId }: AccessInput) {
  if (!(await requireAgent({ dbClients, workspaceId, userId }))) {
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  }
  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .select()
      .from(webhookEndpoints)
      .where(eq(webhookEndpoints.workspaceId, workspaceId))
      .orderBy(desc(webhookEndpoints.createdAt))
  )
  return { ok: true as const, webhooks: rows.map(mapWebhook) }
}

export async function upsertWebhookEndpoint({
  dbClients,
  keyConfig,
  workspaceId,
  userId,
  webhookId,
  input
}: AccessInput & {
  keyConfig: KeyRingConfig
  webhookId?: string
  input: {
    url: string
    events: StandardWebhookEventType[]
    enabled: boolean
    signingSecret?: string | undefined
  }
}) {
  if (!(await requireAdmin({ dbClients, workspaceId, userId }))) {
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  }
  const signingSecret = input.signingSecret ?? `whsec_${randomBytes(24).toString('base64url')}`
  const encrypted = encryptSecret({ plaintext: signingSecret, workspaceId, keyConfig })
  const now = new Date()
  const row = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    if (webhookId) {
      const [updated] = await tx
        .update(webhookEndpoints)
        .set({
          url: input.url,
          eventsText: input.events,
          enabled: input.enabled,
          ...(input.signingSecret ? { signingSecretEncrypted: encrypted } : {}),
          updatedAt: now
        })
        .where(
          and(eq(webhookEndpoints.workspaceId, workspaceId), eq(webhookEndpoints.id, webhookId))
        )
        .returning()
      return updated
    }
    const [created] = await tx
      .insert(webhookEndpoints)
      .values({
        workspaceId,
        url: input.url,
        eventsText: input.events,
        enabled: input.enabled,
        signingSecretEncrypted: encrypted,
        createdAt: now,
        updatedAt: now
      })
      .returning()
    return created
  })
  if (!row)
    return { ok: false as const, statusCode: 404 as const, error: 'Webhook endpoint not found' }
  return {
    ok: true as const,
    webhook: mapWebhook(row),
    signingSecret: input.signingSecret || !webhookId ? signingSecret : undefined
  }
}

export async function deleteWebhookEndpoint({
  dbClients,
  workspaceId,
  userId,
  webhookId
}: AccessInput & { webhookId: string }) {
  if (!(await requireAdmin({ dbClients, workspaceId, userId }))) {
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  }
  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .delete(webhookEndpoints)
      .where(and(eq(webhookEndpoints.workspaceId, workspaceId), eq(webhookEndpoints.id, webhookId)))
      .returning({ id: webhookEndpoints.id })
  )
  if (!rows.length)
    return { ok: false as const, statusCode: 404 as const, error: 'Webhook endpoint not found' }
  return { ok: true as const }
}

export async function listWebhookDeliveries({
  dbClients,
  workspaceId,
  userId,
  statusFilter,
  endpointId
}: AccessInput & { statusFilter?: string | undefined; endpointId?: string | undefined }) {
  if (!(await requireAgent({ dbClients, workspaceId, userId }))) {
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  }
  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .select()
      .from(webhookDeliveries)
      .where(
        and(
          eq(webhookDeliveries.workspaceId, workspaceId),
          ...(statusFilter ? [eq(webhookDeliveries.status, statusFilter)] : []),
          ...(endpointId ? [eq(webhookDeliveries.endpointId, endpointId)] : [])
        )
      )
      .orderBy(desc(webhookDeliveries.createdAt))
      .limit(100)
  )
  return { ok: true as const, deliveries: rows.map(mapDelivery) }
}

export async function queueStandardWebhookEvent({
  dbClients,
  jobQueue,
  workspaceId,
  eventType,
  data,
  eventId = generateUuidV7()
}: {
  dbClients: DbClients
  jobQueue: JobQueue
  workspaceId: string
  eventType: StandardWebhookEventType
  data: Record<string, unknown>
  eventId?: string
}) {
  const endpoints = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .select()
      .from(webhookEndpoints)
      .where(and(eq(webhookEndpoints.workspaceId, workspaceId), eq(webhookEndpoints.enabled, true)))
  )
  const matching = endpoints.filter((endpoint) =>
    (endpoint.eventsText as StandardWebhookEventType[]).includes(eventType)
  )
  if (!matching.length) return

  const payload = {
    id: eventId,
    type: eventType,
    createdAt: new Date().toISOString(),
    workspaceId: toPublicId('workspace', workspaceId),
    data
  }

  const deliveryIds: string[] = []
  await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    for (const endpoint of matching) {
      const deliveryId = generateUuidV7()
      await tx.insert(webhookDeliveries).values({
        id: deliveryId,
        workspaceId,
        endpointId: endpoint.id,
        eventId,
        eventType,
        payloadJson: payload,
        status: 'pending'
      })
      deliveryIds.push(deliveryId)
    }
  })

  await Promise.all(
    deliveryIds.map((deliveryId) =>
      jobQueue.send(developerJobNames.webhookDeliver, { workspaceId, deliveryId })
    )
  )
}

export async function processWebhookDelivery({
  dbClients,
  jobQueue,
  keyConfig,
  allowlist,
  workspaceId,
  deliveryId
}: {
  dbClients: DbClients
  jobQueue: JobQueue
  keyConfig: KeyRingConfig
  allowlist?: string | undefined
  workspaceId: string
  deliveryId: string
}) {
  const loaded = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [delivery] = await tx
      .select()
      .from(webhookDeliveries)
      .where(
        and(eq(webhookDeliveries.workspaceId, workspaceId), eq(webhookDeliveries.id, deliveryId))
      )
      .limit(1)
    if (delivery?.status !== 'pending') return null
    const [endpoint] = await tx
      .select()
      .from(webhookEndpoints)
      .where(
        and(
          eq(webhookEndpoints.workspaceId, workspaceId),
          eq(webhookEndpoints.id, delivery.endpointId)
        )
      )
      .limit(1)
    if (!endpoint) return null
    return { delivery, endpoint }
  })
  if (!loaded) return

  const body = JSON.stringify(loaded.delivery.payloadJson)
  const timestamp = Math.floor(Date.now() / 1000).toString()
  const secret = decryptSecret({
    ciphertext: loaded.endpoint.signingSecretEncrypted,
    workspaceId,
    keyConfig
  })
  const signature = signStandardWebhook(secret, loaded.delivery.eventId, timestamp, body)

  let statusCode: number | null = null
  let error: string | null = null
  try {
    const result = await safeOutboundFetch(loaded.endpoint.url, {
      method: 'POST',
      body,
      allowlist,
      timeoutMs: 10_000,
      maxBytes: 64 * 1024,
      headers: {
        'content-type': 'application/json',
        'webhook-id': loaded.delivery.eventId,
        'webhook-timestamp': timestamp,
        'webhook-signature': signature
      }
    })
    statusCode = result.response.status
    if (!result.response.ok) error = `Receiver returned HTTP ${result.response.status}`
  } catch (caught) {
    error = caught instanceof Error ? caught.message : String(caught)
  }

  const attemptCount = loaded.delivery.attemptCount + 1
  const success = !error && statusCode !== null && statusCode >= 200 && statusCode < 300
  const exhausted = !success && attemptCount >= 5
  const retryDelaySeconds = Math.min(3600, 15 * 2 ** Math.max(0, attemptCount - 1))
  const nextStatus = success ? 'delivered' : exhausted ? 'dlq' : 'pending'

  await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    await tx
      .update(webhookDeliveries)
      .set({
        status: nextStatus,
        attemptCount,
        lastStatusCode: statusCode,
        lastError: error,
        nextRetryAt: success || exhausted ? null : new Date(Date.now() + retryDelaySeconds * 1000),
        deliveredAt: success ? new Date() : null,
        updatedAt: new Date()
      })
      .where(eq(webhookDeliveries.id, deliveryId))

    await tx
      .update(webhookEndpoints)
      .set({
        failureCount: success ? 0 : loaded.endpoint.failureCount + 1,
        lastDeliveryAt: success ? new Date() : loaded.endpoint.lastDeliveryAt,
        updatedAt: new Date()
      })
      .where(eq(webhookEndpoints.id, loaded.endpoint.id))
  })

  if (!success && !exhausted) {
    await jobQueue.send(
      developerJobNames.webhookDeliver,
      { workspaceId, deliveryId },
      { startAfter: retryDelaySeconds, singletonKey: `webhook-delivery:${deliveryId}` }
    )
  }
}

export async function replayWebhookDelivery({
  dbClients,
  jobQueue,
  workspaceId,
  userId,
  deliveryId
}: AccessInput & { jobQueue: JobQueue; deliveryId: string }) {
  if (!(await requireAgent({ dbClients, workspaceId, userId }))) {
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  }
  const row = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [updated] = await tx
      .update(webhookDeliveries)
      .set({ status: 'pending', nextRetryAt: null, lastError: null, updatedAt: new Date() })
      .where(
        and(eq(webhookDeliveries.workspaceId, workspaceId), eq(webhookDeliveries.id, deliveryId))
      )
      .returning()
    return updated
  })
  if (!row) return { ok: false as const, statusCode: 404 as const, error: 'Delivery not found' }
  await jobQueue.send(developerJobNames.webhookDeliver, { workspaceId, deliveryId })
  return { ok: true as const, delivery: mapDelivery(row) }
}

export async function listLiveCardEndpoints({ dbClients, workspaceId, userId }: AccessInput) {
  if (!(await requireAgent({ dbClients, workspaceId, userId }))) {
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  }
  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .select()
      .from(liveCardEndpoints)
      .where(eq(liveCardEndpoints.workspaceId, workspaceId))
      .orderBy(desc(liveCardEndpoints.createdAt))
  )
  return { ok: true as const, endpoints: rows.map(mapLiveCardEndpoint) }
}

export async function upsertLiveCardEndpoint({
  dbClients,
  keyConfig,
  workspaceId,
  userId,
  liveCardId,
  input
}: AccessInput & {
  keyConfig: KeyRingConfig
  liveCardId?: string
  input: {
    name: string
    webhookUrl: string
    signingSecret?: string | undefined
    cacheTtlSeconds: number
    timeoutMs: number
    enabled: boolean
  }
}) {
  if (!(await requireAdmin({ dbClients, workspaceId, userId }))) {
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  }
  const signingSecret = input.signingSecret ?? `lcsec_${randomBytes(24).toString('base64url')}`
  const encrypted = encryptSecret({ plaintext: signingSecret, workspaceId, keyConfig })
  const now = new Date()
  const row = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    if (liveCardId) {
      const [updated] = await tx
        .update(liveCardEndpoints)
        .set({
          name: input.name,
          webhookUrl: input.webhookUrl,
          cacheTtlSeconds: input.cacheTtlSeconds,
          timeoutMs: input.timeoutMs,
          enabled: input.enabled,
          ...(input.signingSecret ? { signingSecretEncrypted: encrypted } : {}),
          updatedAt: now
        })
        .where(
          and(eq(liveCardEndpoints.workspaceId, workspaceId), eq(liveCardEndpoints.id, liveCardId))
        )
        .returning()
      return updated
    }
    const [created] = await tx
      .insert(liveCardEndpoints)
      .values({
        workspaceId,
        name: input.name,
        webhookUrl: input.webhookUrl,
        signingSecretEncrypted: encrypted,
        cacheTtlSeconds: input.cacheTtlSeconds,
        timeoutMs: input.timeoutMs,
        enabled: input.enabled,
        createdAt: now,
        updatedAt: now
      })
      .returning()
    return created
  })
  if (!row)
    return { ok: false as const, statusCode: 404 as const, error: 'Live card endpoint not found' }
  return {
    ok: true as const,
    endpoint: mapLiveCardEndpoint(row),
    signingSecret: input.signingSecret || !liveCardId ? signingSecret : undefined
  }
}

function emptyCard(
  endpoint: typeof liveCardEndpoints.$inferSelect,
  status: LiveCardResultDto['status'],
  error: string | null,
  payload?: LiveCardRemotePayload | undefined,
  fetchedAt?: Date | undefined,
  stale = false
): LiveCardResultDto {
  return {
    endpointId: toPublicId('liveCard', endpoint.id),
    endpointName: endpoint.name,
    title: payload?.title ?? null,
    status,
    blocks: payload?.blocks ?? [],
    error,
    fetchedAt: fetchedAt?.toISOString() ?? null,
    stale
  }
}

async function fetchLiveCard({
  endpoint,
  workspaceId,
  conversationId,
  keyConfig,
  allowlist,
  action
}: {
  endpoint: typeof liveCardEndpoints.$inferSelect
  workspaceId: string
  conversationId: string
  keyConfig: KeyRingConfig
  allowlist?: string | undefined
  action?: { action: string; payload: Record<string, unknown> } | undefined
}): Promise<LiveCardRemotePayload> {
  const secret = decryptSecret({
    ciphertext: endpoint.signingSecretEncrypted,
    workspaceId,
    keyConfig
  })
  const body = JSON.stringify({
    workspaceId: toPublicId('workspace', workspaceId),
    conversationId: toPublicId('conversation', conversationId),
    ...(action ? { action } : {})
  })
  const timestamp = Math.floor(Date.now() / 1000).toString()
  const result = await safeOutboundFetch(endpoint.webhookUrl, {
    method: 'POST',
    body,
    allowlist,
    timeoutMs: endpoint.timeoutMs,
    maxBytes: 128 * 1024,
    headers: {
      'content-type': 'application/json',
      'x-subiza-timestamp': timestamp,
      'x-subiza-signature': signLiveCardBody(secret, timestamp, body)
    }
  })
  if (!result.response.ok)
    throw new Error(`Live card endpoint returned HTTP ${result.response.status}`)
  return liveCardRemotePayloadSchema.parse(JSON.parse(new TextDecoder().decode(result.bytes)))
}

export async function getLiveCardsForConversation({
  dbClients,
  keyConfig,
  workspaceId,
  userId,
  conversationId,
  allowlist
}: AccessInput & {
  keyConfig: KeyRingConfig
  conversationId: string
  allowlist?: string | undefined
}) {
  if (!(await requireAgent({ dbClients, workspaceId, userId }))) {
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  }

  const endpoints = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .select()
      .from(liveCardEndpoints)
      .where(
        and(eq(liveCardEndpoints.workspaceId, workspaceId), eq(liveCardEndpoints.enabled, true))
      )
  )

  const cards = await Promise.all(
    endpoints.map(async (endpoint) => {
      const cached = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
        const [row] = await tx
          .select()
          .from(liveCardCache)
          .where(
            and(
              eq(liveCardCache.workspaceId, workspaceId),
              eq(liveCardCache.endpointId, endpoint.id),
              eq(liveCardCache.conversationId, conversationId)
            )
          )
          .limit(1)
        return row
      })
      const now = new Date()
      if (cached && cached.expiresAt > now) {
        return emptyCard(
          endpoint,
          'ok',
          cached.lastError,
          cached.payloadJson,
          cached.fetchedAt,
          false
        )
      }

      // SWR: fetch in-band with a bounded timeout, but fall back to stale cached content if the remote side fails.
      try {
        const payload = await fetchLiveCard({
          endpoint,
          workspaceId,
          conversationId,
          keyConfig,
          allowlist
        })
        const fetchedAt = new Date()
        const expiresAt = new Date(fetchedAt.getTime() + endpoint.cacheTtlSeconds * 1000)
        const staleAt = new Date(
          fetchedAt.getTime() + Math.max(endpoint.cacheTtlSeconds * 5, 300) * 1000
        )
        await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
          if (cached) {
            await tx
              .update(liveCardCache)
              .set({
                payloadJson: payload,
                fetchedAt,
                expiresAt,
                staleAt,
                lastError: null,
                updatedAt: new Date()
              })
              .where(eq(liveCardCache.id, cached.id))
          } else {
            await tx.insert(liveCardCache).values({
              workspaceId,
              endpointId: endpoint.id,
              conversationId,
              payloadJson: payload,
              fetchedAt,
              expiresAt,
              staleAt
            })
          }
        })
        return emptyCard(endpoint, 'ok', null, payload, fetchedAt, false)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        if (cached && cached.staleAt > now) {
          return emptyCard(endpoint, 'stale', message, cached.payloadJson, cached.fetchedAt, true)
        }
        const isTimeout = /timeout|timed out|abort/i.test(message)
        return emptyCard(endpoint, isTimeout ? 'timeout' : 'error', message)
      }
    })
  )

  return { ok: true as const, cards }
}

export async function performLiveCardAction({
  dbClients,
  keyConfig,
  workspaceId,
  userId,
  liveCardId,
  conversationId,
  action,
  payload,
  allowlist
}: AccessInput & {
  keyConfig: KeyRingConfig
  liveCardId: string
  conversationId: string
  action: string
  payload: Record<string, unknown>
  allowlist?: string | undefined
}) {
  if (!(await requireAgent({ dbClients, workspaceId, userId }))) {
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  }
  const endpoint = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [row] = await tx
      .select()
      .from(liveCardEndpoints)
      .where(
        and(eq(liveCardEndpoints.workspaceId, workspaceId), eq(liveCardEndpoints.id, liveCardId))
      )
      .limit(1)
    return row
  })
  if (!endpoint)
    return { ok: false as const, statusCode: 404 as const, error: 'Live card endpoint not found' }
  try {
    const remotePayload = await fetchLiveCard({
      endpoint,
      workspaceId,
      conversationId,
      keyConfig,
      allowlist,
      action: { action, payload }
    })
    await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
      await tx
        .delete(liveCardCache)
        .where(
          and(
            eq(liveCardCache.workspaceId, workspaceId),
            eq(liveCardCache.endpointId, endpoint.id),
            eq(liveCardCache.conversationId, conversationId)
          )
        )
    })
    return {
      ok: true as const,
      card: emptyCard(endpoint, 'ok', null, remotePayload, new Date(), false)
    }
  } catch (error) {
    return {
      ok: true as const,
      card: emptyCard(endpoint, 'error', error instanceof Error ? error.message : String(error))
    }
  }
}

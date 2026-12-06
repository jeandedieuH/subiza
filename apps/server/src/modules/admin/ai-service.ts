import {
  createVercelGatewayClient,
  parseAiModelRef,
  pingAiLanguageModel,
  runAiPlaygroundTest
} from '@subiza/ai'
import { assertSafeOutboundUrl, encryptSecret, type KeyRingConfig } from '@subiza/auth'
import {
  asc,
  type DbClients,
  eq,
  kbChunks,
  kbReindexJobs,
  platformAiModels,
  platformAiProviders,
  platformAiRoutingProfiles,
  platformSettings,
  sql,
  workspaces
} from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import {
  type AdminGatewayCreditsDto,
  type AiKillSwitchState,
  type AiPlaygroundInput,
  type AiPlaygroundResult,
  type AiProvider,
  generateUuidV7,
  type PlatformAiModelDto,
  type PlatformAiProviderDto,
  type PlatformAiRoutingProfileDto,
  toPublicId,
  type UpdatePlatformAiModelInput,
  type UpsertPlatformAiModelInput,
  type UpsertPlatformAiProviderInput,
  type UpsertPlatformAiRoutingProfileInput
} from '@subiza/shared'
import type { JobQueue } from '../../libs/job-queue'
import type { RealtimePubSub } from '../../libs/pubsub'
import {
  decryptPlatformAiSecret,
  encryptPlatformAiSecret,
  invalidatePlatformAiCache,
  loadPlatformAiState,
  mapRoutingProfileRow
} from '../ai/managed-runtime'
import { knowledgeJobNames } from '../knowledge/service'
import { recordPlatformAuditLog } from './audit'

function mapProviderRow(
  row: typeof platformAiProviders.$inferSelect,
  env: Pick<AppEnv, 'AI_GATEWAY_API_KEY'>
): PlatformAiProviderDto {
  return {
    id: toPublicId('platformAiProvider', row.id),
    provider: row.provider as AiProvider,
    displayName: row.displayName,
    configured: Boolean(row.credentialsEncrypted),
    envFallbackConfigured: row.provider === 'gateway' && Boolean(env.AI_GATEWAY_API_KEY),
    enabled: row.enabled,
    priority: row.priority,
    baseUrl: row.baseUrl ?? null,
    teamIdOrSlug: row.teamIdOrSlug ?? null,
    healthStatus: row.healthStatus as PlatformAiProviderDto['healthStatus'],
    lastTestedAt: row.lastTestedAt ? row.lastTestedAt.toISOString() : null,
    lastError: row.lastError ?? null,
    updatedAt: row.updatedAt.toISOString()
  }
}

function mapModelRow(row: typeof platformAiModels.$inferSelect): PlatformAiModelDto {
  return {
    id: toPublicId('platformAiModel', row.id),
    modelRef: row.modelRef,
    provider: row.provider as AiProvider,
    modelId: row.modelId,
    displayName: row.displayName,
    kind: row.kind as PlatformAiModelDto['kind'],
    dimensions: row.dimensions ?? null,
    inputCostPer1m: row.inputCostPer1m ?? null,
    outputCostPer1m: row.outputCostPer1m ?? null,
    cachedInputCostPer1m: row.cachedInputCostPer1m ?? null,
    contextWindow: row.contextWindow ?? null,
    capabilities: row.capabilitiesJson,
    status: row.status as PlatformAiModelDto['status'],
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  }
}

async function notifyAiConfigUpdated(pubsub?: RealtimePubSub | null) {
  invalidatePlatformAiCache()
  if (pubsub) {
    await pubsub
      .publish({ kind: 'platform.ai.config.updated', updatedAt: new Date().toISOString() })
      .catch(() => {})
  }
}

export async function listAdminAiProviders({
  dbClients,
  env
}: {
  dbClients: DbClients
  env: Pick<AppEnv, 'AI_GATEWAY_API_KEY'>
}): Promise<{ providers: PlatformAiProviderDto[] }> {
  const rows = await dbClients.adminDb
    .select()
    .from(platformAiProviders)
    .orderBy(asc(platformAiProviders.priority))
  return { providers: rows.map((row) => mapProviderRow(row, env)) }
}

export async function upsertAdminAiProvider({
  dbClients,
  keyConfig,
  env,
  pubsub,
  provider,
  input,
  actorUserId,
  ipAddress
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  env: Pick<AppEnv, 'AI_GATEWAY_API_KEY'> & Partial<Pick<AppEnv, 'SUBIZA_SSRF_ALLOWLIST'>>
  pubsub?: RealtimePubSub | null | undefined
  provider: AiProvider
  input: UpsertPlatformAiProviderInput
  actorUserId: string
  ipAddress: string | null
}): Promise<{ provider: PlatformAiProviderDto }> {
  const [existing] = await dbClients.adminDb
    .select()
    .from(platformAiProviders)
    .where(eq(platformAiProviders.provider, provider))
    .limit(1)

  let nextCredentials = existing?.credentialsEncrypted ?? null
  if (input.clearApiKey) {
    nextCredentials = null
  } else if (input.apiKey) {
    nextCredentials = encryptPlatformAiSecret({
      payload: { apiKey: input.apiKey },
      keyConfig
    })
  }

  const nextBaseUrl =
    input.baseUrl === ''
      ? null
      : input.baseUrl !== undefined
        ? input.baseUrl
        : (existing?.baseUrl ?? null)
  if (nextBaseUrl) {
    await assertSafeOutboundUrl({ url: nextBaseUrl, allowlist: env.SUBIZA_SSRF_ALLOWLIST })
  }
  const nextTeam =
    input.teamIdOrSlug === ''
      ? null
      : input.teamIdOrSlug !== undefined
        ? input.teamIdOrSlug
        : (existing?.teamIdOrSlug ?? null)

  const now = new Date()
  let saved: typeof platformAiProviders.$inferSelect
  if (existing) {
    const [updated] = await dbClients.adminDb
      .update(platformAiProviders)
      .set({
        ...(input.displayName ? { displayName: input.displayName } : {}),
        credentialsEncrypted: nextCredentials,
        baseUrl: nextBaseUrl,
        teamIdOrSlug: nextTeam,
        enabled: input.enabled,
        ...(input.priority !== undefined ? { priority: input.priority } : {}),
        updatedAt: now
      })
      .where(eq(platformAiProviders.id, existing.id))
      .returning()
    if (!updated) throw new Error('Failed to update AI provider')
    saved = updated
  } else {
    const [inserted] = await dbClients.adminDb
      .insert(platformAiProviders)
      .values({
        id: generateUuidV7(),
        provider,
        displayName: input.displayName ?? provider.toUpperCase(),
        credentialsEncrypted: nextCredentials,
        baseUrl: nextBaseUrl,
        teamIdOrSlug: nextTeam,
        enabled: input.enabled,
        priority: input.priority ?? 100,
        createdAt: now,
        updatedAt: now
      })
      .returning()
    if (!inserted) throw new Error('Failed to create AI provider')
    saved = inserted
  }

  await notifyAiConfigUpdated(pubsub)
  await recordPlatformAuditLog({
    dbClients,
    actorUserId,
    action: 'platform.ai_provider.updated',
    targetType: 'platform_ai_provider',
    targetId: provider,
    before: existing ? { enabled: existing.enabled, baseUrl: existing.baseUrl } : null,
    after: {
      enabled: saved.enabled,
      baseUrl: saved.baseUrl,
      keyRotated: Boolean(input.apiKey),
      keyCleared: Boolean(input.clearApiKey)
    },
    ipAddress
  })

  return { provider: mapProviderRow(saved, env) }
}

async function resolveGatewayCreds({
  dbClients,
  keyConfig,
  env
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  env: Pick<AppEnv, 'AI_GATEWAY_API_KEY'>
}): Promise<{
  apiKey: string | undefined
  baseUrl: string | undefined
  teamIdOrSlug: string | undefined
}> {
  const [row] = await dbClients.adminDb
    .select()
    .from(platformAiProviders)
    .where(eq(platformAiProviders.provider, 'gateway'))
    .limit(1)

  let apiKey = env.AI_GATEWAY_API_KEY
  if (row?.credentialsEncrypted) {
    try {
      const dec = decryptPlatformAiSecret<{ apiKey?: string }>({
        ciphertext: row.credentialsEncrypted,
        keyConfig
      })
      if (dec.apiKey) apiKey = dec.apiKey
    } catch {
      // Ignore decrypt errors and fall back to env
    }
  }
  return {
    apiKey,
    baseUrl: row?.baseUrl ?? undefined,
    teamIdOrSlug: row?.teamIdOrSlug ?? undefined
  }
}

export async function testAdminAiProvider({
  dbClients,
  keyConfig,
  env,
  provider,
  actorUserId,
  ipAddress
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  env: Pick<AppEnv, 'AI_GATEWAY_API_KEY'>
  provider: AiProvider
  actorUserId: string
  ipAddress: string | null
}): Promise<{ ok: boolean; latencyMs: number; error: string | null }> {
  const startedAt = Date.now()
  let ok = false
  let errorMsg: string | null = null

  try {
    if (provider === 'gateway') {
      const creds = await resolveGatewayCreds({ dbClients, keyConfig, env })
      const client = createVercelGatewayClient(creds)
      await client.fetchCredits()
      ok = true
    } else {
      const state = await loadPlatformAiState({ dbClients, keyConfig, env, forceRefresh: true })
      const sampleModel =
        provider === 'openai'
          ? 'openai:gpt-4o-mini'
          : provider === 'anthropic'
            ? 'anthropic:claude-3-5-haiku-latest'
            : provider === 'gemini'
              ? 'gemini:gemini-2.5-flash'
              : provider === 'openrouter'
                ? 'openrouter:openai/gpt-4o-mini'
                : `${provider}:llama3.2`
      await pingAiLanguageModel({ config: state.providersConfig, modelRef: sampleModel })
      ok = true
    }
  } catch (error) {
    ok = false
    errorMsg = error instanceof Error ? error.message : String(error)
  }

  const latencyMs = Date.now() - startedAt
  await dbClients.adminDb
    .update(platformAiProviders)
    .set({
      healthStatus: ok ? 'healthy' : 'error',
      lastTestedAt: new Date(),
      lastError: errorMsg,
      updatedAt: new Date()
    })
    .where(eq(platformAiProviders.provider, provider))
    .catch(() => {})

  await recordPlatformAuditLog({
    dbClients,
    actorUserId,
    action: 'platform.ai_provider.tested',
    targetType: 'platform_ai_provider',
    targetId: provider,
    after: { ok, latencyMs, error: errorMsg },
    ipAddress
  })

  return { ok, latencyMs, error: errorMsg }
}

export async function getAdminGatewayCredits({
  dbClients,
  keyConfig,
  env
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  env: Pick<AppEnv, 'AI_GATEWAY_API_KEY'>
}): Promise<AdminGatewayCreditsDto> {
  const creds = await resolveGatewayCreds({ dbClients, keyConfig, env })
  if (!creds.apiKey) {
    return {
      configured: false,
      balance: null,
      totalUsed: null,
      error: 'No Vercel AI Gateway API key configured'
    }
  }
  try {
    const client = createVercelGatewayClient(creds)
    const credits = await client.fetchCredits()
    return {
      configured: true,
      balance: credits.balance,
      totalUsed: credits.totalUsed,
      error: null
    }
  } catch (error) {
    return {
      configured: true,
      balance: null,
      totalUsed: null,
      error: error instanceof Error ? error.message : String(error)
    }
  }
}

export async function syncAdminGatewayModels({
  dbClients,
  keyConfig,
  env,
  pubsub,
  actorUserId,
  ipAddress
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  env: Pick<AppEnv, 'AI_GATEWAY_API_KEY'>
  pubsub?: RealtimePubSub | null | undefined
  actorUserId: string
  ipAddress: string | null
}): Promise<
  | { ok: true; data: { synced: number; created: number; updated: number } }
  | { ok: false; statusCode: 400; error: string }
> {
  const creds = await resolveGatewayCreds({ dbClients, keyConfig, env })
  if (!creds.apiKey) {
    return { ok: false, statusCode: 400, error: 'Vercel AI Gateway API key is not configured' }
  }

  const client = createVercelGatewayClient(creds)
  const remoteModels = await client.fetchAvailableModels()
  const existingRows = await dbClients.adminDb.select().from(platformAiModels)
  const existingByRef = new Map(existingRows.map((row) => [row.modelRef, row]))

  let created = 0
  let updated = 0
  const now = new Date()

  for (const item of remoteModels) {
    const current = existingByRef.get(item.modelRef)
    if (current) {
      await dbClients.adminDb
        .update(platformAiModels)
        .set({
          displayName: item.displayName,
          inputCostPer1m: item.inputCostPer1m ?? current.inputCostPer1m,
          outputCostPer1m: item.outputCostPer1m ?? current.outputCostPer1m,
          cachedInputCostPer1m: item.cachedInputCostPer1m ?? current.cachedInputCostPer1m,
          updatedAt: now
        })
        .where(eq(platformAiModels.id, current.id))
      updated += 1
    } else {
      const defaultDims =
        item.kind === 'embedding' ? (item.modelId.includes('large') ? 3072 : 1536) : null
      await dbClients.adminDb.insert(platformAiModels).values({
        id: generateUuidV7(),
        modelRef: item.modelRef,
        provider: 'gateway',
        modelId: item.modelId,
        displayName: item.displayName,
        kind: item.kind,
        dimensions: defaultDims,
        inputCostPer1m: item.inputCostPer1m,
        outputCostPer1m: item.outputCostPer1m,
        cachedInputCostPer1m: item.cachedInputCostPer1m,
        status: 'active',
        createdAt: now,
        updatedAt: now
      })
      created += 1
    }
  }

  await notifyAiConfigUpdated(pubsub)
  await recordPlatformAuditLog({
    dbClients,
    actorUserId,
    action: 'platform.gateway.models_synced',
    targetType: 'platform_ai_provider',
    targetId: 'gateway',
    after: { synced: remoteModels.length, created, updated },
    ipAddress
  })

  return { ok: true, data: { synced: remoteModels.length, created, updated } }
}

export async function listAdminAiModels({
  dbClients
}: {
  dbClients: DbClients
}): Promise<{ models: PlatformAiModelDto[] }> {
  const rows = await dbClients.adminDb
    .select()
    .from(platformAiModels)
    .orderBy(asc(platformAiModels.kind), asc(platformAiModels.displayName))
  return { models: rows.map(mapModelRow) }
}

export async function createAdminAiModel({
  dbClients,
  pubsub,
  input,
  actorUserId,
  ipAddress
}: {
  dbClients: DbClients
  pubsub?: RealtimePubSub | null | undefined
  input: UpsertPlatformAiModelInput
  actorUserId: string
  ipAddress: string | null
}): Promise<
  { ok: true; model: PlatformAiModelDto } | { ok: false; statusCode: 409; error: string }
> {
  const parsed = parseAiModelRef(input.modelRef)
  const [dup] = await dbClients.adminDb
    .select({ id: platformAiModels.id })
    .from(platformAiModels)
    .where(eq(platformAiModels.modelRef, input.modelRef))
    .limit(1)
  if (dup) {
    return { ok: false, statusCode: 409, error: `Model "${input.modelRef}" already exists` }
  }

  const now = new Date()
  const [inserted] = await dbClients.adminDb
    .insert(platformAiModels)
    .values({
      id: generateUuidV7(),
      modelRef: input.modelRef,
      provider: parsed.provider,
      modelId: parsed.model,
      displayName: input.displayName,
      kind: input.kind,
      dimensions: input.dimensions ?? null,
      inputCostPer1m: input.inputCostPer1m ?? null,
      outputCostPer1m: input.outputCostPer1m ?? null,
      cachedInputCostPer1m: input.cachedInputCostPer1m ?? null,
      contextWindow: input.contextWindow ?? null,
      capabilitiesJson: input.capabilities ?? {
        structuredOutput: true,
        tools: true,
        caching: parsed.provider === 'gateway',
        reasoning: false
      },
      status: input.status,
      createdAt: now,
      updatedAt: now
    })
    .returning()
  if (!inserted) throw new Error('Failed to insert model')

  await notifyAiConfigUpdated(pubsub)
  await recordPlatformAuditLog({
    dbClients,
    actorUserId,
    action: 'platform.ai_model.created',
    targetType: 'platform_ai_model',
    targetId: inserted.modelRef,
    after: { modelRef: inserted.modelRef, kind: inserted.kind, status: inserted.status },
    ipAddress
  })

  return { ok: true, model: mapModelRow(inserted) }
}

export async function updateAdminAiModel({
  dbClients,
  pubsub,
  modelId,
  input,
  actorUserId,
  ipAddress
}: {
  dbClients: DbClients
  pubsub?: RealtimePubSub | null | undefined
  modelId: string
  input: UpdatePlatformAiModelInput
  actorUserId: string
  ipAddress: string | null
}): Promise<
  { ok: true; model: PlatformAiModelDto } | { ok: false; statusCode: 404; error: string }
> {
  const [existing] = await dbClients.adminDb
    .select()
    .from(platformAiModels)
    .where(eq(platformAiModels.id, modelId))
    .limit(1)
  if (!existing) return { ok: false, statusCode: 404, error: 'Model not found' }

  const [updated] = await dbClients.adminDb
    .update(platformAiModels)
    .set({
      ...(input.displayName !== undefined ? { displayName: input.displayName } : {}),
      ...(input.kind !== undefined ? { kind: input.kind } : {}),
      ...(input.dimensions !== undefined ? { dimensions: input.dimensions } : {}),
      ...(input.inputCostPer1m !== undefined ? { inputCostPer1m: input.inputCostPer1m } : {}),
      ...(input.outputCostPer1m !== undefined ? { outputCostPer1m: input.outputCostPer1m } : {}),
      ...(input.cachedInputCostPer1m !== undefined
        ? { cachedInputCostPer1m: input.cachedInputCostPer1m }
        : {}),
      ...(input.contextWindow !== undefined ? { contextWindow: input.contextWindow } : {}),
      ...(input.capabilities !== undefined ? { capabilitiesJson: input.capabilities } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
      updatedAt: new Date()
    })
    .where(eq(platformAiModels.id, modelId))
    .returning()
  if (!updated) return { ok: false, statusCode: 404, error: 'Model not found' }

  await notifyAiConfigUpdated(pubsub)
  await recordPlatformAuditLog({
    dbClients,
    actorUserId,
    action: 'platform.ai_model.updated',
    targetType: 'platform_ai_model',
    targetId: existing.modelRef,
    before: { status: existing.status, inputCostPer1m: existing.inputCostPer1m },
    after: { status: updated.status, inputCostPer1m: updated.inputCostPer1m },
    ipAddress
  })

  return { ok: true, model: mapModelRow(updated) }
}

export async function deleteAdminAiModel({
  dbClients,
  pubsub,
  modelId,
  actorUserId,
  ipAddress
}: {
  dbClients: DbClients
  pubsub?: RealtimePubSub | null | undefined
  modelId: string
  actorUserId: string
  ipAddress: string | null
}): Promise<{ ok: true } | { ok: false; statusCode: 404; error: string }> {
  const [deleted] = await dbClients.adminDb
    .delete(platformAiModels)
    .where(eq(platformAiModels.id, modelId))
    .returning()
  if (!deleted) return { ok: false, statusCode: 404, error: 'Model not found' }

  await notifyAiConfigUpdated(pubsub)
  await recordPlatformAuditLog({
    dbClients,
    actorUserId,
    action: 'platform.ai_model.deleted',
    targetType: 'platform_ai_model',
    targetId: deleted.modelRef,
    ipAddress
  })

  return { ok: true }
}

export async function listAdminRoutingProfiles({
  dbClients
}: {
  dbClients: DbClients
}): Promise<{ profiles: PlatformAiRoutingProfileDto[] }> {
  const rows = await dbClients.adminDb
    .select()
    .from(platformAiRoutingProfiles)
    .orderBy(asc(platformAiRoutingProfiles.scope), asc(platformAiRoutingProfiles.scopeKey))
  return { profiles: rows.map(mapRoutingProfileRow) }
}

export async function upsertAdminRoutingProfile({
  dbClients,
  pubsub,
  scope,
  scopeKey,
  input,
  actorUserId,
  ipAddress
}: {
  dbClients: DbClients
  pubsub?: RealtimePubSub | null | undefined
  scope: 'global' | 'plan_tier' | 'workspace'
  scopeKey: string
  input: UpsertPlatformAiRoutingProfileInput
  actorUserId: string
  ipAddress: string | null
}): Promise<{ profile: PlatformAiRoutingProfileDto }> {
  const existingRows = await dbClients.adminDb
    .select()
    .from(platformAiRoutingProfiles)
    .where(
      sql`${platformAiRoutingProfiles.scope} = ${scope} AND ${platformAiRoutingProfiles.scopeKey} = ${scopeKey}`
    )
    .limit(1)
  const existing = existingRows[0]
  const now = new Date()

  let saved: typeof platformAiRoutingProfiles.$inferSelect
  if (existing) {
    const [updated] = await dbClients.adminDb
      .update(platformAiRoutingProfiles)
      .set({
        slotsJson: input.slots,
        quotaJson: input.quota,
        updatedAt: now
      })
      .where(eq(platformAiRoutingProfiles.id, existing.id))
      .returning()
    if (!updated) throw new Error('Failed to update routing profile')
    saved = updated
  } else {
    const [inserted] = await dbClients.adminDb
      .insert(platformAiRoutingProfiles)
      .values({
        id: generateUuidV7(),
        scope,
        scopeKey,
        slotsJson: input.slots,
        quotaJson: input.quota,
        createdAt: now,
        updatedAt: now
      })
      .returning()
    if (!inserted) throw new Error('Failed to create routing profile')
    saved = inserted
  }

  await notifyAiConfigUpdated(pubsub)
  await recordPlatformAuditLog({
    dbClients,
    actorUserId,
    action: 'platform.ai_routing.updated',
    targetType: 'platform_routing_profile',
    targetId: `${scope}:${scopeKey}`,
    reason: input.reason ?? null,
    before: existing ? { slots: existing.slotsJson, quota: existing.quotaJson } : null,
    after: { slots: saved.slotsJson, quota: saved.quotaJson },
    ipAddress
  })

  return { profile: mapRoutingProfileRow(saved) }
}

export async function executeAdminPlayground({
  dbClients,
  keyConfig,
  env,
  input,
  actorUserId,
  ipAddress
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  env: Pick<AppEnv, 'AI_GATEWAY_API_KEY'>
  input: AiPlaygroundInput
  actorUserId?: string | undefined
  ipAddress?: string | null | undefined
}): Promise<AiPlaygroundResult> {
  const state = await loadPlatformAiState({ dbClients, keyConfig, env })
  const result = await runAiPlaygroundTest({
    workspaceAiConfig: state.providersConfig,
    input,
    pricingOverrides: state.pricingOverrides
  })
  if (actorUserId) {
    await recordPlatformAuditLog({
      dbClients,
      actorUserId,
      action: 'platform.ai_playground.executed',
      targetType: 'ai_model',
      targetId: input.modelRef,
      after: {
        mode: input.mode,
        ok: result.ok,
        modelUsed: result.modelUsed,
        estimatedCostUsd: result.estimatedCostUsd
      },
      ipAddress: ipAddress ?? null
    })
  }
  return result
}

export async function updateAdminKillSwitch({
  dbClients,
  pubsub,
  input,
  actorUserId,
  ipAddress
}: {
  dbClients: DbClients
  pubsub?: RealtimePubSub | null | undefined
  input: AiKillSwitchState
  actorUserId: string
  ipAddress: string | null
}): Promise<{ killSwitch: AiKillSwitchState }> {
  const [existing] = await dbClients.adminDb
    .select()
    .from(platformSettings)
    .where(eq(platformSettings.key, 'ai.kill_switch'))
    .limit(1)

  const nextValue: AiKillSwitchState = {
    mode: input.mode,
    reason: input.reason,
    updatedAt: new Date().toISOString()
  }

  await dbClients.adminDb
    .insert(platformSettings)
    .values({
      key: 'ai.kill_switch',
      valueJson: nextValue as unknown as Record<string, unknown>,
      updatedByUserId: actorUserId,
      updatedAt: new Date()
    })
    .onConflictDoUpdate({
      target: [platformSettings.key],
      set: {
        valueJson: nextValue as unknown as Record<string, unknown>,
        updatedByUserId: actorUserId,
        updatedAt: new Date()
      }
    })

  await notifyAiConfigUpdated(pubsub)
  await recordPlatformAuditLog({
    dbClients,
    actorUserId,
    action: 'platform.ai_kill_switch.updated',
    targetType: 'platform_setting',
    targetId: 'ai.kill_switch',
    reason: input.reason || null,
    before: existing?.valueJson ?? null,
    after: nextValue,
    ipAddress
  })

  return { killSwitch: nextValue }
}

export async function queueFleetOrWorkspaceReindex({
  dbClients,
  keyConfig,
  env,
  jobQueue,
  workspaceId,
  actorUserId,
  reason,
  ipAddress
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  env: Pick<AppEnv, 'SUBIZA_ENCRYPTION_KEY' | 'AI_GATEWAY_API_KEY'>
  jobQueue: JobQueue | null
  workspaceId?: string | undefined
  actorUserId: string
  reason?: string | undefined
  ipAddress: string | null
}): Promise<{ queuedWorkspaces: number }> {
  const state = await loadPlatformAiState({ dbClients, keyConfig, env, forceRefresh: true })
  const targetWorkspaces = workspaceId
    ? await dbClients.adminDb.select().from(workspaces).where(eq(workspaces.id, workspaceId))
    : await dbClients.adminDb.select().from(workspaces)

  let queued = 0
  for (const ws of targetWorkspaces) {
    const profile =
      state.profilesByKey.get(`workspace:${ws.id}`) ??
      state.profilesByKey.get(`plan_tier:${ws.planTier}`) ??
      state.profilesByKey.get('global:default')
    if (!profile) continue

    const modelRef =
      ws.aiPolicyJson?.embeddingModelOverride ?? profile.slots.embedding.primaryModelRef
    const [providerRaw, ...rest] = modelRef.split(':')
    const model = rest.join(':')
    if (!providerRaw || !model) continue

    const providerCfg = state.providersConfig.providers[providerRaw as AiProvider]
    const apiKey =
      providerCfg?.apiKey ?? (providerRaw === 'gateway' ? env.AI_GATEWAY_API_KEY : undefined)
    if (providerRaw !== 'ollama' && !apiKey) continue

    const targetConfig = {
      provider: providerRaw,
      model,
      dimensions: profile.slots.embedding.dimensions,
      ...(apiKey ? { apiKey } : {}),
      ...(providerCfg?.baseUrl ? { baseUrl: providerCfg.baseUrl } : {})
    }

    const countRows = await dbClients.adminDb
      .select({ count: sql<number>`count(*)::int` })
      .from(kbChunks)
      .where(eq(kbChunks.workspaceId, ws.id))

    const jobId = generateUuidV7()
    await dbClients.adminDb.insert(kbReindexJobs).values({
      id: jobId,
      workspaceId: ws.id,
      targetModelId: `${providerRaw}:${model}:${profile.slots.embedding.dimensions}`,
      targetDimensions: profile.slots.embedding.dimensions,
      targetConfigEncrypted: encryptSecret({
        plaintext: JSON.stringify(targetConfig),
        workspaceId: ws.id,
        keyConfig
      }),
      status: 'queued',
      totalChunks: countRows[0]?.count ?? 0
    })

    await jobQueue?.send(
      knowledgeJobNames.reindex,
      { workspaceId: ws.id, jobId },
      { singletonKey: `reindex:${jobId}` }
    )
    queued += 1
  }

  await recordPlatformAuditLog({
    dbClients,
    actorUserId,
    action: workspaceId ? 'platform.workspace.reindex_queued' : 'platform.ai.fleet_reindex_queued',
    targetType: workspaceId ? 'workspace' : 'platform',
    targetId: workspaceId ?? 'all',
    reason: reason ?? null,
    after: { queuedWorkspaces: queued },
    ipAddress
  })

  return { queuedWorkspaces: queued }
}

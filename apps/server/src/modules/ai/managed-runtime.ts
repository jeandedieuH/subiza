import {
  type AiSlotExecutionConfig,
  type ModelPricePerMillion,
  resolveModelCandidateList
} from '@subiza/ai'
import { decryptSecret, encryptSecret, type KeyRingConfig } from '@subiza/auth'
import {
  aiUsageLedger,
  and,
  consumeAiCredits,
  type DbClients,
  ensureMonthlyAiCreditGrant,
  eq,
  expireDueAiCreditLots,
  gte,
  platformAiModels,
  platformAiProviders,
  platformAiRoutingProfiles,
  platformSettings,
  sql,
  workspaceSubscriptions,
  workspaces
} from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import {
  type AiBillingSource,
  type AiKillSwitchState,
  type AiProvider,
  type AiQuotaPolicy,
  type AiRoutingSlots,
  type EmbeddingConfig,
  type ManagedAiStatusDto,
  type PlatformAiRoutingProfileDto,
  planHasFeature,
  resolveCloudPlanTier,
  type WorkspaceAiConfig,
  type WorkspaceAiPolicy,
  workspaceAiConfigSchema,
  workspaceAiPolicySchema
} from '@subiza/shared'
import { isWorkspaceOwnedByPlatformAdmin } from '../../libs/entitlements'

export const PLATFORM_AI_ENCRYPTION_SCOPE = 'platform:ai'

function isTestRuntime(env?: { NODE_ENV?: AppEnv['NODE_ENV'] | undefined }): boolean {
  return env?.NODE_ENV === 'test' || process.env.NODE_ENV === 'test'
}

export function encryptPlatformAiSecret({
  payload,
  keyConfig
}: {
  payload: Record<string, unknown>
  keyConfig: KeyRingConfig
}): string {
  return encryptSecret({
    plaintext: JSON.stringify(payload),
    workspaceId: PLATFORM_AI_ENCRYPTION_SCOPE,
    keyConfig
  })
}

export function decryptPlatformAiSecret<T>({
  ciphertext,
  keyConfig
}: {
  ciphertext: string
  keyConfig: KeyRingConfig
}): T {
  return JSON.parse(
    decryptSecret({
      ciphertext,
      workspaceId: PLATFORM_AI_ENCRYPTION_SCOPE,
      keyConfig
    })
  ) as T
}

export const DEFAULT_AI_ROUTING_SLOTS: AiRoutingSlots = {
  router: {
    primaryModelRef: 'gateway:google/gemini-2.5-flash',
    fallbackModelRefs: ['gateway:openai/gpt-4.1-nano'],
    canaryModelRef: null,
    canaryPercent: 0,
    temperature: 0,
    maxOutputTokens: 500,
    timeoutMs: 15_000
  },
  support_agent: {
    primaryModelRef: 'gateway:openai/gpt-4.1-mini',
    fallbackModelRefs: ['gateway:google/gemini-2.5-flash', 'gateway:anthropic/claude-haiku-4.5'],
    canaryModelRef: null,
    canaryPercent: 0,
    temperature: 0.2,
    maxOutputTokens: 2400,
    timeoutMs: 30_000
  },
  copilot: {
    primaryModelRef: 'gateway:anthropic/claude-sonnet-4.5',
    fallbackModelRefs: ['gateway:openai/gpt-4.1'],
    canaryModelRef: null,
    canaryPercent: 0,
    temperature: 0.3,
    maxOutputTokens: 2200,
    timeoutMs: 30_000
  },
  embedding: {
    primaryModelRef: 'gateway:openai/text-embedding-3-small',
    dimensions: 1536
  }
}

export const DEFAULT_AI_QUOTA_POLICY: AiQuotaPolicy = {
  monthlyBudgetUsd: 25,
  monthlyTokenLimit: 5_000_000,
  softAlertPercent: 80,
  overBudgetAction: 'downgrade_model',
  downgradeModelRef: 'gateway:openai/gpt-4.1-nano'
}

export interface PlatformAiRuntimeState {
  providersConfig: WorkspaceAiConfig
  pricingOverrides: Record<string, ModelPricePerMillion>
  profilesByKey: Map<string, { slots: AiRoutingSlots; quota: AiQuotaPolicy }>
  killSwitch: AiKillSwitchState
  loadedAt: number
}

const CACHE_TTL_MS = 30_000
let cachedState: PlatformAiRuntimeState | null = null

export function invalidatePlatformAiCache(): void {
  cachedState = null
}

function profileKey(scope: string, scopeKey: string): string {
  return `${scope}:${scopeKey}`
}

export async function loadPlatformAiState({
  dbClients,
  keyConfig,
  env,
  forceRefresh = false
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  env: Pick<AppEnv, 'AI_GATEWAY_API_KEY'> & { NODE_ENV?: AppEnv['NODE_ENV'] | undefined }
  forceRefresh?: boolean
}): Promise<PlatformAiRuntimeState> {
  if (!forceRefresh && cachedState && Date.now() - cachedState.loadedAt < CACHE_TTL_MS) {
    return cachedState
  }

  const providers: WorkspaceAiConfig['providers'] = {}
  const pricingOverrides: Record<string, ModelPricePerMillion> = {}
  const profilesByKey = new Map<string, { slots: AiRoutingSlots; quota: AiQuotaPolicy }>()
  let killSwitch: AiKillSwitchState = { mode: 'active', reason: '' }

  try {
    const [providerRows, modelRows, profileRows, settingRows] = await Promise.all([
      dbClients.adminDb.select().from(platformAiProviders),
      dbClients.adminDb.select().from(platformAiModels),
      dbClients.adminDb.select().from(platformAiRoutingProfiles),
      dbClients.adminDb
        .select()
        .from(platformSettings)
        .where(eq(platformSettings.key, 'ai.kill_switch'))
        .limit(1)
    ])

    for (const row of providerRows) {
      if (!row.enabled) continue
      let apiKey: string | undefined
      if (row.credentialsEncrypted) {
        try {
          const decrypted = decryptPlatformAiSecret<{ apiKey?: string }>({
            ciphertext: row.credentialsEncrypted,
            keyConfig
          })
          apiKey = decrypted.apiKey
        } catch {
          apiKey = undefined
        }
      }
      if (!apiKey && row.provider === 'gateway' && env.AI_GATEWAY_API_KEY) {
        apiKey = env.AI_GATEWAY_API_KEY
      }
      providers[row.provider as AiProvider] = {
        enabled: row.enabled,
        ...(apiKey ? { apiKey } : {}),
        ...(row.baseUrl ? { baseUrl: row.baseUrl } : {}),
        ...(row.teamIdOrSlug ? { teamIdOrSlug: row.teamIdOrSlug } : {})
      }
    }

    if (!providers.gateway && env.AI_GATEWAY_API_KEY) {
      providers.gateway = { enabled: true, apiKey: env.AI_GATEWAY_API_KEY }
    }

    for (const model of modelRows) {
      if (model.inputCostPer1m !== null && model.outputCostPer1m !== null) {
        const entry: ModelPricePerMillion = {
          input: model.inputCostPer1m,
          output: model.outputCostPer1m,
          cachedInput: model.cachedInputCostPer1m
        }
        pricingOverrides[model.modelId.toLowerCase()] = entry
        pricingOverrides[model.modelRef.toLowerCase()] = entry
      }
    }

    for (const profile of profileRows) {
      profilesByKey.set(profileKey(profile.scope, profile.scopeKey), {
        slots: profile.slotsJson,
        quota: profile.quotaJson
      })
    }

    const ksRow = settingRows[0]
    if (ksRow?.valueJson) {
      const val = ksRow.valueJson as Partial<AiKillSwitchState>
      killSwitch = {
        mode: val.mode === 'paused' || val.mode === 'copilot_only' ? val.mode : 'active',
        reason: typeof val.reason === 'string' ? val.reason : '',
        ...(typeof val.updatedAt === 'string' ? { updatedAt: val.updatedAt } : {})
      }
    }
  } catch (error) {
    if (!isTestRuntime(env)) {
      throw error
    }
    if (env.AI_GATEWAY_API_KEY) {
      providers.gateway = { enabled: true, apiKey: env.AI_GATEWAY_API_KEY }
    }
  }

  cachedState = {
    providersConfig: { providers },
    pricingOverrides,
    profilesByKey,
    killSwitch,
    loadedAt: Date.now()
  }
  return cachedState
}

export function resolveRoutingProfileForWorkspace({
  state,
  workspaceId,
  planTier
}: {
  state: PlatformAiRuntimeState
  workspaceId: string
  planTier: string
}): { slots: AiRoutingSlots; quota: AiQuotaPolicy } {
  return (
    state.profilesByKey.get(profileKey('workspace', workspaceId)) ??
    state.profilesByKey.get(profileKey('plan_tier', planTier)) ??
    state.profilesByKey.get(profileKey('global', 'default')) ?? {
      slots: DEFAULT_AI_ROUTING_SLOTS,
      quota: DEFAULT_AI_QUOTA_POLICY
    }
  )
}

export async function getWorkspaceMonthlyUsage({
  dbClients,
  workspaceId,
  env
}: {
  dbClients: DbClients
  workspaceId: string
  env?: { NODE_ENV?: AppEnv['NODE_ENV'] | undefined } | undefined
}): Promise<{ spendUsd: number; totalTokens: number }> {
  const monthStart = new Date()
  monthStart.setUTCDate(1)
  monthStart.setUTCHours(0, 0, 0, 0)

  try {
    const [row] = await dbClients.adminDb
      .select({
        spendUsd: sql<number>`COALESCE(SUM(${aiUsageLedger.estimatedCostUsd}), 0)::float8`,
        totalTokens: sql<number>`COALESCE(SUM(${aiUsageLedger.inputTokens} + ${aiUsageLedger.outputTokens}), 0)::int`
      })
      .from(aiUsageLedger)
      .where(
        and(
          eq(aiUsageLedger.workspaceId, workspaceId),
          eq(aiUsageLedger.billingSource, 'managed'),
          gte(aiUsageLedger.createdAt, monthStart)
        )
      )
    return {
      spendUsd: Number(row?.spendUsd ?? 0),
      totalTokens: Number(row?.totalTokens ?? 0)
    }
  } catch (error) {
    if (!isTestRuntime(env)) {
      throw error
    }
    return { spendUsd: 0, totalTokens: 0 }
  }
}

function hasAnyEnabledProvider(config: WorkspaceAiConfig): boolean {
  return Object.entries(config.providers).some(([provider, entry]) => {
    if (!entry?.enabled) return false
    if (provider === 'ollama' || provider === 'vllm') return true
    return Boolean(entry.apiKey)
  })
}

export function decryptWorkspaceAiPayload({
  aiConfigEncrypted,
  workspaceId,
  keyConfig
}: {
  aiConfigEncrypted: string | null | undefined
  workspaceId: string
  keyConfig: KeyRingConfig
}): Record<string, unknown> {
  if (!aiConfigEncrypted) return {}
  try {
    return JSON.parse(
      decryptSecret({ ciphertext: aiConfigEncrypted, workspaceId, keyConfig })
    ) as Record<string, unknown>
  } catch {
    return {}
  }
}

export interface EffectiveWorkspaceAiResolution {
  managed: ManagedAiStatusDto
  billingSource: AiBillingSource
  workspaceAiConfig: WorkspaceAiConfig
  pricingOverrides: Record<string, ModelPricePerMillion>
  effectiveAutonomyMode: 'off' | 'copilot_only' | 'autonomous'
  blockedReason: string | null
  planTier: string
  isPlatformAdminExempt: boolean
  slotOverrides?:
    | {
        router?: AiSlotExecutionConfig | undefined
        supportAgent?: AiSlotExecutionConfig | undefined
        copilot?: AiSlotExecutionConfig | undefined
      }
    | undefined
}

export async function resolveEffectiveWorkspaceAi({
  dbClients,
  keyConfig,
  env,
  workspaceId,
  configuredAutonomyMode,
  configuredModels
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  env: Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE' | 'AI_GATEWAY_API_KEY' | 'ADMIN_ALLOWLIST_EMAILS'> & {
    NODE_ENV?: AppEnv['NODE_ENV'] | undefined
  }
  workspaceId: string
  configuredAutonomyMode: 'off' | 'copilot_only' | 'autonomous'
  configuredModels: { routerModel: string; agentModel: string; copilotModel: string }
}): Promise<EffectiveWorkspaceAiResolution> {
  const isCloud = env.SUBIZA_DEPLOYMENT_MODE === 'cloud'
  let workspaceRow: {
    planTier: string
    status: string
    aiPolicyJson: Partial<WorkspaceAiPolicy>
    aiConfigEncrypted: string | null
  } | null = null

  try {
    const [row] = await dbClients.adminDb
      .select({
        planTier: workspaces.planTier,
        status: workspaces.status,
        aiPolicyJson: workspaces.aiPolicyJson,
        aiConfigEncrypted: workspaces.aiConfigEncrypted
      })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .limit(1)
    workspaceRow = row ?? null
  } catch (error) {
    if (!isTestRuntime(env)) {
      throw error
    }
    workspaceRow = null
  }

  let isPlatformAdminExempt = false
  try {
    isPlatformAdminExempt = isCloud
      ? await isWorkspaceOwnedByPlatformAdmin({ dbClients, workspaceId, env })
      : false
  } catch (error) {
    if (!isTestRuntime(env)) {
      throw error
    }
  }

  const storedPlanTier = workspaceRow?.planTier ?? (isCloud ? 'free' : 'oss')
  const planTier = isPlatformAdminExempt ? 'enterprise' : storedPlanTier
  const aiPolicy = workspaceAiPolicySchema.parse(workspaceRow?.aiPolicyJson ?? {})
  const decryptedPayload = decryptWorkspaceAiPayload({
    aiConfigEncrypted: workspaceRow?.aiConfigEncrypted,
    workspaceId,
    keyConfig
  })
  const byokConfig = workspaceAiConfigSchema.parse({
    providers: (decryptedPayload.providers as Record<string, unknown> | undefined) ?? {}
  })

  const state = await loadPlatformAiState({ dbClients, keyConfig, env })
  const monthlyUsage = isCloud
    ? await getWorkspaceMonthlyUsage({ dbClients, workspaceId, env })
    : { spendUsd: 0, totalTokens: 0 }

  // Self-hosted instances always stay pure BYOK with workspace-selected models.
  if (!isCloud) {
    return {
      managed: {
        enabled: false,
        allowByokOverride: true,
        usingByok: true,
        planTier,
        killSwitchMode: 'active',
        effectiveModels: {
          router: configuredModels.routerModel,
          supportAgent: configuredModels.agentModel,
          copilot: configuredModels.copilotModel,
          embedding: null
        },
        monthlySpendUsd: monthlyUsage.spendUsd,
        monthlyBudgetUsd: null,
        monthlyTokensUsed: monthlyUsage.totalTokens,
        monthlyTokenLimit: null,
        quotaExceeded: false
      },
      billingSource: 'byok',
      workspaceAiConfig: byokConfig,
      pricingOverrides: state.pricingOverrides,
      effectiveAutonomyMode: configuredAutonomyMode,
      blockedReason: null,
      planTier,
      isPlatformAdminExempt
    }
  }

  const profile = resolveRoutingProfileForWorkspace({ state, workspaceId, planTier })
  const monthlyBudgetUsd =
    aiPolicy.monthlyBudgetUsdOverride !== undefined
      ? aiPolicy.monthlyBudgetUsdOverride
      : profile.quota.monthlyBudgetUsd
  const monthlyTokenLimit =
    aiPolicy.monthlyTokenLimitOverride !== undefined
      ? aiPolicy.monthlyTokenLimitOverride
      : profile.quota.monthlyTokenLimit
  const overBudgetAction = aiPolicy.overBudgetActionOverride ?? profile.quota.overBudgetAction

  const budgetExceeded =
    monthlyBudgetUsd !== null && monthlyBudgetUsd >= 0 && monthlyUsage.spendUsd >= monthlyBudgetUsd
  const tokensExceeded =
    monthlyTokenLimit !== null &&
    monthlyTokenLimit >= 0 &&
    monthlyUsage.totalTokens >= monthlyTokenLimit

  let subscriptionCreditDepleted = false
  if (!isPlatformAdminExempt && planTier !== 'free') {
    try {
      await expireDueAiCreditLots({ dbClients, workspaceId })
      await ensureMonthlyAiCreditGrant({ dbClients, workspaceId })
      const [sub] = await dbClients.adminDb
        .select({
          aiCreditBalance: workspaceSubscriptions.aiCreditBalance,
          planTier: workspaceSubscriptions.planTier
        })
        .from(workspaceSubscriptions)
        .where(eq(workspaceSubscriptions.workspaceId, workspaceId))
        .limit(1)
      if (sub && sub.planTier !== 'free' && sub.aiCreditBalance <= 0) {
        subscriptionCreditDepleted = true
      }
    } catch {
      subscriptionCreditDepleted = false
    }
  }

  const quotaExceeded =
    !isPlatformAdminExempt && (budgetExceeded || tokensExceeded || subscriptionCreditDepleted)

  const planAllowsAi = planTier !== 'free'
  const effectiveAllowByok =
    aiPolicy.allowByokOverride ??
    (isPlatformAdminExempt || planHasFeature(resolveCloudPlanTier(planTier), 'aiByok'))
  const usingByok = Boolean(planAllowsAi && effectiveAllowByok && hasAnyEnabledProvider(byokConfig))

  let effectiveAutonomyMode = configuredAutonomyMode
  let blockedReason: string | null = null

  if (workspaceRow?.status === 'suspended') {
    effectiveAutonomyMode = 'off'
    blockedReason = 'Workspace is suspended'
  } else if (aiPolicy.aiPaused || state.killSwitch.mode === 'paused') {
    effectiveAutonomyMode = 'off'
    blockedReason =
      state.killSwitch.mode === 'paused'
        ? state.killSwitch.reason || 'AI engine paused by platform administrator'
        : 'AI paused for this workspace'
  } else if (state.killSwitch.mode === 'copilot_only' && effectiveAutonomyMode === 'autonomous') {
    effectiveAutonomyMode = 'copilot_only'
  }

  if (!planAllowsAi && blockedReason === null) {
    effectiveAutonomyMode = 'off'
    blockedReason = 'AI is not included in the Free plan'
  } else if (!usingByok && subscriptionCreditDepleted && blockedReason === null) {
    // Hard-block managed AI when credit balance hits 0 regardless of overBudgetAction.
    effectiveAutonomyMode = 'off'
    blockedReason =
      'Managed AI credits exhausted. Buy a credit top-up, upgrade your plan, or configure your own AI provider key (BYOK).'
  } else if (!usingByok && quotaExceeded && blockedReason === null) {
    if (overBudgetAction === 'pause_ai') {
      effectiveAutonomyMode = 'off'
      blockedReason = 'Monthly workspace AI quota exceeded'
    } else if (overBudgetAction === 'copilot_only' && effectiveAutonomyMode === 'autonomous') {
      effectiveAutonomyMode = 'copilot_only'
    }
  }

  const downgradeModel =
    !usingByok && quotaExceeded && overBudgetAction === 'downgrade_model'
      ? profile.quota.downgradeModelRef
      : null

  const routerPrimary = aiPolicy.routerModelOverride ?? profile.slots.router.primaryModelRef
  const agentPrimary =
    downgradeModel ?? aiPolicy.agentModelOverride ?? profile.slots.support_agent.primaryModelRef
  const copilotPrimary =
    downgradeModel ?? aiPolicy.copilotModelOverride ?? profile.slots.copilot.primaryModelRef
  const embeddingPrimary =
    aiPolicy.embeddingModelOverride ?? profile.slots.embedding.primaryModelRef

  if (usingByok) {
    return {
      managed: {
        enabled: true,
        allowByokOverride: true,
        usingByok: true,
        planTier,
        killSwitchMode: state.killSwitch.mode,
        effectiveModels: {
          router: configuredModels.routerModel,
          supportAgent: configuredModels.agentModel,
          copilot: configuredModels.copilotModel,
          embedding: null
        },
        monthlySpendUsd: monthlyUsage.spendUsd,
        monthlyBudgetUsd,
        monthlyTokensUsed: monthlyUsage.totalTokens,
        monthlyTokenLimit,
        quotaExceeded
      },
      billingSource: 'byok',
      workspaceAiConfig: byokConfig,
      pricingOverrides: state.pricingOverrides,
      effectiveAutonomyMode,
      blockedReason,
      planTier,
      isPlatformAdminExempt
    }
  }

  const routerCandidates = resolveModelCandidateList({
    primaryModelRef: routerPrimary,
    fallbackModelRefs: profile.slots.router.fallbackModelRefs,
    canaryModelRef: profile.slots.router.canaryModelRef,
    canaryPercent: profile.slots.router.canaryPercent
  })
  const agentCandidates = resolveModelCandidateList({
    primaryModelRef: agentPrimary,
    fallbackModelRefs: profile.slots.support_agent.fallbackModelRefs,
    canaryModelRef: downgradeModel ? null : profile.slots.support_agent.canaryModelRef,
    canaryPercent: downgradeModel ? 0 : profile.slots.support_agent.canaryPercent
  })
  const copilotCandidates = resolveModelCandidateList({
    primaryModelRef: copilotPrimary,
    fallbackModelRefs: profile.slots.copilot.fallbackModelRefs,
    canaryModelRef: downgradeModel ? null : profile.slots.copilot.canaryModelRef,
    canaryPercent: downgradeModel ? 0 : profile.slots.copilot.canaryPercent
  })

  return {
    managed: {
      enabled: true,
      allowByokOverride: effectiveAllowByok,
      usingByok: false,
      planTier,
      killSwitchMode: state.killSwitch.mode,
      effectiveModels: {
        router: routerCandidates[0] ?? routerPrimary,
        supportAgent: agentCandidates[0] ?? agentPrimary,
        copilot: copilotCandidates[0] ?? copilotPrimary,
        embedding: embeddingPrimary
      },
      monthlySpendUsd: monthlyUsage.spendUsd,
      monthlyBudgetUsd,
      monthlyTokensUsed: monthlyUsage.totalTokens,
      monthlyTokenLimit,
      quotaExceeded
    },
    billingSource: 'managed',
    workspaceAiConfig: state.providersConfig,
    pricingOverrides: state.pricingOverrides,
    effectiveAutonomyMode,
    blockedReason,
    planTier,
    isPlatformAdminExempt,
    slotOverrides: {
      router: {
        candidateModelRefs: routerCandidates,
        temperature: profile.slots.router.temperature,
        maxOutputTokens: profile.slots.router.maxOutputTokens,
        timeoutMs: profile.slots.router.timeoutMs
      },
      supportAgent: {
        candidateModelRefs: agentCandidates,
        temperature: profile.slots.support_agent.temperature,
        maxOutputTokens: profile.slots.support_agent.maxOutputTokens,
        timeoutMs: profile.slots.support_agent.timeoutMs
      },
      copilot: {
        candidateModelRefs: copilotCandidates,
        temperature: profile.slots.copilot.temperature,
        maxOutputTokens: profile.slots.copilot.maxOutputTokens,
        timeoutMs: profile.slots.copilot.timeoutMs
      }
    }
  }
}

export async function resolveEffectiveEmbeddingConfig({
  dbClients,
  keyConfig,
  env,
  workspaceId
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  env: Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE' | 'AI_GATEWAY_API_KEY' | 'ADMIN_ALLOWLIST_EMAILS'> & {
    NODE_ENV?: AppEnv['NODE_ENV'] | undefined
  }
  workspaceId: string
}): Promise<{ config: EmbeddingConfig | null; managed: boolean }> {
  const isCloud = env.SUBIZA_DEPLOYMENT_MODE === 'cloud'
  let workspaceRow: {
    planTier: string
    aiPolicyJson: Partial<WorkspaceAiPolicy>
    aiConfigEncrypted: string | null
  } | null = null

  try {
    const [row] = await dbClients.adminDb
      .select({
        planTier: workspaces.planTier,
        aiPolicyJson: workspaces.aiPolicyJson,
        aiConfigEncrypted: workspaces.aiConfigEncrypted
      })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .limit(1)
    workspaceRow = row ?? null
  } catch (error) {
    if (!isTestRuntime(env)) {
      throw error
    }
    workspaceRow = null
  }

  let isPlatformAdminExempt = false
  try {
    isPlatformAdminExempt = isCloud
      ? await isWorkspaceOwnedByPlatformAdmin({ dbClients, workspaceId, env })
      : false
  } catch (error) {
    if (!isTestRuntime(env)) {
      throw error
    }
  }

  const decryptedPayload = decryptWorkspaceAiPayload({
    aiConfigEncrypted: workspaceRow?.aiConfigEncrypted,
    workspaceId,
    keyConfig
  })
  const byokEmbedding = (decryptedPayload.knowledgeEmbedding as EmbeddingConfig | undefined) ?? null
  const aiPolicy = workspaceAiPolicySchema.parse(workspaceRow?.aiPolicyJson ?? {})

  const effectivePlanTier = isPlatformAdminExempt
    ? 'enterprise'
    : (workspaceRow?.planTier ?? (isCloud ? 'free' : 'oss'))
  if (isCloud && effectivePlanTier === 'free') {
    return { config: null, managed: true }
  }
  const effectiveAllowByok =
    aiPolicy.allowByokOverride ??
    (isPlatformAdminExempt || planHasFeature(resolveCloudPlanTier(effectivePlanTier), 'aiByok'))

  if (!isCloud || (effectiveAllowByok && byokEmbedding)) {
    return { config: byokEmbedding, managed: false }
  }

  const state = await loadPlatformAiState({ dbClients, keyConfig, env })
  const profile = resolveRoutingProfileForWorkspace({
    state,
    workspaceId,
    planTier: effectivePlanTier
  })
  const embeddingRef = aiPolicy.embeddingModelOverride ?? profile.slots.embedding.primaryModelRef
  const [providerRaw, ...rest] = embeddingRef.split(':')
  const model = rest.join(':')
  if (!providerRaw || !model) return { config: null, managed: true }

  const providerCfg = state.providersConfig.providers[providerRaw as AiProvider]
  if (providerRaw === 'gateway') {
    const apiKey = providerCfg?.apiKey ?? env.AI_GATEWAY_API_KEY
    if (!apiKey) return { config: null, managed: true }
    return {
      managed: true,
      config: {
        provider: 'gateway',
        model,
        dimensions: profile.slots.embedding.dimensions,
        apiKey,
        ...(providerCfg?.baseUrl ? { baseUrl: providerCfg.baseUrl } : {})
      }
    }
  }

  if (providerRaw === 'openai' || providerRaw === 'gemini' || providerRaw === 'ollama') {
    return {
      managed: true,
      config: {
        provider: providerRaw,
        model,
        dimensions: profile.slots.embedding.dimensions,
        ...(providerCfg?.apiKey ? { apiKey: providerCfg.apiKey } : {}),
        ...(providerCfg?.baseUrl ? { baseUrl: providerCfg.baseUrl } : {})
      }
    }
  }

  return { config: null, managed: true }
}

export function mapRoutingProfileRow(
  row: typeof platformAiRoutingProfiles.$inferSelect
): PlatformAiRoutingProfileDto {
  return {
    id: row.id,
    scope: row.scope as PlatformAiRoutingProfileDto['scope'],
    scopeKey: row.scopeKey,
    slots: row.slotsJson,
    quota: row.quotaJson,
    updatedAt: row.updatedAt.toISOString()
  }
}

/**
 * Deducts AI credits from `workspace_subscriptions.ai_credit_balance` and appends a ledger
 * row whenever a cloud-billed workspace has an active subscription record.
 */
export async function recordManagedAiCreditUsage({
  dbClients,
  workspaceId,
  credits,
  metadata = {}
}: {
  dbClients: DbClients
  workspaceId: string
  credits: number
  metadata?: Record<string, unknown>
}): Promise<boolean> {
  if (credits <= 0) return true
  try {
    return await consumeAiCredits({ dbClients, workspaceId, credits, metadata })
  } catch {
    // Non-fatal in OSS/test environments where cloud billing tables have not been initialized.
    return true
  }
}

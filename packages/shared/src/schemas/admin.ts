import { z } from 'zod'
import {
  AI_KILL_SWITCH_MODE_VALUES,
  AI_MODEL_KIND_VALUES,
  AI_MODEL_STATUS_VALUES,
  AI_OVER_BUDGET_ACTION_VALUES,
  AI_PROVIDER_VALUES,
  PLAN_TIER_VALUES,
  PLATFORM_ROLE_VALUES,
  WORKSPACE_STATUS_VALUES
} from '../constants'
import { aiModelRefSchema } from './ai'
import { platformAnnouncementSchema } from './onboarding'
import { isHttpUrl } from './url'

export const workspaceAiPolicySchema = z.object({
  // Undefined lets workspace plans with `aiByok` allow BYOK by default; explicit true/false overrides.
  allowByokOverride: z.boolean().optional(),
  aiPaused: z.boolean().default(false),
  monthlyBudgetUsdOverride: z.number().nonnegative().nullable().optional(),
  monthlyTokenLimitOverride: z.number().int().nonnegative().nullable().optional(),
  overBudgetActionOverride: z.enum(AI_OVER_BUDGET_ACTION_VALUES).nullable().optional(),
  routerModelOverride: aiModelRefSchema.nullable().optional(),
  agentModelOverride: aiModelRefSchema.nullable().optional(),
  copilotModelOverride: aiModelRefSchema.nullable().optional(),
  embeddingModelOverride: aiModelRefSchema.nullable().optional()
})

export type WorkspaceAiPolicy = z.infer<typeof workspaceAiPolicySchema>

export const platformAiProviderDtoSchema = z.object({
  id: z.string(),
  provider: z.enum(AI_PROVIDER_VALUES),
  displayName: z.string(),
  configured: z.boolean(),
  envFallbackConfigured: z.boolean(),
  enabled: z.boolean(),
  priority: z.number().int(),
  baseUrl: z.string().nullable(),
  teamIdOrSlug: z.string().nullable(),
  healthStatus: z.enum(['unknown', 'healthy', 'error']),
  lastTestedAt: z.string().nullable(),
  lastError: z.string().nullable(),
  updatedAt: z.string()
})

export type PlatformAiProviderDto = z.infer<typeof platformAiProviderDtoSchema>

export const upsertPlatformAiProviderInputSchema = z.object({
  displayName: z.string().trim().min(1).max(120).optional(),
  apiKey: z.string().trim().min(1).optional(),
  clearApiKey: z.boolean().optional(),
  baseUrl: z
    .union([
      z.string().trim().url().refine(isHttpUrl, { message: 'URL must use http:// or https://' }),
      z.literal(''),
      z.null()
    ])
    .optional(),
  teamIdOrSlug: z.union([z.string().trim().min(1).max(160), z.literal(''), z.null()]).optional(),
  enabled: z.boolean(),
  priority: z.number().int().min(0).max(1000).optional()
})

export type UpsertPlatformAiProviderInput = z.infer<typeof upsertPlatformAiProviderInputSchema>

export const platformAiModelCapabilitiesSchema = z.object({
  structuredOutput: z.boolean().default(true),
  tools: z.boolean().default(true),
  caching: z.boolean().default(false),
  reasoning: z.boolean().default(false)
})

export type PlatformAiModelCapabilities = z.infer<typeof platformAiModelCapabilitiesSchema>

export const platformAiModelDtoSchema = z.object({
  id: z.string(),
  modelRef: aiModelRefSchema,
  provider: z.enum(AI_PROVIDER_VALUES),
  modelId: z.string(),
  displayName: z.string(),
  kind: z.enum(AI_MODEL_KIND_VALUES),
  dimensions: z.number().int().positive().nullable(),
  inputCostPer1m: z.number().nonnegative().nullable(),
  outputCostPer1m: z.number().nonnegative().nullable(),
  cachedInputCostPer1m: z.number().nonnegative().nullable(),
  contextWindow: z.number().int().positive().nullable(),
  capabilities: platformAiModelCapabilitiesSchema,
  status: z.enum(AI_MODEL_STATUS_VALUES),
  createdAt: z.string(),
  updatedAt: z.string()
})

export type PlatformAiModelDto = z.infer<typeof platformAiModelDtoSchema>

export const upsertPlatformAiModelInputSchema = z.object({
  modelRef: aiModelRefSchema,
  displayName: z.string().trim().min(2).max(160),
  kind: z.enum(AI_MODEL_KIND_VALUES).default('chat'),
  dimensions: z.number().int().positive().nullable().optional(),
  inputCostPer1m: z.number().nonnegative().nullable().optional(),
  outputCostPer1m: z.number().nonnegative().nullable().optional(),
  cachedInputCostPer1m: z.number().nonnegative().nullable().optional(),
  contextWindow: z.number().int().positive().nullable().optional(),
  capabilities: platformAiModelCapabilitiesSchema.optional(),
  status: z.enum(AI_MODEL_STATUS_VALUES).default('active')
})

export type UpsertPlatformAiModelInput = z.infer<typeof upsertPlatformAiModelInputSchema>

export const updatePlatformAiModelInputSchema = upsertPlatformAiModelInputSchema
  .omit({ modelRef: true })
  .partial()

export type UpdatePlatformAiModelInput = z.infer<typeof updatePlatformAiModelInputSchema>

export const aiSlotRoutingSchema = z.object({
  primaryModelRef: aiModelRefSchema,
  fallbackModelRefs: z.array(aiModelRefSchema).max(5).default([]),
  canaryModelRef: aiModelRefSchema.nullable().default(null),
  canaryPercent: z.number().int().min(0).max(100).default(0),
  temperature: z.number().min(0).max(2).default(0.2),
  maxOutputTokens: z.number().int().min(64).max(32_000).default(2000),
  timeoutMs: z.number().int().min(1000).max(120_000).default(30_000)
})

export type AiSlotRouting = z.infer<typeof aiSlotRoutingSchema>

export const aiEmbeddingSlotRoutingSchema = z.object({
  primaryModelRef: aiModelRefSchema,
  dimensions: z
    .union([z.literal(768), z.literal(1024), z.literal(1536), z.literal(3072)])
    .default(1536)
})

export type AiEmbeddingSlotRouting = z.infer<typeof aiEmbeddingSlotRoutingSchema>

export const aiRoutingSlotsSchema = z.object({
  router: aiSlotRoutingSchema,
  support_agent: aiSlotRoutingSchema,
  copilot: aiSlotRoutingSchema,
  embedding: aiEmbeddingSlotRoutingSchema
})

export type AiRoutingSlots = z.infer<typeof aiRoutingSlotsSchema>

export const aiQuotaPolicySchema = z.object({
  monthlyBudgetUsd: z.number().nonnegative().nullable().default(null),
  monthlyTokenLimit: z.number().int().nonnegative().nullable().default(null),
  softAlertPercent: z.number().int().min(10).max(100).default(80),
  overBudgetAction: z.enum(AI_OVER_BUDGET_ACTION_VALUES).default('warn_only'),
  downgradeModelRef: aiModelRefSchema.nullable().default(null)
})

export type AiQuotaPolicy = z.infer<typeof aiQuotaPolicySchema>

export const platformAiRoutingProfileDtoSchema = z.object({
  id: z.string(),
  scope: z.enum(['global', 'plan_tier', 'workspace']),
  scopeKey: z.string(),
  slots: aiRoutingSlotsSchema,
  quota: aiQuotaPolicySchema,
  updatedAt: z.string()
})

export type PlatformAiRoutingProfileDto = z.infer<typeof platformAiRoutingProfileDtoSchema>

export const upsertPlatformAiRoutingProfileInputSchema = z.object({
  slots: aiRoutingSlotsSchema,
  quota: aiQuotaPolicySchema,
  reason: z.string().trim().max(500).optional()
})

export type UpsertPlatformAiRoutingProfileInput = z.infer<
  typeof upsertPlatformAiRoutingProfileInputSchema
>

export const aiPlaygroundInputSchema = z.object({
  modelRef: aiModelRefSchema,
  fallbackModelRefs: z.array(aiModelRefSchema).max(5).default([]),
  mode: z.enum(['router', 'support_agent', 'copilot']).default('support_agent'),
  customerMessage: z.string().trim().min(1).max(8000),
  knowledgeExcerpt: z.string().trim().max(8000).default(''),
  systemPrompt: z.string().trim().max(8000).default(''),
  temperature: z.number().min(0).max(2).default(0.2),
  maxOutputTokens: z.number().int().min(64).max(16_000).default(1500)
})

export type AiPlaygroundInput = z.infer<typeof aiPlaygroundInputSchema>

export const aiPlaygroundResultSchema = z.object({
  ok: z.boolean(),
  modelUsed: z.string(),
  fallbackUsed: z.boolean(),
  latencyMs: z.number().int().nonnegative(),
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  cachedTokens: z.number().int().nonnegative(),
  estimatedCostUsd: z.number().nonnegative().nullable(),
  output: z.unknown().nullable(),
  error: z.string().nullable()
})

export type AiPlaygroundResult = z.infer<typeof aiPlaygroundResultSchema>

export const aiKillSwitchSchema = z.object({
  mode: z.enum(AI_KILL_SWITCH_MODE_VALUES).default('active'),
  reason: z.string().trim().max(500).default(''),
  updatedAt: z.string().optional()
})

export type AiKillSwitchState = z.infer<typeof aiKillSwitchSchema>

export const platformFlagsSchema = z.object({
  signupEnabledOverride: z.boolean().nullable().default(null),
  defaultMaxOwnedWorkspaces: z.number().int().min(1).max(100).default(3),
  maintenanceMode: z.boolean().default(false),
  announcement: platformAnnouncementSchema.nullable().default(null)
})

export type PlatformFlagsState = z.infer<typeof platformFlagsSchema>

export const adminGatewayCreditsSchema = z.object({
  configured: z.boolean(),
  balance: z.string().nullable(),
  totalUsed: z.string().nullable(),
  error: z.string().nullable()
})

export type AdminGatewayCreditsDto = z.infer<typeof adminGatewayCreditsSchema>

export const adminAttentionItemSchema = z.object({
  id: z.string(),
  severity: z.enum(['info', 'warning', 'critical']),
  kind: z.enum(['quota', 'provider', 'job', 'sync']),
  title: z.string(),
  detail: z.string(),
  targetPath: z.string()
})

export type AdminAttentionItem = z.infer<typeof adminAttentionItemSchema>

export const adminOverviewDtoSchema = z.object({
  kpis: z.object({
    totalWorkspaces: z.number().int().nonnegative(),
    activeWorkspaces7d: z.number().int().nonnegative(),
    totalUsers: z.number().int().nonnegative(),
    conversations30d: z.number().int().nonnegative(),
    aiDeflectionPercent30d: z.number().nullable(),
    mtdAiSpendUsd: z.number().nonnegative(),
    todayAiSpendUsd: z.number().nonnegative(),
    p95LatencyMs: z.number().int().nonnegative().nullable(),
    aiErrorOrFallbackRatePercent: z.number().nonnegative()
  }),
  killSwitch: aiKillSwitchSchema,
  gatewayCredits: adminGatewayCreditsSchema,
  attention: z.array(adminAttentionItemSchema)
})

export type AdminOverviewDto = z.infer<typeof adminOverviewDtoSchema>

export const adminWorkspaceSummarySchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  planTier: z.string(),
  status: z.enum(WORKSPACE_STATUS_VALUES),
  memberCount: z.number().int().nonnegative(),
  conversations30d: z.number().int().nonnegative(),
  mtdAiSpendUsd: z.number().nonnegative(),
  mtdTokens: z.number().int().nonnegative(),
  monthlyBudgetUsd: z.number().nonnegative().nullable(),
  allowByokOverride: z.boolean(),
  aiPaused: z.boolean(),
  createdAt: z.string()
})

export type AdminWorkspaceSummaryDto = z.infer<typeof adminWorkspaceSummarySchema>

export const adminWorkspaceMemberSchema = z.object({
  userId: z.string(),
  name: z.string(),
  email: z.string(),
  role: z.string(),
  presenceStatus: z.string(),
  createdAt: z.string()
})

export const adminWorkspaceDetailSchema = adminWorkspaceSummarySchema.extend({
  customDomain: z.string().nullable(),
  retentionDays: z.number().int(),
  suspendedAt: z.string().nullable(),
  suspendedReason: z.string().nullable(),
  aiPolicy: workspaceAiPolicySchema,
  effectiveModels: z.object({
    router: z.string(),
    supportAgent: z.string(),
    copilot: z.string(),
    embedding: z.string().nullable()
  }),
  channels: z.array(
    z.object({
      id: z.string(),
      provider: z.string(),
      name: z.string(),
      status: z.string(),
      lastError: z.string().nullable()
    })
  ),
  kbStats: z.object({
    articlesCount: z.number().int().nonnegative(),
    chunksCount: z.number().int().nonnegative()
  }),
  members: z.array(adminWorkspaceMemberSchema)
})

export type AdminWorkspaceDetailDto = z.infer<typeof adminWorkspaceDetailSchema>

export const adminUpdateWorkspaceInputSchema = z.object({
  planTier: z.enum(PLAN_TIER_VALUES).optional(),
  status: z.enum(WORKSPACE_STATUS_VALUES).optional(),
  suspendedReason: z.string().trim().max(500).nullable().optional(),
  retentionDays: z.number().int().min(30).max(3650).optional(),
  aiPolicy: workspaceAiPolicySchema.partial().optional(),
  reason: z.string().trim().min(2).max(500).optional()
})

export type AdminUpdateWorkspaceInput = z.infer<typeof adminUpdateWorkspaceInputSchema>

export const adminUserSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  emailVerified: z.boolean(),
  twoFactorEnabled: z.boolean(),
  platformRole: z.enum(PLATFORM_ROLE_VALUES),
  workspaceCount: z.number().int().nonnegative(),
  activeSessionCount: z.number().int().nonnegative(),
  createdAt: z.string()
})

export type AdminUserSummaryDto = z.infer<typeof adminUserSummarySchema>

export const adminUpdateUserInputSchema = z.object({
  platformRole: z.enum(PLATFORM_ROLE_VALUES).optional(),
  emailVerified: z.boolean().optional(),
  reason: z.string().trim().min(2).max(500).optional()
})

export type AdminUpdateUserInput = z.infer<typeof adminUpdateUserInputSchema>

export const adminAnalyticsOverviewSchema = z.object({
  range: z.object({ from: z.string(), to: z.string() }),
  granularity: z.enum(['hour', 'day']),
  totals: z.object({
    conversationsOpened: z.number().int().nonnegative(),
    conversationsResolved: z.number().int().nonnegative(),
    aiDeflected: z.number().int().nonnegative(),
    humanEscalated: z.number().int().nonnegative(),
    aiDeflectionPercent: z.number().nullable(),
    avgFirstResponseMs: z.number().nullable(),
    avgResolutionMs: z.number().nullable(),
    slaPercent: z.number().nullable(),
    csatAverage: z.number().nullable(),
    csatCount: z.number().int().nonnegative(),
    aiTokensTotal: z.number().int().nonnegative(),
    aiCostUsd: z.number().nonnegative()
  }),
  series: z.array(
    z.object({
      bucketStart: z.string(),
      conversationsOpened: z.number().int().nonnegative(),
      conversationsResolved: z.number().int().nonnegative(),
      aiDeflected: z.number().int().nonnegative(),
      aiCostUsd: z.number().nonnegative()
    })
  )
})

export type AdminAnalyticsOverviewDto = z.infer<typeof adminAnalyticsOverviewSchema>

export const adminAiEconomicsSchema = z.object({
  days: z.number().int(),
  totals: z.object({
    totalRequests: z.number().int().nonnegative(),
    managedSpendUsd: z.number().nonnegative(),
    byokSpendUsd: z.number().nonnegative(),
    totalTokens: z.number().int().nonnegative(),
    cachedTokens: z.number().int().nonnegative(),
    cacheHitPercent: z.number().nonnegative(),
    fallbackPercent: z.number().nonnegative(),
    p50LatencyMs: z.number().int().nonnegative().nullable(),
    p95LatencyMs: z.number().int().nonnegative().nullable(),
    p99LatencyMs: z.number().int().nonnegative().nullable()
  }),
  byModel: z.array(
    z.object({
      provider: z.string(),
      model: z.string(),
      requests: z.number().int().nonnegative(),
      inputTokens: z.number().int().nonnegative(),
      outputTokens: z.number().int().nonnegative(),
      cachedTokens: z.number().int().nonnegative(),
      costUsd: z.number().nonnegative(),
      avgLatencyMs: z.number().int().nonnegative()
    })
  ),
  byTier: z.array(
    z.object({
      tier: z.string(),
      requests: z.number().int().nonnegative(),
      tokens: z.number().int().nonnegative(),
      costUsd: z.number().nonnegative()
    })
  ),
  topWorkspaces: z.array(
    z.object({
      workspaceId: z.string(),
      slug: z.string(),
      name: z.string(),
      planTier: z.string(),
      requests: z.number().int().nonnegative(),
      tokens: z.number().int().nonnegative(),
      costUsd: z.number().nonnegative()
    })
  )
})

export type AdminAiEconomicsDto = z.infer<typeof adminAiEconomicsSchema>

export const adminSystemHealthSchema = z.object({
  database: z.object({ ok: z.boolean(), latencyMs: z.number().int().nonnegative() }),
  runtime: z.object({
    deploymentMode: z.enum(['self-hosted', 'cloud']),
    pubsubDriver: z.enum(['postgres', 'valkey']),
    storageDriver: z.enum(['local', 's3']),
    mailDriver: z.string(),
    uptimeSeconds: z.number().int().nonnegative()
  }),
  queues: z.array(
    z.object({
      name: z.string(),
      created: z.number().int().nonnegative(),
      active: z.number().int().nonnegative(),
      failed: z.number().int().nonnegative(),
      completed: z.number().int().nonnegative()
    })
  ),
  failedJobs: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      data: z.unknown(),
      output: z.unknown(),
      retryCount: z.number().int().nonnegative(),
      createdOn: z.string()
    })
  ),
  failingSyncs: z.object({
    channels: z.array(
      z.object({
        id: z.string(),
        workspaceId: z.string(),
        workspaceName: z.string(),
        provider: z.string(),
        name: z.string(),
        lastError: z.string().nullable()
      })
    ),
    kbSources: z.array(
      z.object({
        id: z.string(),
        workspaceId: z.string(),
        workspaceName: z.string(),
        type: z.string(),
        name: z.string(),
        lastError: z.string().nullable()
      })
    )
  })
})

export type AdminSystemHealthDto = z.infer<typeof adminSystemHealthSchema>

export const platformAuditLogDtoSchema = z.object({
  id: z.string(),
  actorUserId: z.string().nullable(),
  actorEmail: z.string().nullable(),
  actorName: z.string().nullable(),
  action: z.string(),
  targetType: z.string(),
  targetId: z.string(),
  reason: z.string().nullable(),
  before: z.unknown().nullable(),
  after: z.unknown().nullable(),
  ipAddress: z.string().nullable(),
  createdAt: z.string()
})

export type PlatformAuditLogDto = z.infer<typeof platformAuditLogDtoSchema>

export const impersonationSessionDtoSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  workspaceSlug: z.string(),
  workspaceName: z.string(),
  readOnly: z.boolean(),
  reason: z.string(),
  expiresAt: z.string(),
  launchUrl: z.string()
})

export type ImpersonationSessionDto = z.infer<typeof impersonationSessionDtoSchema>

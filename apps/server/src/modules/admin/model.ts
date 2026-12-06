import {
  AI_PROVIDER_VALUES,
  adminAiEconomicsSchema,
  adminAnalyticsOverviewSchema,
  adminGatewayCreditsSchema,
  adminOverviewDtoSchema,
  adminSystemHealthSchema,
  adminUpdateUserInputSchema,
  adminUpdateWorkspaceInputSchema,
  adminUserSummarySchema,
  adminWorkspaceDetailSchema,
  adminWorkspaceSummarySchema,
  aiKillSwitchSchema,
  aiPlaygroundInputSchema,
  aiPlaygroundResultSchema,
  flexibleIdSchema,
  impersonationSessionDtoSchema,
  PLATFORM_ROLE_VALUES,
  platformAiModelDtoSchema,
  platformAiProviderDtoSchema,
  platformAiRoutingProfileDtoSchema,
  platformAuditLogDtoSchema,
  platformFlagsSchema,
  updatePlatformAiModelInputSchema,
  upsertPlatformAiModelInputSchema,
  upsertPlatformAiProviderInputSchema,
  upsertPlatformAiRoutingProfileInputSchema
} from '@subiza/shared'
import { z } from 'zod'

export const AdminModel = {
  errorResponse: z.object({ error: z.string() }),
  okResponse: z.object({ ok: z.boolean() }),
  meResponse: z.object({
    user: z.object({
      id: z.string(),
      name: z.string(),
      email: z.string(),
      platformRole: z.enum(PLATFORM_ROLE_VALUES),
      twoFactorEnabled: z.boolean()
    }),
    deploymentMode: z.enum(['self-hosted', 'cloud'])
  }),
  overviewResponse: adminOverviewDtoSchema,
  providerParams: z.object({ provider: z.enum(AI_PROVIDER_VALUES) }),
  modelParams: z.object({ modelId: flexibleIdSchema('platformAiModel') }),
  routingParams: z.object({
    scope: z.enum(['global', 'plan_tier', 'workspace']),
    scopeKey: z.string().trim().min(1).max(120)
  }),
  workspaceParams: z.object({ workspaceId: flexibleIdSchema('workspace') }),
  userParams: z.object({ userId: flexibleIdSchema('user') }),
  jobParams: z.object({ jobId: z.string().uuid() }),
  impersonationParams: z.object({ sessionId: flexibleIdSchema('impersonationSession') }),
  impersonationExchangeBody: z.object({ token: z.string().trim().min(16).max(256) }),
  providersResponse: z.object({ providers: z.array(platformAiProviderDtoSchema) }),
  providerResponse: z.object({ provider: platformAiProviderDtoSchema }),
  upsertProviderBody: upsertPlatformAiProviderInputSchema,
  testProviderResponse: z.object({
    ok: z.boolean(),
    latencyMs: z.number().int().nonnegative(),
    error: z.string().nullable()
  }),
  gatewayCreditsResponse: adminGatewayCreditsSchema,
  gatewaySyncResponse: z.object({
    synced: z.number().int().nonnegative(),
    created: z.number().int().nonnegative(),
    updated: z.number().int().nonnegative()
  }),
  modelsResponse: z.object({ models: z.array(platformAiModelDtoSchema) }),
  modelResponse: z.object({ model: platformAiModelDtoSchema }),
  createModelBody: upsertPlatformAiModelInputSchema,
  updateModelBody: updatePlatformAiModelInputSchema,
  routingListResponse: z.object({ profiles: z.array(platformAiRoutingProfileDtoSchema) }),
  routingResponse: z.object({ profile: platformAiRoutingProfileDtoSchema }),
  upsertRoutingBody: upsertPlatformAiRoutingProfileInputSchema,
  playgroundBody: aiPlaygroundInputSchema,
  playgroundResponse: aiPlaygroundResultSchema,
  killSwitchBody: aiKillSwitchSchema,
  killSwitchResponse: z.object({ killSwitch: aiKillSwitchSchema }),
  reindexAllBody: z.object({ reason: z.string().trim().max(500).optional() }),
  reindexAllResponse: z.object({ queuedWorkspaces: z.number().int().nonnegative() }),
  workspacesQuery: z.object({
    search: z.string().optional(),
    planTier: z.string().optional(),
    status: z.enum(['all', 'active', 'suspended']).optional(),
    limit: z.coerce.number().int().min(1).max(200).default(100)
  }),
  workspacesResponse: z.object({ workspaces: z.array(adminWorkspaceSummarySchema) }),
  workspaceDetailResponse: z.object({ workspace: adminWorkspaceDetailSchema }),
  updateWorkspaceBody: adminUpdateWorkspaceInputSchema,
  impersonateBody: z.object({
    reason: z.string().trim().min(4).max(500),
    readOnly: z.boolean().default(true)
  }),
  impersonateResponse: z.object({ session: impersonationSessionDtoSchema }),
  usersQuery: z.object({
    search: z.string().optional(),
    platformRole: z.string().optional(),
    limit: z.coerce.number().int().min(1).max(200).default(100)
  }),
  usersResponse: z.object({ users: z.array(adminUserSummarySchema) }),
  userResponse: z.object({ user: adminUserSummarySchema }),
  updateUserBody: adminUpdateUserInputSchema,
  analyticsQuery: z.object({
    granularity: z.enum(['hour', 'day']).default('day'),
    days: z.coerce.number().int().min(1).max(365).default(30),
    planTier: z.string().optional()
  }),
  analyticsResponse: adminAnalyticsOverviewSchema,
  aiEconomicsQuery: z.object({
    days: z.coerce.number().int().min(1).max(365).default(30)
  }),
  aiEconomicsResponse: adminAiEconomicsSchema,
  systemHealthResponse: adminSystemHealthSchema,
  settingsResponse: z.object({ flags: platformFlagsSchema, killSwitch: aiKillSwitchSchema }),
  updateSettingsBody: platformFlagsSchema.extend({ reason: z.string().trim().max(500).optional() }),
  auditLogsQuery: z.object({
    action: z.string().optional(),
    targetType: z.string().optional(),
    search: z.string().optional(),
    limit: z.coerce.number().int().min(1).max(250).default(100)
  }),
  auditLogsResponse: z.object({ logs: z.array(platformAuditLogDtoSchema) })
}

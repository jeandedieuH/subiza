import { z } from 'zod'

export const CONVERSATION_SCOPE_VALUES = [
  'all',
  'team',
  'assigned_or_unassigned',
  'assigned_only'
] as const
export type ConversationScope = (typeof CONVERSATION_SCOPE_VALUES)[number]

export const customRolePermissionsSchema = z.object({
  conversationScope: z.enum(CONVERSATION_SCOPE_VALUES).default('all'),
  allowedChannelIds: z.array(z.string().trim().min(1)).max(50).default([]),
  contactsAccess: z.enum(['none', 'read', 'write']).default('write'),
  reportsAccess: z.boolean().default(true),
  kbAccess: z.enum(['none', 'read', 'write']).default('write'),
  workflowsAccess: z.boolean().default(false),
  channelsAccess: z.boolean().default(false),
  settingsAccess: z.boolean().default(false)
})
export type CustomRolePermissionsInput = z.infer<typeof customRolePermissionsSchema>

export const createCustomRoleInputSchema = z.object({
  name: z.string().trim().min(2).max(60),
  description: z.string().trim().max(300).optional(),
  permissions: customRolePermissionsSchema
})
export type CreateCustomRoleInput = z.infer<typeof createCustomRoleInputSchema>

export const updateCustomRoleInputSchema = z.object({
  name: z.string().trim().min(2).max(60).optional(),
  description: z.string().trim().max(300).nullable().optional(),
  permissions: customRolePermissionsSchema.optional()
})
export type UpdateCustomRoleInput = z.infer<typeof updateCustomRoleInputSchema>

export const customRoleDtoSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  permissions: customRolePermissionsSchema,
  assignedMemberCount: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string()
})
export type CustomRoleDto = z.infer<typeof customRoleDtoSchema>

export const assignCustomRoleInputSchema = z.object({
  userId: z.string().min(1),
  customRoleId: z.string().min(1).nullable()
})
export type AssignCustomRoleInput = z.infer<typeof assignCustomRoleInputSchema>

export const ssoProviderTypeSchema = z.enum(['saml', 'oidc'])
export type SsoProviderType = z.infer<typeof ssoProviderTypeSchema>

export const upsertSsoProviderInputSchema = z.object({
  providerType: ssoProviderTypeSchema,
  domain: z
    .string()
    .trim()
    .toLowerCase()
    .min(3)
    .max(253)
    .regex(/^[a-z0-9.-]+\.[a-z]{2,}$/i, 'Enter a valid domain (e.g. acme.com)'),
  issuer: z.string().trim().url('Issuer must be a valid URL'),
  metadataXmlOrUrl: z.string().trim().max(50_000).nullable().optional(),
  clientId: z.string().trim().max(512).nullable().optional(),
  clientSecret: z.string().trim().max(2048).nullable().optional(),
  defaultRole: z.enum(['admin', 'agent', 'viewer']).default('agent'),
  enabled: z.boolean().default(true)
})
export type UpsertSsoProviderInput = z.infer<typeof upsertSsoProviderInputSchema>

export const ssoProviderDtoSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  providerType: ssoProviderTypeSchema,
  domain: z.string(),
  issuer: z.string(),
  metadataXmlOrUrl: z.string().nullable(),
  clientId: z.string().nullable(),
  hasClientSecret: z.boolean(),
  defaultRole: z.enum(['admin', 'agent', 'viewer']),
  enabled: z.boolean(),
  callbackUrl: z.string(),
  createdAt: z.string(),
  updatedAt: z.string()
})
export type SsoProviderDto = z.infer<typeof ssoProviderDtoSchema>

export const ssoDiscoverInputSchema = z.object({
  email: z.string().trim().email()
})
export type SsoDiscoverInput = z.infer<typeof ssoDiscoverInputSchema>

export const ssoDiscoverResponseSchema = z.object({
  ssoEnabled: z.boolean(),
  providerId: z.string().nullable(),
  providerType: ssoProviderTypeSchema.nullable(),
  workspaceSlug: z.string().nullable(),
  authorizeUrl: z.string().nullable()
})
export type SsoDiscoverResponseDto = z.infer<typeof ssoDiscoverResponseSchema>

export const BILLING_PLAN_TIERS = ['free', 'starter', 'pro', 'enterprise'] as const
export type BillingPlanTier = (typeof BILLING_PLAN_TIERS)[number]

export const workspaceSubscriptionDtoSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  planTier: z.enum(['oss', 'free', 'starter', 'pro', 'enterprise']),
  seatLimit: z.number().int(),
  seatsUsed: z.number().int(),
  aiCreditBalance: z.number().int(),
  status: z.string(),
  stripeCustomerId: z.string().nullable(),
  stripeSubscriptionId: z.string().nullable(),
  currentPeriodEnd: z.string().nullable(),
  updatedAt: z.string()
})
export type WorkspaceSubscriptionDto = z.infer<typeof workspaceSubscriptionDtoSchema>

export const aiCreditLedgerEntrySchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  delta: z.number().int(),
  reason: z.enum(['monthly_grant', 'topup', 'usage']),
  stripeInvoiceId: z.string().nullable(),
  metadata: z.record(z.string(), z.unknown()),
  createdAt: z.string()
})
export type AiCreditLedgerEntryDto = z.infer<typeof aiCreditLedgerEntrySchema>

export const billingCheckoutInputSchema = z.object({
  planTier: z.enum(BILLING_PLAN_TIERS),
  seatCount: z.number().int().min(1).max(1000).optional()
})
export type BillingCheckoutInput = z.infer<typeof billingCheckoutInputSchema>

export const billingTopupInputSchema = z.object({
  packs: z.number().int().min(1).max(100).default(1)
})
export type BillingTopupInput = z.infer<typeof billingTopupInputSchema>

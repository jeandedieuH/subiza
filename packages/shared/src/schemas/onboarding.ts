import { z } from 'zod'
import type { WORKSPACE_ROLE_VALUES } from '../constants'
import {
  emailAddressSchema,
  ownerNameSchema,
  passwordSchema,
  workspaceNameSchema,
  workspaceSlugSchema
} from './setup'

export const DEPLOYMENT_MODE_VALUES = ['self-hosted', 'cloud'] as const
export type DeploymentMode = (typeof DEPLOYMENT_MODE_VALUES)[number]

export const SOCIAL_PROVIDER_VALUES = ['google', 'github'] as const
export type SocialProvider = (typeof SOCIAL_PROVIDER_VALUES)[number]

export const platformAnnouncementSchema = z.object({
  id: z.string(),
  message: z.string(),
  tone: z.enum(['info', 'warning', 'destructive'])
})

export type PlatformAnnouncement = z.infer<typeof platformAnnouncementSchema>

/** Public bootstrap info the platform needs before anyone signs in. */
export const instanceInfoSchema = z.object({
  mode: z.enum(DEPLOYMENT_MODE_VALUES),
  /** True only for a self-hosted instance that has not run the first-run wizard yet. */
  setupRequired: z.boolean(),
  signupEnabled: z.boolean(),
  emailVerificationRequired: z.boolean(),
  socialProviders: z.array(z.enum(SOCIAL_PROVIDER_VALUES)),
  aiManaged: z.boolean().optional(),
  ssoEnabled: z.boolean().optional(),
  maintenanceMode: z.boolean().optional(),
  announcement: platformAnnouncementSchema.nullable().optional()
})

export type InstanceInfo = z.infer<typeof instanceInfoSchema>

/** Client-side form schema for cloud self-serve sign-up (fed to Better Auth signUp.email). */
export const signupSchema = z.object({
  name: ownerNameSchema,
  email: emailAddressSchema,
  password: passwordSchema
})

export type SignupInput = z.infer<typeof signupSchema>

export const createWorkspaceSchema = z.object({
  name: workspaceNameSchema,
  slug: workspaceSlugSchema
})

export type CreateWorkspaceInput = z.infer<typeof createWorkspaceSchema>

export const slugAvailabilitySchema = z.object({
  slug: z.string().trim().toLowerCase().min(1).max(64)
})

export const slugAvailabilityResponseSchema = z.object({
  slug: z.string(),
  available: z.boolean(),
  reason: z.string().nullable()
})

export type SlugAvailabilityResponse = z.infer<typeof slugAvailabilityResponseSchema>

/** Owners are created only through workspace provisioning, never via invitation. */
export const INVITABLE_ROLE_VALUES = ['admin', 'agent', 'viewer'] as const satisfies ReadonlyArray<
  (typeof WORKSPACE_ROLE_VALUES)[number]
>
export type InvitableRole = (typeof INVITABLE_ROLE_VALUES)[number]

export const invitationFormSchema = z.object({
  email: emailAddressSchema,
  role: z.enum(INVITABLE_ROLE_VALUES)
})

export const createInvitationSchema = z.object({
  email: emailAddressSchema,
  role: z.enum(INVITABLE_ROLE_VALUES).default('agent')
})

export type CreateInvitationInput = z.infer<typeof createInvitationSchema>

export const INVITATION_STATUS_VALUES = ['pending', 'accepted', 'revoked', 'expired'] as const
export type InvitationStatus = (typeof INVITATION_STATUS_VALUES)[number]

export const invitationSummarySchema = z.object({
  id: z.string(),
  email: z.string(),
  role: z.enum(INVITABLE_ROLE_VALUES),
  status: z.enum(INVITATION_STATUS_VALUES),
  expiresAt: z.string(),
  createdAt: z.string()
})

export type InvitationSummary = z.infer<typeof invitationSummarySchema>

/** What an invitee sees on the accept page — no tenant data beyond name/slug. */
export const invitationPreviewSchema = z.object({
  workspaceName: z.string(),
  workspaceSlug: z.string(),
  email: z.string(),
  role: z.enum(INVITABLE_ROLE_VALUES),
  status: z.enum(INVITATION_STATUS_VALUES),
  /** True when an account with the invited email already exists (sign in instead of sign up). */
  accountExists: z.boolean()
})

export type InvitationPreview = z.infer<typeof invitationPreviewSchema>

/** Lets a brand-new invitee create an account and join in one step. */
export const invitationSignupSchema = z.object({
  name: ownerNameSchema,
  password: passwordSchema
})

export type InvitationSignupInput = z.infer<typeof invitationSignupSchema>

/** Shared rules for whether the signed-in user may create another workspace. */
export const workspaceCreationEligibilitySchema = z.object({
  canCreate: z.boolean(),
  reason: z.string().nullable(),
  ownedCount: z.number().int(),
  limit: z.number().int().nullable()
})

export type WorkspaceCreationEligibility = z.infer<typeof workspaceCreationEligibilitySchema>

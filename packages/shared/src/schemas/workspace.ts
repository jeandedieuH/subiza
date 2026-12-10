import { z } from 'zod'
import { normalizeHexColor } from '../brand-contrast'
import { TEAM_ROUTING_MODE_VALUES, WORKSPACE_ROLE_VALUES } from '../constants'
import { slugSchema, workspaceNameSchema, workspaceSlugSchema } from './setup'
import { businessHoursSchema } from './workflow'

const hostnamePattern =
  /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/

const localePattern = /^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/

export const prechatWorkspaceConfigSchema = z.object({
  enabled: z.boolean().optional(),
  collectEmail: z.boolean().optional(),
  title: z.string().trim().max(120).optional(),
  introMarkdown: z.string().trim().max(1000).optional(),
  fields: z
    .array(
      z.object({
        key: z.string().trim().min(1).max(60),
        label: z.string().trim().min(1).max(120),
        type: z.enum(['text', 'email', 'phone', 'textarea', 'select']),
        required: z.boolean().optional(),
        options: z.array(z.string().trim().max(120)).max(30).optional(),
        attributeKey: z.string().trim().max(80).optional()
      })
    )
    .max(20)
    .optional()
})

export const workspaceSettingsSchema = z.object({
  brandColor: z
    .string()
    .trim()
    .refine((value) => normalizeHexColor(value) !== null, {
      message: 'Brand color must be a valid 3- or 6-digit hex color'
    })
    .transform((value) => normalizeHexColor(value) ?? value)
    .optional(),
  defaultLocale: z
    .string()
    .trim()
    .min(2)
    .max(16)
    .regex(localePattern, 'Enter a valid BCP-47 locale tag (e.g. en, en-US, fr)')
    .optional(),
  timezone: z.string().trim().min(2).max(64).optional(),
  launcherText: z.string().trim().max(48, 'Launcher text must be at most 48 characters').optional()
})

export type WorkspaceSettingsInput = z.infer<typeof workspaceSettingsSchema>

export const updateWorkspaceSchema = z.object({
  name: workspaceNameSchema.optional(),
  slug: workspaceSlugSchema.optional(),
  retentionDays: z.number().int().min(30).max(3650).optional(),
  customDomain: z
    .union([z.string().trim().toLowerCase().regex(hostnamePattern), z.null()])
    .optional(),
  settings: workspaceSettingsSchema.optional(),
  businessHours: businessHoursSchema.nullable().optional(),
  oooEnabled: z.boolean().optional(),
  oooMessageMarkdown: z.string().trim().max(4000).nullable().optional(),
  autoResolveMinutes: z.number().int().min(5).max(43_200).nullable().optional(),
  whiteLabelHidePoweredBy: z.boolean().optional(),
  logoUrl: z.string().url().nullable().optional(),
  prechatConfig: prechatWorkspaceConfigSchema.optional()
})

export type UpdateWorkspaceInput = z.infer<typeof updateWorkspaceSchema>

export const workspaceDetailSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  role: z.enum(WORKSPACE_ROLE_VALUES),
  planTier: z.string(),
  retentionDays: z.number().int(),
  customDomain: z.string().nullable(),
  settings: z.object({
    brandColor: z.string(),
    defaultLocale: z.string(),
    timezone: z.string(),
    launcherText: z.string().nullable()
  }),
  businessHours: businessHoursSchema.nullable().optional(),
  oooEnabled: z.boolean().optional(),
  oooMessageMarkdown: z.string().nullable().optional(),
  autoResolveMinutes: z.number().int().nullable().optional(),
  whiteLabelHidePoweredBy: z.boolean().optional(),
  logoUrl: z.string().nullable().optional(),
  prechatConfig: prechatWorkspaceConfigSchema.optional(),
  memberCount: z.number().int().nonnegative(),
  teamCount: z.number().int().nonnegative(),
  createdAt: z.string(),
  updatedAt: z.string()
})

export type WorkspaceDetail = z.infer<typeof workspaceDetailSchema>

export const createTeamSchema = z.object({
  name: z.string().trim().min(2, 'Team name must be at least 2 characters').max(64),
  slug: slugSchema.optional(),
  routingMode: z.enum(TEAM_ROUTING_MODE_VALUES).default('manual')
})

export type CreateTeamInput = z.infer<typeof createTeamSchema>

export const updateTeamSchema = z.object({
  name: z.string().trim().min(2, 'Team name must be at least 2 characters').max(64).optional(),
  routingMode: z.enum(TEAM_ROUTING_MODE_VALUES).optional()
})

export type UpdateTeamInput = z.infer<typeof updateTeamSchema>

export const addTeamMemberSchema = z.object({
  userId: z.string().trim().min(1)
})

export type AddTeamMemberInput = z.infer<typeof addTeamMemberSchema>

export const updateWorkspaceMemberSchema = z.object({
  role: z.enum(WORKSPACE_ROLE_VALUES).optional(),
  maxConcurrentChats: z.number().int().min(1).max(100).optional()
})

export type UpdateWorkspaceMemberInput = z.infer<typeof updateWorkspaceMemberSchema>

export const auditLogEntrySchema = z.object({
  id: z.string(),
  action: z.string(),
  targetType: z.string(),
  targetId: z.string(),
  actorUserId: z.string().nullable(),
  actorName: z.string().nullable(),
  actorEmail: z.string().nullable(),
  metadata: z.record(z.string(), z.unknown()),
  createdAt: z.string()
})

export type AuditLogEntryDto = z.infer<typeof auditLogEntrySchema>

export const workspaceSummarySchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  role: z.enum(WORKSPACE_ROLE_VALUES),
  planTier: z.string(),
  createdAt: z.string()
})

export type WorkspaceSummary = z.infer<typeof workspaceSummarySchema>

export const teamSummarySchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  slug: z.string(),
  name: z.string(),
  routingMode: z.enum(TEAM_ROUTING_MODE_VALUES),
  memberIds: z.array(z.string()),
  createdAt: z.string()
})

export type TeamSummary = z.infer<typeof teamSummarySchema>

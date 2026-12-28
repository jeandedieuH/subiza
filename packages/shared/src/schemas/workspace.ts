import { z } from 'zod'
import { normalizeHexColor } from '../brand-contrast'
import { TEAM_ROUTING_MODE_VALUES, WORKSPACE_ROLE_VALUES } from '../constants'
import { slugSchema, workspaceNameSchema, workspaceSlugSchema } from './setup'
import { prechatConfigSchema, widgetPositionSchema, widgetVisibilitySchema } from './widget'
import { businessHoursSchema } from './workflow'

const hostnamePattern =
  /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/

const localePattern = /^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/

export const PRECHAT_FIELD_TYPES = ['text', 'email', 'phone', 'textarea', 'select'] as const
export const PRECHAT_DISPLAY_MODES = ['always', 'offline'] as const

export const prechatWorkspaceFieldSchema = z
  .object({
    // Field keys become CRM attribute keys by default, so keep them identifier-safe.
    key: z
      .string()
      .trim()
      .min(1)
      .max(60)
      .regex(
        /^[a-zA-Z][a-zA-Z0-9_]*$/,
        'Use letters, numbers and underscores (start with a letter)'
      ),
    label: z.string().trim().min(1).max(120),
    type: z.enum(PRECHAT_FIELD_TYPES),
    required: z.boolean().optional(),
    placeholder: z.string().trim().max(120).optional(),
    helpText: z.string().trim().max(160).optional(),
    options: z.array(z.string().trim().min(1).max(120)).max(30).optional(),
    attributeKey: z.string().trim().max(80).optional()
  })
  .refine((field) => field.type !== 'select' || (field.options?.length ?? 0) > 0, {
    message: 'Dropdown fields need at least one option',
    path: ['options']
  })

/**
 * Pre-chat form configuration. The form is always skippable in the widget
 * (anonymous conversations are supported), so `required` flags only apply
 * when a visitor chooses to submit the form.
 */
export const prechatWorkspaceConfigSchema = z.object({
  enabled: z.boolean().optional(),
  /** Show the form on every new conversation, or only while no agent is online. */
  displayMode: z.enum(PRECHAT_DISPLAY_MODES).optional(),
  /** Ask for the visitor's name (defaults to true). */
  collectName: z.boolean().optional(),
  /** Require a name when the visitor submits the form. */
  requireName: z.boolean().optional(),
  /** Require an email address when the visitor submits the form. */
  collectEmail: z.boolean().optional(),
  title: z.string().trim().max(120).optional(),
  introMarkdown: z.string().trim().max(1000).optional(),
  /** Copy used instead of title/intro while the team is offline. */
  offlineTitle: z.string().trim().max(120).optional(),
  offlineIntro: z.string().trim().max(1000).optional(),
  submitLabel: z.string().trim().max(40).optional(),
  privacyNotice: z.string().trim().max(300).optional(),
  privacyUrl: z.union([z.string().trim().url().max(500), z.literal('')]).optional(),
  /** After a skipped form, ask for an email inside the conversation while offline (defaults to true). */
  followUpEmail: z.boolean().optional(),
  fields: z
    .array(prechatWorkspaceFieldSchema)
    .max(20)
    .refine(
      (fields) => new Set(fields.map((field) => field.key.toLowerCase())).size === fields.length,
      {
        message: 'Field keys must be unique'
      }
    )
    .optional()
})

export type PrechatWorkspaceConfig = z.infer<typeof prechatWorkspaceConfigSchema>
export type PrechatWorkspaceField = z.infer<typeof prechatWorkspaceFieldSchema>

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
  launcherText: z.string().trim().max(48, 'Launcher text must be at most 48 characters').optional(),
  widgetPosition: widgetPositionSchema.optional(),
  widgetVisibility: widgetVisibilitySchema.optional()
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
    launcherText: z.string().nullable(),
    widgetPosition: widgetPositionSchema,
    widgetVisibility: widgetVisibilitySchema
  }),
  businessHours: businessHoursSchema.nullable().optional(),
  oooEnabled: z.boolean().optional(),
  oooMessageMarkdown: z.string().nullable().optional(),
  autoResolveMinutes: z.number().int().nullable().optional(),
  whiteLabelHidePoweredBy: z.boolean().optional(),
  logoUrl: z.string().nullable().optional(),
  // Lenient read schema: rows saved before stricter input validation must still load.
  prechatConfig: prechatConfigSchema.optional(),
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

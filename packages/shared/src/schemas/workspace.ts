import { z } from 'zod'
import { TEAM_ROUTING_MODE_VALUES, WORKSPACE_ROLE_VALUES } from '../constants'
import { workspaceSlugSchema } from './setup'

const hostnamePattern =
  /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/

export const updateWorkspaceSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  retentionDays: z.number().int().min(30).max(3650).optional(),
  customDomain: z
    .union([z.string().trim().toLowerCase().regex(hostnamePattern), z.null()])
    .optional()
})

export type UpdateWorkspaceInput = z.infer<typeof updateWorkspaceSchema>

export const createTeamSchema = z.object({
  name: z.string().trim().min(2, 'Team name must be at least 2 characters').max(64),
  slug: workspaceSlugSchema.optional(),
  routingMode: z.enum(TEAM_ROUTING_MODE_VALUES).default('manual')
})

export type CreateTeamInput = z.infer<typeof createTeamSchema>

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
  createdAt: z.string()
})

export type TeamSummary = z.infer<typeof teamSummarySchema>

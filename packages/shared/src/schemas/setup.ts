import { z } from 'zod'

export const workspaceSlugSchema = z
  .string()
  .trim()
  .min(2, 'Slug must be at least 2 characters')
  .max(48, 'Slug must be 48 characters or fewer')
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    'Slug may only contain lowercase letters, numbers, and hyphens'
  )

export const initializeSetupSchema = z.object({
  ownerName: z.string().trim().min(2, 'Name must be at least 2 characters').max(80),
  ownerEmail: z.string().trim().email('Enter a valid email address').toLowerCase(),
  ownerPassword: z
    .string()
    .min(10, 'Password must be at least 10 characters')
    .max(128, 'Password must be 128 characters or fewer'),
  workspaceName: z.string().trim().min(2, 'Workspace name must be at least 2 characters').max(80),
  workspaceSlug: workspaceSlugSchema
})

export type InitializeSetupInput = z.infer<typeof initializeSetupSchema>

export interface SetupStatusResponse {
  initialized: boolean
}

import { z } from 'zod'

/**
 * Slugs that would collide with platform routes, subdomains, or look like
 * official Subiza surfaces. Checked on every workspace creation path.
 */
export const RESERVED_WORKSPACE_SLUGS = [
  'admin',
  'api',
  'app',
  'auth',
  'billing',
  'dashboard',
  'docs',
  'help',
  'invite',
  'login',
  'logout',
  'mail',
  'onboarding',
  'settings',
  'setup',
  'signin',
  'signup',
  'static',
  'status',
  'subiza',
  'support',
  'www'
] as const

const reservedSlugSet = new Set<string>(RESERVED_WORKSPACE_SLUGS)

export function isReservedWorkspaceSlug(slug: string): boolean {
  return reservedSlugSet.has(slug.trim().toLowerCase())
}

/** Browser-safe slug derivation shared by the setup wizard and onboarding form. */
export function slugifyWorkspaceName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
}

/** Generic URL-safe slug (also used for team slugs, which have no reserved words). */
export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2, 'Slug must be at least 2 characters')
  .max(48, 'Slug must be 48 characters or fewer')
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    'Slug may only contain lowercase letters, numbers, and hyphens'
  )

export const workspaceSlugSchema = slugSchema.refine(
  (slug) => !isReservedWorkspaceSlug(slug),
  'This slug is reserved'
)

export const ownerNameSchema = z
  .string()
  .trim()
  .min(2, 'Name must be at least 2 characters')
  .max(80)
export const emailAddressSchema = z
  .string()
  .trim()
  .email('Enter a valid email address')
  .toLowerCase()
export const passwordSchema = z
  .string()
  .min(10, 'Password must be at least 10 characters')
  .max(128, 'Password must be 128 characters or fewer')
export const workspaceNameSchema = z
  .string()
  .trim()
  .min(2, 'Workspace name must be at least 2 characters')
  .max(80)

export const initializeSetupSchema = z.object({
  ownerName: ownerNameSchema,
  ownerEmail: emailAddressSchema,
  ownerPassword: passwordSchema,
  workspaceName: workspaceNameSchema,
  workspaceSlug: workspaceSlugSchema
})

export type InitializeSetupInput = z.infer<typeof initializeSetupSchema>

export interface SetupStatusResponse {
  initialized: boolean
}

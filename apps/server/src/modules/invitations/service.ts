import { createHash, randomBytes } from 'node:crypto'
import type { SubizaAuth } from '@subiza/auth'
import {
  and,
  auditLogs,
  type DbClients,
  desc,
  eq,
  gt,
  isNull,
  lte,
  sql,
  users,
  withWorkspace,
  workspaceInvitations,
  workspaceMembers,
  workspaces
} from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import {
  generateUuidV7,
  type InvitableRole,
  type InvitationStatus,
  type InvitationSummary,
  toPublicId
} from '@subiza/shared'
import { renderWorkspaceInvitationEmail } from '../../emails/render'
import { canAddWorkspaceMember, workspaceHasFeature } from '../../libs/entitlements'
import type { AppLogger } from '../../libs/logger'
import { runWithTrustedSignup } from '../../libs/signup-context'
import { sendSystemEmail } from '../../libs/system-email'
import { requireWorkspaceAccess } from '../workspaces/service'
import type {
  AcceptInvitationDto,
  CreateInvitationBody,
  CreateInvitationDto,
  InvitationListDto,
  InvitationPreviewDto,
  InvitationSignupBody,
  InvitationSignupDto
} from './model'

const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000

interface FoundInvitationRow extends Record<string, unknown> {
  id: string
  workspace_id: string
  workspace_name: string
  workspace_slug: string
  email: string
  role: string
  expires_at: Date | string
  accepted_at: Date | string | null
  revoked_at: Date | string | null
}

function hashInvitationToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

function deriveInvitationStatus(row: {
  acceptedAt: Date | string | null
  revokedAt: Date | string | null
  expiresAt: Date | string
}): InvitationStatus {
  if (row.acceptedAt) return 'accepted'
  if (row.revokedAt) return 'revoked'
  const expiresMs =
    row.expiresAt instanceof Date ? row.expiresAt.getTime() : Date.parse(row.expiresAt)
  if (expiresMs <= Date.now()) return 'expired'
  return 'pending'
}

function toInvitationSummary(row: typeof workspaceInvitations.$inferSelect): InvitationSummary {
  return {
    id: toPublicId('invitation', row.id),
    email: row.email,
    role: row.role as InvitableRole,
    status: deriveInvitationStatus(row),
    expiresAt: row.expiresAt.toISOString(),
    createdAt: row.createdAt.toISOString()
  }
}

async function findInvitationByToken({
  dbClients,
  token
}: {
  dbClients: DbClients
  token: string
}): Promise<FoundInvitationRow | null> {
  const tokenHash = hashInvitationToken(token)
  const result = await dbClients.appDb.execute<FoundInvitationRow>(
    sql`SELECT * FROM subiza_find_invitation(${tokenHash})`
  )
  return result.rows[0] ?? null
}

export type ListInvitationsResult =
  { ok: true; data: InvitationListDto } | { ok: false; statusCode: 403; error: string }

export async function listWorkspaceInvitations({
  dbClients,
  workspaceId,
  userId
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
}): Promise<ListInvitationsResult> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'admin'
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Admin role required' }

  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    return tx
      .select()
      .from(workspaceInvitations)
      .where(eq(workspaceInvitations.workspaceId, workspaceId))
      .orderBy(desc(workspaceInvitations.createdAt))
  })

  return {
    ok: true,
    data: {
      invitations: rows.map(toInvitationSummary)
    }
  }
}

async function dispatchInvitationEmail({
  dbClients,
  env,
  logger,
  workspaceId,
  workspaceName,
  actorName,
  role,
  email,
  rawToken
}: {
  dbClients: DbClients
  env: AppEnv
  logger: AppLogger
  workspaceId: string
  workspaceName: string
  actorName: string
  role: string
  email: string
  rawToken: string
}) {
  const [ws] = await dbClients.adminDb
    .select({ whiteLabelHidePoweredBy: workspaces.whiteLabelHidePoweredBy })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .limit(1)
  const isWhiteLabeled = Boolean(
    ws?.whiteLabelHidePoweredBy &&
      (await workspaceHasFeature({ dbClients, workspaceId, env, feature: 'whiteLabel' }))
  )
  const inviteUrl = `${env.PLATFORM_URL.replace(/\/$/, '')}/invite/${rawToken}`
  const { html, text } = await renderWorkspaceInvitationEmail({
    url: inviteUrl,
    workspaceName,
    inviterName: actorName,
    role,
    recipientEmail: email,
    appName: isWhiteLabeled ? workspaceName : 'Subiza'
  })

  await sendSystemEmail({
    env,
    logger,
    to: email,
    subject: isWhiteLabeled
      ? `You're invited to ${workspaceName}`
      : `You're invited to ${workspaceName} on Subiza`,
    html,
    text,
    devLogContext: {
      workspaceId,
      email,
      role,
      inviteUrl
    }
  })
}

export type CreateInvitationResult =
  | { ok: true; data: CreateInvitationDto }
  | { ok: false; statusCode: 403 | 404 | 409; error: string }

export async function createWorkspaceInvitation({
  dbClients,
  env,
  logger,
  workspaceId,
  actorUserId,
  actorName,
  input
}: {
  dbClients: DbClients
  env: AppEnv
  logger: AppLogger
  workspaceId: string
  actorUserId: string
  actorName: string
  input: CreateInvitationBody
}): Promise<CreateInvitationResult> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId: actorUserId,
    requiredRole: 'admin'
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Admin role required' }

  const seatCheck = await canAddWorkspaceMember({
    dbClients,
    workspaceId,
    env,
    includePendingInvitations: true
  })
  if (!seatCheck.allowed) {
    return {
      ok: false,
      statusCode: 403,
      error: seatCheck.error ?? 'Workspace member limit reached'
    }
  }

  const normalizedEmail = input.email.trim().toLowerCase()
  const rawToken = randomBytes(32).toString('base64url')
  const tokenHash = hashInvitationToken(rawToken)
  const now = new Date()
  const expiresAt = new Date(now.getTime() + INVITATION_TTL_MS)

  const txResult = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [workspace] = await tx
      .select({ id: workspaces.id, name: workspaces.name })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .limit(1)
    if (!workspace) {
      return { kind: 'not_found' as const }
    }

    const [existingMember] = await tx
      .select({ id: workspaceMembers.id })
      .from(workspaceMembers)
      .innerJoin(users, eq(workspaceMembers.userId, users.id))
      .where(
        and(
          eq(workspaceMembers.workspaceId, workspaceId),
          sql`lower(${users.email}) = ${normalizedEmail}`
        )
      )
      .limit(1)
    if (existingMember) {
      return { kind: 'already_member' as const }
    }

    // Expire any stale unaccepted invite for the same email so the partial unique index stays clean.
    await tx
      .update(workspaceInvitations)
      .set({ revokedAt: now })
      .where(
        and(
          eq(workspaceInvitations.workspaceId, workspaceId),
          eq(workspaceInvitations.email, normalizedEmail),
          isNull(workspaceInvitations.acceptedAt),
          isNull(workspaceInvitations.revokedAt),
          lte(workspaceInvitations.expiresAt, now)
        )
      )

    const [existingPending] = await tx
      .select({ id: workspaceInvitations.id })
      .from(workspaceInvitations)
      .where(
        and(
          eq(workspaceInvitations.workspaceId, workspaceId),
          eq(workspaceInvitations.email, normalizedEmail),
          isNull(workspaceInvitations.acceptedAt),
          isNull(workspaceInvitations.revokedAt)
        )
      )
      .limit(1)
    if (existingPending) {
      return { kind: 'already_invited' as const }
    }

    const invitationId = generateUuidV7()
    const [created] = await tx
      .insert(workspaceInvitations)
      .values({
        id: invitationId,
        workspaceId,
        email: normalizedEmail,
        role: input.role,
        tokenHash,
        invitedByUserId: actorUserId,
        expiresAt
      })
      .returning()

    await tx.insert(auditLogs).values({
      id: generateUuidV7(),
      workspaceId,
      actorUserId,
      action: 'workspace.invitation_created',
      targetType: 'workspace_invitation',
      targetId: invitationId,
      metadataJson: { email: normalizedEmail, role: input.role }
    })

    return { kind: 'created' as const, workspaceName: workspace.name, created }
  })

  if (txResult.kind === 'not_found') {
    return { ok: false, statusCode: 404, error: 'Workspace not found' }
  }
  if (txResult.kind === 'already_member') {
    return { ok: false, statusCode: 409, error: 'This user is already a member of the workspace' }
  }
  if (txResult.kind === 'already_invited') {
    return {
      ok: false,
      statusCode: 409,
      error: 'A pending invitation already exists for this email'
    }
  }
  if (!txResult.created) {
    return { ok: false, statusCode: 404, error: 'Failed to create invitation' }
  }

  await dispatchInvitationEmail({
    dbClients,
    env,
    logger,
    workspaceId,
    workspaceName: txResult.workspaceName,
    actorName,
    role: input.role,
    email: normalizedEmail,
    rawToken
  })

  return {
    ok: true,
    data: {
      invitation: toInvitationSummary(txResult.created)
    }
  }
}

export type ResendInvitationResult =
  { ok: true; data: CreateInvitationDto } | { ok: false; statusCode: 403 | 404; error: string }

export async function resendWorkspaceInvitation({
  dbClients,
  env,
  logger,
  workspaceId,
  invitationId,
  actorUserId,
  actorName
}: {
  dbClients: DbClients
  env: AppEnv
  logger: AppLogger
  workspaceId: string
  invitationId: string
  actorUserId: string
  actorName: string
}): Promise<ResendInvitationResult> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId: actorUserId,
    requiredRole: 'admin'
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Admin role required' }

  const rawToken = randomBytes(32).toString('base64url')
  const tokenHash = hashInvitationToken(rawToken)
  const expiresAt = new Date(Date.now() + INVITATION_TTL_MS)

  const txResult = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [workspace] = await tx
      .select({ name: workspaces.name })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .limit(1)
    if (!workspace) return null

    const [updated] = await tx
      .update(workspaceInvitations)
      .set({ tokenHash, expiresAt })
      .where(
        and(
          eq(workspaceInvitations.id, invitationId),
          eq(workspaceInvitations.workspaceId, workspaceId),
          isNull(workspaceInvitations.acceptedAt),
          isNull(workspaceInvitations.revokedAt)
        )
      )
      .returning()

    if (!updated) return null

    await tx.insert(auditLogs).values({
      id: generateUuidV7(),
      workspaceId,
      actorUserId,
      action: 'workspace.invitation_resent',
      targetType: 'workspace_invitation',
      targetId: invitationId,
      metadataJson: { email: updated.email, role: updated.role }
    })

    return { workspaceName: workspace.name, updated }
  })

  if (!txResult) {
    return { ok: false, statusCode: 404, error: 'Pending invitation not found' }
  }

  await dispatchInvitationEmail({
    dbClients,
    env,
    logger,
    workspaceId,
    workspaceName: txResult.workspaceName,
    actorName,
    role: txResult.updated.role,
    email: txResult.updated.email,
    rawToken
  })

  return {
    ok: true,
    data: {
      invitation: toInvitationSummary(txResult.updated)
    }
  }
}

export type RevokeInvitationResult =
  { ok: true } | { ok: false; statusCode: 403 | 404; error: string }

export async function revokeWorkspaceInvitation({
  dbClients,
  workspaceId,
  invitationId,
  actorUserId
}: {
  dbClients: DbClients
  workspaceId: string
  invitationId: string
  actorUserId: string
}): Promise<RevokeInvitationResult> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId: actorUserId,
    requiredRole: 'admin'
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Admin role required' }

  const revoked = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [row] = await tx
      .update(workspaceInvitations)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(workspaceInvitations.id, invitationId),
          eq(workspaceInvitations.workspaceId, workspaceId),
          isNull(workspaceInvitations.acceptedAt),
          isNull(workspaceInvitations.revokedAt)
        )
      )
      .returning({ id: workspaceInvitations.id, email: workspaceInvitations.email })

    if (!row) return null

    await tx.insert(auditLogs).values({
      id: generateUuidV7(),
      workspaceId,
      actorUserId,
      action: 'workspace.invitation_revoked',
      targetType: 'workspace_invitation',
      targetId: invitationId,
      metadataJson: { email: row.email }
    })

    return row
  })

  if (!revoked) {
    return { ok: false, statusCode: 404, error: 'Pending invitation not found' }
  }

  return { ok: true }
}

export type GetInvitationPreviewResult =
  { ok: true; data: InvitationPreviewDto } | { ok: false; statusCode: 404; error: string }

export async function getInvitationPreview({
  dbClients,
  token
}: {
  dbClients: DbClients
  token: string
}): Promise<GetInvitationPreviewResult> {
  const invite = await findInvitationByToken({ dbClients, token })
  if (!invite) {
    return { ok: false, statusCode: 404, error: 'Invitation not found' }
  }

  const normalizedEmail = invite.email.toLowerCase()
  const [existingUser] = await dbClients.appDb
    .select({ id: users.id })
    .from(users)
    .where(sql`lower(${users.email}) = ${normalizedEmail}`)
    .limit(1)

  return {
    ok: true,
    data: {
      workspaceName: invite.workspace_name,
      workspaceSlug: invite.workspace_slug,
      email: normalizedEmail,
      role: invite.role as InvitableRole,
      status: deriveInvitationStatus({
        acceptedAt: invite.accepted_at,
        revokedAt: invite.revoked_at,
        expiresAt: invite.expires_at
      }),
      accountExists: Boolean(existingUser)
    }
  }
}

function validatePendingInvite(
  invite: FoundInvitationRow | null
): { ok: true; invite: FoundInvitationRow } | { ok: false; statusCode: 404 | 410; error: string } {
  if (!invite) {
    return { ok: false, statusCode: 404, error: 'Invitation not found' }
  }
  const status = deriveInvitationStatus({
    acceptedAt: invite.accepted_at,
    revokedAt: invite.revoked_at,
    expiresAt: invite.expires_at
  })
  if (status === 'accepted') {
    return { ok: false, statusCode: 410, error: 'This invitation has already been accepted' }
  }
  if (status === 'revoked') {
    return { ok: false, statusCode: 410, error: 'This invitation was revoked' }
  }
  if (status === 'expired') {
    return { ok: false, statusCode: 410, error: 'This invitation has expired' }
  }
  return { ok: true, invite }
}

async function applyInvitationAcceptance({
  dbClients,
  invite,
  userId,
  env
}: {
  dbClients: DbClients
  invite: FoundInvitationRow
  userId: string
  env?: Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE' | 'ADMIN_ALLOWLIST_EMAILS'> | undefined
}): Promise<'accepted' | 'inactive' | 'seat_limit'> {
  return withWorkspace({ db: dbClients.appDb, workspaceId: invite.workspace_id }, async (tx) => {
    // Lock the workspace row so concurrent invite acceptances/signups cannot oversell seats.
    await tx.execute(sql`SELECT id FROM workspaces WHERE id = ${invite.workspace_id} FOR UPDATE`)

    if (env) {
      const seatCheck = await canAddWorkspaceMember({
        dbClients,
        tx,
        workspaceId: invite.workspace_id,
        env
      })
      if (!seatCheck.allowed) return 'seat_limit'
    }

    const [acceptedRow] = await tx
      .update(workspaceInvitations)
      .set({
        acceptedAt: new Date(),
        acceptedByUserId: userId
      })
      .where(
        and(
          eq(workspaceInvitations.id, invite.id),
          isNull(workspaceInvitations.acceptedAt),
          isNull(workspaceInvitations.revokedAt),
          gt(workspaceInvitations.expiresAt, new Date())
        )
      )
      .returning({ id: workspaceInvitations.id })

    if (!acceptedRow) return 'inactive'

    await tx
      .insert(workspaceMembers)
      .values({
        id: generateUuidV7(),
        workspaceId: invite.workspace_id,
        userId,
        role: invite.role,
        presenceStatus: 'online'
      })
      .onConflictDoNothing({
        target: [workspaceMembers.workspaceId, workspaceMembers.userId]
      })

    await tx.insert(auditLogs).values({
      id: generateUuidV7(),
      workspaceId: invite.workspace_id,
      actorUserId: userId,
      action: 'workspace.invitation_accepted',
      targetType: 'workspace_invitation',
      targetId: invite.id,
      metadataJson: { email: invite.email.toLowerCase(), role: invite.role }
    })

    return 'accepted'
  })
}

export type AcceptInvitationResult =
  | { ok: true; data: AcceptInvitationDto }
  | { ok: false; statusCode: 403 | 404 | 410; error: string }

export async function acceptWorkspaceInvitation({
  dbClients,
  env,
  token,
  userId,
  userEmail,
  userEmailVerified = true
}: {
  dbClients: DbClients
  env?: Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE' | 'ADMIN_ALLOWLIST_EMAILS'> | undefined
  token: string
  userId: string
  userEmail: string
  userEmailVerified?: boolean | undefined
}): Promise<AcceptInvitationResult> {
  if (env?.SUBIZA_DEPLOYMENT_MODE === 'cloud' && !userEmailVerified) {
    return {
      ok: false,
      statusCode: 403,
      error: 'Verify your email address before accepting a workspace invitation.'
    }
  }
  const found = await findInvitationByToken({ dbClients, token })
  const check = validatePendingInvite(found)
  if (!check.ok) return check

  const invite = check.invite
  if (userEmail.trim().toLowerCase() !== invite.email.trim().toLowerCase()) {
    return {
      ok: false,
      statusCode: 403,
      error: `This invitation is for ${invite.email}. Sign in with that email address to accept it.`
    }
  }

  const applied = await applyInvitationAcceptance({ dbClients, invite, userId, env })
  if (applied === 'seat_limit') {
    return {
      ok: false,
      statusCode: 403,
      error: 'Workspace member limit reached. Ask an owner to upgrade the plan.'
    }
  }
  if (applied !== 'accepted') {
    return { ok: false, statusCode: 410, error: 'This invitation is no longer active' }
  }

  return {
    ok: true,
    data: {
      workspace: {
        id: toPublicId('workspace', invite.workspace_id),
        slug: invite.workspace_slug,
        name: invite.workspace_name
      },
      role: invite.role as InvitableRole
    }
  }
}

export type InvitationSignupResult =
  | { ok: true; data: InvitationSignupDto; setCookies: string[] }
  | { ok: false; statusCode: 400 | 403 | 404 | 409 | 410 | 500; error: string }

export async function signupWithWorkspaceInvitation({
  dbClients,
  auth,
  env,
  logger,
  token,
  input,
  headers
}: {
  dbClients: DbClients
  auth: SubizaAuth
  env?: Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE' | 'ADMIN_ALLOWLIST_EMAILS'> | undefined
  logger: AppLogger
  token: string
  input: InvitationSignupBody
  headers: Headers
}): Promise<InvitationSignupResult> {
  const found = await findInvitationByToken({ dbClients, token })
  const check = validatePendingInvite(found)
  if (!check.ok) return check

  const invite = check.invite
  const normalizedEmail = invite.email.trim().toLowerCase()

  if (env) {
    const preCheck = await canAddWorkspaceMember({
      dbClients,
      workspaceId: invite.workspace_id,
      env
    })
    if (!preCheck.allowed) {
      return {
        ok: false,
        statusCode: 403,
        error: preCheck.error ?? 'Workspace member limit reached'
      }
    }
  }

  const [existingUser] = await dbClients.appDb
    .select({ id: users.id })
    .from(users)
    .where(sql`lower(${users.email}) = ${normalizedEmail}`)
    .limit(1)
  if (existingUser) {
    return {
      ok: false,
      statusCode: 409,
      error: 'An account already exists for this email. Please sign in to accept the invitation.'
    }
  }

  const signUpResponse = await runWithTrustedSignup(
    { reason: 'invitation', email: normalizedEmail },
    () =>
      auth.api.signUpEmail({
        body: {
          name: input.name,
          email: normalizedEmail,
          password: input.password
        },
        headers,
        asResponse: true
      })
  )

  if (!signUpResponse.ok) {
    const errPayload = (await signUpResponse.json().catch(() => null)) as {
      message?: string
    } | null
    return {
      ok: false,
      statusCode: 400,
      error: errPayload?.message ?? 'Failed to create account for invitation'
    }
  }

  const signUpData = (await signUpResponse.json()) as {
    user: { id: string; email: string; name: string; emailVerified?: boolean }
  }

  let setCookies = signUpResponse.headers.getSetCookie()

  try {
    // Clicking the emailed invitation link already proves control of the email address.
    if (!signUpData.user.emailVerified) {
      await dbClients.appDb
        .update(users)
        .set({ emailVerified: true, updatedAt: new Date() })
        .where(eq(users.id, signUpData.user.id))
    }

    if (setCookies.length === 0) {
      const signInResponse = await auth.api.signInEmail({
        body: {
          email: normalizedEmail,
          password: input.password
        },
        headers,
        asResponse: true
      })
      if (signInResponse.ok) {
        setCookies = signInResponse.headers.getSetCookie()
      }
    }

    const applied = await applyInvitationAcceptance({
      dbClients,
      invite,
      userId: signUpData.user.id,
      env
    })

    if (applied === 'seat_limit') {
      await dbClients.appDb
        .delete(users)
        .where(eq(users.id, signUpData.user.id))
        .catch(() => {})
      return {
        ok: false,
        statusCode: 403,
        error: 'Workspace member limit reached. Ask an owner to upgrade the plan.'
      }
    }

    if (applied !== 'accepted') {
      await dbClients.appDb
        .delete(users)
        .where(eq(users.id, signUpData.user.id))
        .catch(() => {})
      return { ok: false, statusCode: 410, error: 'This invitation is no longer active' }
    }

    return {
      ok: true,
      setCookies,
      data: {
        workspace: {
          id: toPublicId('workspace', invite.workspace_id),
          slug: invite.workspace_slug,
          name: invite.workspace_name
        },
        role: invite.role as InvitableRole,
        user: {
          id: toPublicId('user', signUpData.user.id),
          email: signUpData.user.email,
          name: signUpData.user.name
        }
      }
    }
  } catch (error) {
    await dbClients.appDb
      .delete(users)
      .where(eq(users.id, signUpData.user.id))
      .catch((cleanupErr) => {
        logger.error(
          { err: cleanupErr instanceof Error ? cleanupErr.message : String(cleanupErr) },
          'Failed to clean up user after invitation signup failure'
        )
      })
    logger.error(
      { err: error instanceof Error ? error.message : String(error) },
      'Invitation signup failed'
    )
    return { ok: false, statusCode: 500, error: 'Failed to join workspace' }
  }
}

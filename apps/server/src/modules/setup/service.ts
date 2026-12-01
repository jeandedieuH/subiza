import { randomBytes } from 'node:crypto'
import { encryptSecret, type KeyRingConfig, type SubizaAuth } from '@subiza/auth'
import {
  auditLogs,
  type DbClients,
  sql,
  withWorkspace,
  workspaceMembers,
  workspaces
} from '@subiza/db'
import { generateUuidV7, toPublicId } from '@subiza/shared'
import type { InitializeSetupBody, InitializeSetupDto, SetupStatusDto } from './model'

export async function getSetupStatus({
  dbClients
}: {
  dbClients: DbClients
}): Promise<SetupStatusDto> {
  const result = await dbClients.appDb.execute<{ initialized: boolean }>(
    sql`SELECT subiza_is_initialized() AS initialized`
  )
  return { initialized: Boolean(result.rows[0]?.initialized) }
}

export type InitializeSetupResult =
  | { ok: true; data: InitializeSetupDto; setCookieHeader: string | null }
  | { ok: false; statusCode: 400 | 409; error: string }

export interface InitializeSetupServiceInput {
  dbClients: DbClients
  auth: SubizaAuth
  keyConfig: KeyRingConfig
  input: InitializeSetupBody
  headers: Headers
}

export async function initializeSetup({
  dbClients,
  auth,
  keyConfig,
  input,
  headers
}: InitializeSetupServiceInput): Promise<InitializeSetupResult> {
  const status = await getSetupStatus({ dbClients })
  if (status.initialized) {
    return { ok: false, statusCode: 409, error: 'Subiza instance is already initialized' }
  }

  const signUpResponse = await auth.api.signUpEmail({
    body: {
      name: input.ownerName,
      email: input.ownerEmail,
      password: input.ownerPassword
    },
    headers,
    asResponse: true
  })

  if (!signUpResponse.ok) {
    const errPayload = (await signUpResponse.json().catch(() => null)) as {
      message?: string
    } | null
    return {
      ok: false,
      statusCode: 400,
      error: errPayload?.message ?? 'Failed to create initial owner account'
    }
  }

  const signUpData = (await signUpResponse.json()) as {
    user: { id: string; email: string; name: string }
  }

  const workspaceId = generateUuidV7()
  const rawHmacSecret = randomBytes(32).toString('hex')
  const hmacSecretEncrypted = encryptSecret({
    plaintext: rawHmacSecret,
    workspaceId,
    keyConfig
  })

  await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    await tx.insert(workspaces).values({
      id: workspaceId,
      slug: input.workspaceSlug,
      name: input.workspaceName,
      hmacSecretEncrypted
    })

    await tx.insert(workspaceMembers).values({
      id: generateUuidV7(),
      workspaceId,
      userId: signUpData.user.id,
      role: 'owner',
      presenceStatus: 'online'
    })

    await tx.insert(auditLogs).values({
      id: generateUuidV7(),
      workspaceId,
      actorUserId: signUpData.user.id,
      action: 'workspace.initialized',
      targetType: 'workspace',
      targetId: workspaceId,
      metadataJson: { slug: input.workspaceSlug }
    })
  })

  return {
    ok: true,
    setCookieHeader: signUpResponse.headers.get('set-cookie'),
    data: {
      workspace: {
        id: toPublicId('workspace', workspaceId),
        slug: input.workspaceSlug,
        name: input.workspaceName
      },
      user: {
        id: toPublicId('user', signUpData.user.id),
        email: signUpData.user.email,
        name: signUpData.user.name
      }
    }
  }
}

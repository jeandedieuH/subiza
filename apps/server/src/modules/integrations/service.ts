import { decryptSecret, encryptSecret, type KeyRingConfig } from '@subiza/auth'
import {
  and,
  channelConnections,
  conversations,
  type DbClients,
  desc,
  eq,
  externalThreadLinks,
  timelineEvents,
  withWorkspace
} from '@subiza/db'
import { generateUuidV7, type IntegrationConnectionSummaryDto, toPublicId } from '@subiza/shared'
import type { RealtimeHub } from '../../libs/realtime-hub'
import { allocateWorkspaceSeq } from '../conversations/sequence'
import { loadConversationSummary, mapTimelineEventRow } from '../conversations/service'
import { requireWorkspaceAccess } from '../workspaces/service'

interface AccessInput {
  dbClients: DbClients
  workspaceId: string
  userId: string
}

async function hasAccess(input: AccessInput, role: 'agent' | 'admin') {
  return Boolean(
    await requireWorkspaceAccess({
      db: input.dbClients.appDb,
      workspaceId: input.workspaceId,
      userId: input.userId,
      requiredRole: role,
      resource: 'channels'
    })
  )
}

function decryptConfig<T>(
  row: typeof channelConnections.$inferSelect,
  keyConfig: KeyRingConfig
): T {
  return JSON.parse(
    decryptSecret({ ciphertext: row.configEncrypted, workspaceId: row.workspaceId, keyConfig })
  ) as T
}

function publicDetails(config: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(config)
      .filter(([key]) => !/token|secret|key/i.test(key))
      .map(([key, value]) => [key, String(value)])
  )
}

function mapConnection(
  row: typeof channelConnections.$inferSelect,
  keyConfig: KeyRingConfig
): IntegrationConnectionSummaryDto {
  const config = decryptConfig<Record<string, unknown>>(row, keyConfig)
  return {
    id: toPublicId('channelConnection', row.id),
    workspaceId: toPublicId('workspace', row.workspaceId),
    provider: row.provider as IntegrationConnectionSummaryDto['provider'],
    name: row.name,
    status: row.status,
    details: publicDetails(config),
    webhookUrl: `/api/v1/integrations/webhooks/${toPublicId('channelConnection', row.id)}`,
    lastHealthCheckAt: row.lastHealthCheckAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  }
}

function mapLink(row: typeof externalThreadLinks.$inferSelect) {
  return {
    id: row.id,
    workspaceId: toPublicId('workspace', row.workspaceId),
    conversationId: toPublicId('conversation', row.conversationId),
    provider: row.provider as 'slack' | 'discord' | 'github' | 'linear',
    externalId: row.externalId,
    externalUrl: row.externalUrl,
    status: row.status,
    meta: row.metaJson,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  }
}

export async function listIntegrationConnections({
  dbClients,
  keyConfig,
  workspaceId,
  userId
}: AccessInput & { keyConfig: KeyRingConfig }) {
  if (!(await hasAccess({ dbClients, workspaceId, userId }, 'agent')))
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .select()
      .from(channelConnections)
      .where(eq(channelConnections.workspaceId, workspaceId))
      .orderBy(desc(channelConnections.createdAt))
  )
  return {
    ok: true as const,
    connections: rows
      .filter((row) => ['slack', 'discord', 'github', 'linear'].includes(row.provider))
      .map((row) => mapConnection(row, keyConfig))
  }
}

export async function createIntegrationConnection({
  dbClients,
  keyConfig,
  workspaceId,
  userId,
  input
}: AccessInput & {
  keyConfig: KeyRingConfig
  input: { provider: string; name: string; config: Record<string, unknown> }
}) {
  if (!(await hasAccess({ dbClients, workspaceId, userId }, 'admin')))
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  const encrypted = encryptSecret({
    plaintext: JSON.stringify(input.config),
    workspaceId,
    keyConfig
  })
  const row = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [created] = await tx
      .insert(channelConnections)
      .values({
        workspaceId,
        provider: input.provider,
        name: input.name,
        configEncrypted: encrypted,
        status: 'active'
      })
      .returning()
    return created
  })
  if (!row)
    return { ok: false as const, statusCode: 500 as const, error: 'Could not create connection' }
  return { ok: true as const, connection: mapConnection(row, keyConfig) }
}

export async function deleteIntegrationConnection({
  dbClients,
  workspaceId,
  userId,
  connectionId
}: AccessInput & { connectionId: string }) {
  if (!(await hasAccess({ dbClients, workspaceId, userId }, 'admin')))
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .delete(channelConnections)
      .where(
        and(
          eq(channelConnections.workspaceId, workspaceId),
          eq(channelConnections.id, connectionId)
        )
      )
      .returning({ id: channelConnections.id })
  )
  if (!rows.length)
    return { ok: false as const, statusCode: 404 as const, error: 'Connection not found' }
  return { ok: true as const }
}

async function findDefaultConnection({
  dbClients,
  workspaceId,
  provider,
  connectionId
}: {
  dbClients: DbClients
  workspaceId: string
  provider: string
  connectionId?: string | undefined
}) {
  return withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const rows = await tx
      .select()
      .from(channelConnections)
      .where(
        and(
          eq(channelConnections.workspaceId, workspaceId),
          eq(channelConnections.provider, provider),
          eq(channelConnections.status, 'active')
        )
      )
    return connectionId ? rows.find((row) => row.id === connectionId) : rows[0]
  })
}

async function insertIssueLinkEvent({
  dbClients,
  realtimeHub,
  workspaceId,
  conversationId,
  link
}: {
  dbClients: DbClients
  realtimeHub: RealtimeHub | null
  workspaceId: string
  conversationId: string
  link: typeof externalThreadLinks.$inferSelect
}) {
  const txResult = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const seqNum = await allocateWorkspaceSeq({ tx, workspaceId })
    const eventId = generateUuidV7()
    const [event] = await tx
      .insert(timelineEvents)
      .values({
        id: eventId,
        workspaceId,
        conversationId,
        seqNum,
        actorType: 'system',
        actorId: null,
        actorName: 'Subiza Integrations',
        eventType: 'issue_link',
        visibility: 'internal',
        bodyMarkdown: `Linked ${link.provider} issue ${link.externalId}${link.externalUrl ? `: ${link.externalUrl}` : ''}`,
        channelMetaJson: {
          provider: link.provider,
          externalId: link.externalId,
          externalUrl: link.externalUrl
        }
      })
      .returning()
    await tx
      .update(conversations)
      .set({ lastEventId: eventId, lastEventAt: new Date(), updatedAt: new Date() })
      .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, conversationId)))
    const summary = await loadConversationSummary({ tx, workspaceId, conversationId })
    return { event, summary }
  })
  if (realtimeHub && txResult.event) {
    await realtimeHub.publishTimelineEvent({
      workspaceId,
      event: mapTimelineEventRow(txResult.event)
    })
    if (txResult.summary)
      await realtimeHub.publishConversationUpdated({ workspaceId, conversation: txResult.summary })
  }
}

async function storeLink({
  dbClients,
  realtimeHub,
  workspaceId,
  conversationId,
  provider,
  externalId,
  externalUrl,
  status,
  meta
}: {
  dbClients: DbClients
  realtimeHub: RealtimeHub | null
  workspaceId: string
  conversationId: string
  provider: 'github' | 'linear'
  externalId: string
  externalUrl?: string | undefined
  status?: string | undefined
  meta?: Record<string, unknown> | undefined
}) {
  const link = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const existing = await tx
      .select()
      .from(externalThreadLinks)
      .where(
        and(
          eq(externalThreadLinks.workspaceId, workspaceId),
          eq(externalThreadLinks.provider, provider),
          eq(externalThreadLinks.externalId, externalId)
        )
      )
      .limit(1)
    if (existing[0]) {
      const [updated] = await tx
        .update(externalThreadLinks)
        .set({ conversationId, externalUrl, status, metaJson: meta ?? {}, updatedAt: new Date() })
        .where(eq(externalThreadLinks.id, existing[0].id))
        .returning()
      return { row: updated, created: false }
    }
    const [created] = await tx
      .insert(externalThreadLinks)
      .values({
        workspaceId,
        conversationId,
        provider,
        externalId,
        externalUrl,
        status,
        metaJson: meta ?? {}
      })
      .returning()
    return { row: created, created: true }
  })
  if (!link.row) throw new Error('Could not store external thread link')
  await insertIssueLinkEvent({
    dbClients,
    realtimeHub,
    workspaceId,
    conversationId,
    link: link.row
  })
  return { link: mapLink(link.row), created: link.created }
}

export async function linkExistingIssue({
  dbClients,
  realtimeHub,
  workspaceId,
  userId,
  input
}: AccessInput & {
  realtimeHub: RealtimeHub | null
  input: {
    provider: 'github' | 'linear'
    conversationId: string
    externalId: string
    externalUrl?: string | undefined
  }
}) {
  if (!(await hasAccess({ dbClients, workspaceId, userId }, 'agent')))
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  const result = await storeLink({
    dbClients,
    realtimeHub,
    workspaceId,
    conversationId: input.conversationId,
    provider: input.provider,
    externalId: input.externalId,
    externalUrl: input.externalUrl
  })
  return { ok: true as const, ...result }
}

export async function createEngineeringIssue({
  dbClients,
  keyConfig,
  realtimeHub,
  workspaceId,
  userId,
  input
}: AccessInput & {
  keyConfig: KeyRingConfig
  realtimeHub: RealtimeHub | null
  input: {
    provider: 'github' | 'linear'
    conversationId: string
    connectionId?: string | undefined
    title: string
    body: string
  }
}) {
  if (userId !== 'system' && !(await hasAccess({ dbClients, workspaceId, userId }, 'agent')))
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  const connection = await findDefaultConnection({
    dbClients,
    workspaceId,
    provider: input.provider,
    connectionId: input.connectionId
  })
  if (!connection)
    return {
      ok: false as const,
      statusCode: 404 as const,
      error: `No active ${input.provider} connection`
    }

  let externalId = ''
  let externalUrl: string | undefined
  let statusValue: string | undefined
  let meta: Record<string, unknown> = {}

  if (input.provider === 'github') {
    const config = decryptConfig<{ token: string; owner: string; repo: string }>(
      connection,
      keyConfig
    )
    const response = await fetch(
      `https://api.github.com/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/issues`,
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${config.token}`,
          accept: 'application/vnd.github+json',
          'content-type': 'application/json',
          'user-agent': 'Subiza/1.0'
        },
        body: JSON.stringify({ title: input.title, body: input.body })
      }
    )
    if (!response.ok)
      return {
        ok: false as const,
        statusCode: 502 as const,
        error: `GitHub issue creation failed with HTTP ${response.status}`
      }
    const issue = (await response.json()) as {
      number: number
      html_url?: string
      state?: string
      id?: number
    }
    externalId = String(issue.number)
    externalUrl = issue.html_url
    statusValue = issue.state
    meta = { githubId: issue.id }
  } else {
    const config = decryptConfig<{ apiKey: string; teamId: string }>(connection, keyConfig)
    const response = await fetch('https://api.linear.app/graphql', {
      method: 'POST',
      headers: { authorization: config.apiKey, 'content-type': 'application/json' },
      body: JSON.stringify({
        query:
          'mutation IssueCreate($input: IssueCreateInput!) { issueCreate(input: $input) { success issue { id identifier url state { name } } } }',
        variables: { input: { teamId: config.teamId, title: input.title, description: input.body } }
      })
    })
    if (!response.ok)
      return {
        ok: false as const,
        statusCode: 502 as const,
        error: `Linear issue creation failed with HTTP ${response.status}`
      }
    const payload = (await response.json()) as {
      data?: {
        issueCreate?: {
          success: boolean
          issue?: { id: string; identifier: string; url?: string; state?: { name: string } }
        }
      }
      errors?: Array<{ message: string }>
    }
    const issue = payload.data?.issueCreate?.issue
    if (!payload.data?.issueCreate?.success || !issue)
      return {
        ok: false as const,
        statusCode: 502 as const,
        error: payload.errors?.[0]?.message ?? 'Linear issue creation failed'
      }
    externalId = issue.identifier
    externalUrl = issue.url
    statusValue = issue.state?.name
    meta = { linearId: issue.id }
  }

  const result = await storeLink({
    dbClients,
    realtimeHub,
    workspaceId,
    conversationId: input.conversationId,
    provider: input.provider,
    externalId,
    externalUrl,
    status: statusValue,
    meta
  })
  return { ok: true as const, ...result }
}

export async function sendSlackAlert({
  dbClients,
  keyConfig,
  workspaceId,
  channel,
  text,
  connectionId
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  workspaceId: string
  channel: string
  text: string
  connectionId?: string | undefined
}) {
  const connection = await findDefaultConnection({
    dbClients,
    workspaceId,
    provider: 'slack',
    connectionId
  })
  if (!connection) throw new Error('No active Slack connection')
  const config = decryptConfig<{ botToken: string; defaultChannel?: string }>(connection, keyConfig)
  const response = await fetch('https://slack.com/api/chat.postMessage', {
    method: 'POST',
    headers: { authorization: `Bearer ${config.botToken}`, 'content-type': 'application/json' },
    body: JSON.stringify({ channel: channel || config.defaultChannel, text })
  })
  const payload = (await response.json()) as { ok?: boolean; error?: string; ts?: string }
  if (!response.ok || !payload.ok)
    throw new Error(payload.error ?? `Slack alert failed with HTTP ${response.status}`)
  return { ts: payload.ts }
}

export async function listExternalThreadLinks({
  dbClients,
  workspaceId,
  userId,
  conversationId
}: AccessInput & { conversationId?: string | undefined }) {
  if (!(await hasAccess({ dbClients, workspaceId, userId }, 'agent')))
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .select()
      .from(externalThreadLinks)
      .where(
        and(
          eq(externalThreadLinks.workspaceId, workspaceId),
          ...(conversationId ? [eq(externalThreadLinks.conversationId, conversationId)] : [])
        )
      )
      .orderBy(desc(externalThreadLinks.createdAt))
  )
  return { ok: true as const, links: rows.map(mapLink) }
}

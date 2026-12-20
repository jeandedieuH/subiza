import { validateMcpToolArguments, withMcpClient } from '@subiza/ai'
import {
  assertSafeOutboundUrl,
  decryptSecret,
  encryptSecret,
  type KeyRingConfig
} from '@subiza/auth'
import {
  and,
  conversations,
  type DbClients,
  desc,
  eq,
  mcpServers,
  mcpToolApprovals,
  timelineEvents,
  withWorkspace,
  workspaces
} from '@subiza/db'
import {
  type ApproveMcpToolInput,
  type CreateMcpServerInput,
  generateUuidV7,
  type McpApprovalDto,
  type McpGuardrailRule,
  type McpServerDto,
  type McpToolDefinition,
  type McpToolPolicy,
  mcpToolDefinitionSchema,
  type RejectMcpToolInput,
  safeParsePublicId,
  toPublicId,
  type UpdateMcpServerInput
} from '@subiza/shared'
import type { JobQueue } from '../../libs/job-queue'
import type { RealtimeHub } from '../../libs/realtime-hub'
import { aiJobNames } from '../ai/jobs'
import { allocateWorkspaceSeq } from '../conversations/sequence'
import { loadConversationSummary, mapTimelineEventRow } from '../conversations/service'
import { requireWorkspaceAccess } from '../workspaces/service'

function iso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null
}

function encryptJson({
  payload,
  workspaceId,
  keyConfig
}: {
  payload: unknown
  workspaceId: string
  keyConfig: KeyRingConfig
}): string {
  return encryptSecret({ plaintext: JSON.stringify(payload), workspaceId, keyConfig })
}

function decryptJson<T>({
  ciphertext,
  workspaceId,
  keyConfig
}: {
  ciphertext: string
  workspaceId: string
  keyConfig: KeyRingConfig
}): T {
  return JSON.parse(decryptSecret({ ciphertext, workspaceId, keyConfig })) as T
}

function mapServer(row: typeof mcpServers.$inferSelect): McpServerDto {
  const tools = Array.isArray(row.toolsCacheJson)
    ? row.toolsCacheJson.flatMap((tool) => {
        const parsed = mcpToolDefinitionSchema.safeParse(tool)
        return parsed.success ? [parsed.data] : []
      })
    : []

  return {
    id: toPublicId('mcpServer', row.id),
    workspaceId: toPublicId('workspace', row.workspaceId),
    name: row.name,
    transport: row.transport as McpServerDto['transport'],
    endpointUrl: row.endpointUrl,
    healthStatus: row.healthStatus as McpServerDto['healthStatus'],
    lastSyncedAt: iso(row.lastSyncedAt),
    lastError: row.lastError,
    tools,
    toolPolicies: row.toolPoliciesJson,
    argGuardrails: row.argGuardrailsJson as McpServerDto['argGuardrails'],
    hasAuthHeaders: Boolean(row.authHeadersEncrypted),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  }
}

function mapApproval(
  row: typeof mcpToolApprovals.$inferSelect,
  serverName: string
): McpApprovalDto {
  return {
    id: toPublicId('mcpApproval', row.id),
    workspaceId: toPublicId('workspace', row.workspaceId),
    conversationId: toPublicId('conversation', row.conversationId),
    serverId: toPublicId('mcpServer', row.serverId),
    serverName,
    toolName: row.toolName,
    arguments: row.argumentsJson,
    approvedArguments: row.approvedArgumentsJson ?? null,
    status: row.status as McpApprovalDto['status'],
    requestEventId: row.requestEventId ? toPublicId('event', row.requestEventId) : null,
    resolutionEventId: row.resolutionEventId ? toPublicId('event', row.resolutionEventId) : null,
    resultJson: row.resultJson ?? null,
    error: row.error,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    resolvedAt: iso(row.resolvedAt)
  }
}

async function requireMcpAccess({
  dbClients,
  workspaceId,
  userId,
  role
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  role: 'viewer' | 'agent' | 'admin'
}) {
  return requireWorkspaceAccess({ db: dbClients.appDb, workspaceId, userId, requiredRole: role })
}

function serverAuthHeaders({
  server,
  workspaceId,
  keyConfig
}: {
  server: typeof mcpServers.$inferSelect
  workspaceId: string
  keyConfig: KeyRingConfig
}): Record<string, string> {
  if (!server.authHeadersEncrypted) return {}
  return decryptJson<Record<string, string>>({
    ciphertext: server.authHeadersEncrypted,
    workspaceId,
    keyConfig
  })
}

export type McpServiceResult<T, S extends number = 400 | 403 | 404 | 409 | 422 | 502> =
  { ok: true; data: T } | { ok: false; statusCode: S; error: string }

export async function listMcpServers({
  dbClients,
  workspaceId,
  userId
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
}): Promise<McpServiceResult<{ servers: McpServerDto[] }, 403>> {
  if (!(await requireMcpAccess({ dbClients, workspaceId, userId, role: 'viewer' })))
    return { ok: false, statusCode: 403, error: 'Forbidden' }

  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .select()
      .from(mcpServers)
      .where(eq(mcpServers.workspaceId, workspaceId))
      .orderBy(mcpServers.name)
  )
  return { ok: true, data: { servers: rows.map(mapServer) } }
}

export async function createMcpServer({
  dbClients,
  keyConfig,
  env,
  workspaceId,
  userId,
  input
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  env: { SUBIZA_SSRF_ALLOWLIST: string }
  workspaceId: string
  userId: string
  input: CreateMcpServerInput
}): Promise<McpServiceResult<{ server: McpServerDto }, 400 | 403 | 422>> {
  if (!(await requireMcpAccess({ dbClients, workspaceId, userId, role: 'admin' })))
    return { ok: false, statusCode: 403, error: 'Admin role required' }

  try {
    // Validate before persistence so unsafe control-plane endpoints never become runnable tools.
    await assertSafeOutboundUrl({ url: input.endpointUrl, allowlist: env.SUBIZA_SSRF_ALLOWLIST })
  } catch (error) {
    return {
      ok: false,
      statusCode: 422,
      error: error instanceof Error ? error.message : 'Endpoint failed SSRF validation'
    }
  }

  const now = new Date()
  const [row] = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .insert(mcpServers)
      .values({
        id: generateUuidV7(),
        workspaceId,
        name: input.name,
        transport: input.transport,
        endpointUrl: input.endpointUrl,
        authHeadersEncrypted:
          Object.keys(input.authHeaders).length > 0
            ? encryptJson({ payload: input.authHeaders, workspaceId, keyConfig })
            : null,
        toolPoliciesJson: input.toolPolicies,
        argGuardrailsJson: input.argGuardrails,
        createdAt: now,
        updatedAt: now
      })
      .returning()
  )

  return row
    ? { ok: true, data: { server: mapServer(row) } }
    : { ok: false, statusCode: 400, error: 'Could not create MCP server' }
}

export async function updateMcpServer({
  dbClients,
  keyConfig,
  env,
  workspaceId,
  userId,
  serverId,
  input
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  env: { SUBIZA_SSRF_ALLOWLIST: string }
  workspaceId: string
  userId: string
  serverId: string
  input: UpdateMcpServerInput
}): Promise<McpServiceResult<{ server: McpServerDto }, 403 | 404 | 422>> {
  if (!(await requireMcpAccess({ dbClients, workspaceId, userId, role: 'admin' })))
    return { ok: false, statusCode: 403, error: 'Admin role required' }

  if (input.endpointUrl) {
    try {
      await assertSafeOutboundUrl({ url: input.endpointUrl, allowlist: env.SUBIZA_SSRF_ALLOWLIST })
    } catch (error) {
      return {
        ok: false,
        statusCode: 422,
        error: error instanceof Error ? error.message : 'Endpoint failed SSRF validation'
      }
    }
  }

  const [row] = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .update(mcpServers)
      .set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.transport !== undefined ? { transport: input.transport } : {}),
        ...(input.endpointUrl !== undefined ? { endpointUrl: input.endpointUrl } : {}),
        ...(input.authHeaders !== undefined
          ? {
              authHeadersEncrypted:
                Object.keys(input.authHeaders).length > 0
                  ? encryptJson({ payload: input.authHeaders, workspaceId, keyConfig })
                  : null
            }
          : {}),
        ...(input.toolPolicies !== undefined ? { toolPoliciesJson: input.toolPolicies } : {}),
        ...(input.argGuardrails !== undefined ? { argGuardrailsJson: input.argGuardrails } : {}),
        updatedAt: new Date()
      })
      .where(and(eq(mcpServers.workspaceId, workspaceId), eq(mcpServers.id, serverId)))
      .returning()
  )

  return row
    ? { ok: true, data: { server: mapServer(row) } }
    : { ok: false, statusCode: 404, error: 'MCP server not found' }
}

export async function deleteMcpServer({
  dbClients,
  workspaceId,
  userId,
  serverId
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  serverId: string
}): Promise<McpServiceResult<{ ok: true }, 403 | 404>> {
  if (!(await requireMcpAccess({ dbClients, workspaceId, userId, role: 'admin' })))
    return { ok: false, statusCode: 403, error: 'Admin role required' }

  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .delete(mcpServers)
      .where(and(eq(mcpServers.workspaceId, workspaceId), eq(mcpServers.id, serverId)))
      .returning({ id: mcpServers.id })
  )
  return rows.length > 0
    ? { ok: true, data: { ok: true } }
    : { ok: false, statusCode: 404, error: 'MCP server not found' }
}

export async function syncMcpServer({
  dbClients,
  keyConfig,
  env,
  workspaceId,
  userId,
  serverId
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  env: { SUBIZA_SSRF_ALLOWLIST: string }
  workspaceId: string
  userId: string
  serverId: string
}): Promise<McpServiceResult<{ server: McpServerDto }, 403 | 404 | 502>> {
  if (!(await requireMcpAccess({ dbClients, workspaceId, userId, role: 'admin' })))
    return { ok: false, statusCode: 403, error: 'Admin role required' }

  const server = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [row] = await tx
      .select()
      .from(mcpServers)
      .where(and(eq(mcpServers.workspaceId, workspaceId), eq(mcpServers.id, serverId)))
      .limit(1)
    return row ?? null
  })
  if (!server) return { ok: false, statusCode: 404, error: 'MCP server not found' }

  let tools: McpToolDefinition[] = []
  let syncError: string | null = null
  try {
    tools = await withMcpClient(
      {
        endpointUrl: server.endpointUrl,
        transport: server.transport as McpServerDto['transport'],
        authHeaders: serverAuthHeaders({ server, workspaceId, keyConfig }),
        ssrfAllowlist: env.SUBIZA_SSRF_ALLOWLIST
      },
      async (session) => session.listTools()
    )
  } catch (error) {
    syncError = error instanceof Error ? error.message : 'MCP synchronization failed'
  }

  const [row] = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .update(mcpServers)
      .set({
        toolsCacheJson: syncError ? server.toolsCacheJson : tools,
        healthStatus: syncError ? 'error' : 'healthy',
        lastError: syncError,
        lastSyncedAt: new Date(),
        updatedAt: new Date()
      })
      .where(and(eq(mcpServers.workspaceId, workspaceId), eq(mcpServers.id, serverId)))
      .returning()
  )

  if (!row) return { ok: false, statusCode: 404, error: 'MCP server not found' }
  if (syncError) return { ok: false, statusCode: 502, error: syncError }
  return { ok: true, data: { server: mapServer(row) } }
}

export function policyForTool({
  server,
  toolName
}: {
  server: typeof mcpServers.$inferSelect
  toolName: string
}): McpToolPolicy {
  const explicit = server.toolPoliciesJson[toolName]
  if (explicit) return explicit

  // Always fail closed to explicit agent approval when no policy has been reviewed.
  return 'require_approval'
}

export async function executeMcpTool({
  keyConfig,
  env,
  workspaceId,
  server,
  toolName,
  args
}: {
  keyConfig: KeyRingConfig
  env: { SUBIZA_SSRF_ALLOWLIST: string }
  workspaceId: string
  server: typeof mcpServers.$inferSelect
  toolName: string
  args: Record<string, unknown>
}): Promise<
  | { ok: true; result: unknown; arguments: Record<string, unknown>; latencyMs: number }
  | { ok: false; error: string }
> {
  const validation = validateMcpToolArguments({
    toolName,
    args,
    guardrails: server.argGuardrailsJson as Record<
      string,
      Record<string, McpGuardrailRule> | undefined
    >
  })
  if (!validation.ok) return { ok: false, error: validation.error }

  const startedAt = Date.now()
  try {
    const result = await withMcpClient(
      {
        endpointUrl: server.endpointUrl,
        transport: server.transport as McpServerDto['transport'],
        authHeaders: serverAuthHeaders({ server, workspaceId, keyConfig }),
        ssrfAllowlist: env.SUBIZA_SSRF_ALLOWLIST
      },
      async (session) => session.callTool({ name: toolName, arguments: validation.arguments })
    )
    return {
      ok: true,
      result: JSON.parse(JSON.stringify(result)) as unknown,
      arguments: validation.arguments,
      latencyMs: Date.now() - startedAt
    }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'MCP tool execution failed'
    }
  }
}

export async function createMcpApprovalRequest({
  dbClients,
  realtimeHub,
  workspaceId,
  conversationId,
  server,
  toolName,
  args
}: {
  dbClients: DbClients
  realtimeHub: RealtimeHub
  workspaceId: string
  conversationId: string
  server: typeof mcpServers.$inferSelect
  toolName: string
  args: Record<string, unknown>
}): Promise<{ approval: typeof mcpToolApprovals.$inferSelect }> {
  const approvalId = generateUuidV7()
  const eventId = generateUuidV7()
  const now = new Date()

  const txResult = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [ws] = await tx
      .select({
        name: workspaces.name,
        whiteLabelHidePoweredBy: workspaces.whiteLabelHidePoweredBy
      })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .limit(1)
    const aiActorName = ws?.whiteLabelHidePoweredBy ? `${ws.name} AI` : 'Subiza AI'
    const seqNum = await allocateWorkspaceSeq({ tx, workspaceId })
    const [event] = await tx
      .insert(timelineEvents)
      .values({
        id: eventId,
        workspaceId,
        conversationId,
        seqNum,
        actorType: 'ai_agent',
        actorId: null,
        actorName: aiActorName,
        eventType: 'tool_approval_request',
        visibility: 'internal',
        bodyMarkdown: `Approval required to run **${toolName}** on **${server.name}**.`,
        channelMetaJson: {
          approvalId: toPublicId('mcpApproval', approvalId),
          serverId: toPublicId('mcpServer', server.id),
          serverName: server.name,
          toolName,
          arguments: args,
          status: 'pending'
        },
        createdAt: now
      })
      .returning()

    const [approval] = await tx
      .insert(mcpToolApprovals)
      .values({
        id: approvalId,
        workspaceId,
        conversationId,
        serverId: server.id,
        requestEventId: eventId,
        toolName,
        argumentsJson: args,
        status: 'pending',
        createdAt: now,
        updatedAt: now
      })
      .returning()

    await tx
      .update(conversations)
      .set({
        status: 'pending_ai',
        lastEventId: eventId,
        lastEventAt: now,
        lastEventPreview: `AI tool approval requested: ${toolName}`,
        updatedAt: now
      })
      .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, conversationId)))

    const summary = await loadConversationSummary({ tx, workspaceId, conversationId })
    return { approval, event, summary }
  })

  if (!txResult.approval || !txResult.event)
    throw new Error('Could not create MCP approval request')
  await realtimeHub.publishTimelineEvent({
    workspaceId,
    event: mapTimelineEventRow(txResult.event)
  })
  if (txResult.summary)
    await realtimeHub.publishConversationUpdated({ workspaceId, conversation: txResult.summary })
  return { approval: txResult.approval }
}

export async function listMcpApprovals({
  dbClients,
  workspaceId,
  userId,
  conversationId
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  conversationId?: string | undefined
}): Promise<McpServiceResult<{ approvals: McpApprovalDto[] }, 403>> {
  if (!(await requireMcpAccess({ dbClients, workspaceId, userId, role: 'viewer' })))
    return { ok: false, statusCode: 403, error: 'Forbidden' }

  const normalizedConversationId = conversationId
    ? safeParsePublicId('conversation', conversationId)
    : null
  if (conversationId && !normalizedConversationId) {
    return { ok: true, data: { approvals: [] } }
  }

  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .select({ approval: mcpToolApprovals, serverName: mcpServers.name })
      .from(mcpToolApprovals)
      .innerJoin(mcpServers, eq(mcpToolApprovals.serverId, mcpServers.id))
      .where(
        and(
          eq(mcpToolApprovals.workspaceId, workspaceId),
          ...(normalizedConversationId
            ? [eq(mcpToolApprovals.conversationId, normalizedConversationId)]
            : [])
        )
      )
      .orderBy(desc(mcpToolApprovals.createdAt))
      .limit(100)
  )

  return {
    ok: true,
    data: { approvals: rows.map((row) => mapApproval(row.approval, row.serverName)) }
  }
}

async function insertResolutionEvent({
  dbClients,
  realtimeHub,
  workspaceId,
  approval,
  serverName,
  userId,
  userName,
  decision,
  result,
  error
}: {
  dbClients: DbClients
  realtimeHub: RealtimeHub
  workspaceId: string
  approval: typeof mcpToolApprovals.$inferSelect
  serverName: string
  userId: string
  userName: string
  decision: 'rejected' | 'executed' | 'failed'
  result?: unknown
  error?: string | null
}): Promise<void> {
  const eventId = generateUuidV7()
  const now = new Date()
  const body =
    decision === 'executed'
      ? `Approved MCP tool **${approval.toolName}** executed successfully.`
      : decision === 'failed'
        ? `Approved MCP tool **${approval.toolName}** failed: ${error ?? 'unknown error'}`
        : `MCP tool **${approval.toolName}** was rejected.`

  const txResult = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const seqNum = await allocateWorkspaceSeq({ tx, workspaceId })
    const [event] = await tx
      .insert(timelineEvents)
      .values({
        id: eventId,
        workspaceId,
        conversationId: approval.conversationId,
        seqNum,
        actorType: 'agent',
        actorId: userId,
        actorName: userName,
        eventType: 'tool_approval_resolution',
        visibility: 'internal',
        bodyMarkdown: body,
        channelMetaJson: {
          approvalId: toPublicId('mcpApproval', approval.id),
          serverId: toPublicId('mcpServer', approval.serverId),
          serverName,
          toolName: approval.toolName,
          status: decision,
          arguments: approval.approvedArgumentsJson ?? approval.argumentsJson,
          ...(result !== undefined ? { result } : {}),
          ...(error ? { error } : {})
        },
        createdAt: now
      })
      .returning()

    await tx
      .update(mcpToolApprovals)
      .set({ resolutionEventId: eventId, updatedAt: now })
      .where(
        and(eq(mcpToolApprovals.workspaceId, workspaceId), eq(mcpToolApprovals.id, approval.id))
      )

    const summary = await loadConversationSummary({
      tx,
      workspaceId,
      conversationId: approval.conversationId
    })
    return { event, summary }
  })

  if (txResult.event)
    await realtimeHub.publishTimelineEvent({
      workspaceId,
      event: mapTimelineEventRow(txResult.event)
    })
  if (txResult.summary)
    await realtimeHub.publishConversationUpdated({ workspaceId, conversation: txResult.summary })
}

export async function resolveMcpApproval({
  dbClients,
  realtimeHub,
  jobQueue,
  keyConfig,
  env,
  workspaceId,
  userId,
  userName,
  approvalId,
  decision,
  input
}: {
  dbClients: DbClients
  realtimeHub: RealtimeHub
  jobQueue: JobQueue | null
  keyConfig: KeyRingConfig
  env: { SUBIZA_SSRF_ALLOWLIST: string }
  workspaceId: string
  userId: string
  userName: string
  approvalId: string
  decision: 'approve' | 'reject'
  input: ApproveMcpToolInput | RejectMcpToolInput
}): Promise<McpServiceResult<{ approval: McpApprovalDto }, 403 | 404 | 409 | 422>> {
  if (!(await requireMcpAccess({ dbClients, workspaceId, userId, role: 'agent' })))
    return { ok: false, statusCode: 403, error: 'Agent role required' }

  const loaded = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [row] = await tx
      .select({ approval: mcpToolApprovals, server: mcpServers })
      .from(mcpToolApprovals)
      .innerJoin(mcpServers, eq(mcpToolApprovals.serverId, mcpServers.id))
      .where(
        and(eq(mcpToolApprovals.workspaceId, workspaceId), eq(mcpToolApprovals.id, approvalId))
      )
      .limit(1)
    return row ?? null
  })
  if (!loaded) return { ok: false, statusCode: 404, error: 'Approval not found' }
  if (loaded.approval.status !== 'pending')
    return { ok: false, statusCode: 409, error: 'Approval has already been resolved' }

  let approvedArgs =
    decision === 'approve' && 'arguments' in input && input.arguments
      ? input.arguments
      : loaded.approval.argumentsJson
  if (decision === 'approve') {
    if (loaded.server.healthStatus === 'disabled') {
      return { ok: false, statusCode: 409, error: 'MCP server is currently disabled' }
    }
    if (
      policyForTool({ server: loaded.server, toolName: loaded.approval.toolName }) === 'disabled'
    ) {
      return { ok: false, statusCode: 409, error: 'MCP tool is disabled by policy' }
    }
    const validation = validateMcpToolArguments({
      toolName: loaded.approval.toolName,
      args: approvedArgs,
      guardrails: loaded.server.argGuardrailsJson as Record<
        string,
        Record<string, McpGuardrailRule> | undefined
      >
    })
    if (!validation.ok) {
      return { ok: false, statusCode: 422, error: validation.error }
    }
    approvedArgs = validation.arguments
  }
  const now = new Date()

  // Atomically claim the pending row so two agents cannot execute the same mutating tool twice.
  const [claimed] = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .update(mcpToolApprovals)
      .set({
        status: decision === 'approve' ? 'approved' : 'rejected',
        approvedArgumentsJson: decision === 'approve' ? approvedArgs : null,
        resolvedByUserId: userId,
        resolvedAt: now,
        updatedAt: now,
        ...(decision === 'reject' && 'reason' in input && input.reason
          ? { error: input.reason }
          : {})
      })
      .where(
        and(
          eq(mcpToolApprovals.workspaceId, workspaceId),
          eq(mcpToolApprovals.id, approvalId),
          eq(mcpToolApprovals.status, 'pending')
        )
      )
      .returning()
  )
  if (!claimed) return { ok: false, statusCode: 409, error: 'Approval has already been resolved' }

  let finalRow = claimed
  let executionResult: unknown
  let executionError: string | null = null

  if (decision === 'approve') {
    const execution = await executeMcpTool({
      keyConfig,
      env,
      workspaceId,
      server: loaded.server,
      toolName: claimed.toolName,
      args: approvedArgs
    })

    if (execution.ok) {
      executionResult = execution.result
      const [updated] = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
        tx
          .update(mcpToolApprovals)
          .set({ status: 'executed', resultJson: execution.result, updatedAt: new Date() })
          .where(
            and(eq(mcpToolApprovals.workspaceId, workspaceId), eq(mcpToolApprovals.id, approvalId))
          )
          .returning()
      )
      if (updated) finalRow = updated
    } else {
      executionError = execution.error
      const [updated] = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
        tx
          .update(mcpToolApprovals)
          .set({ status: 'failed', error: execution.error, updatedAt: new Date() })
          .where(
            and(eq(mcpToolApprovals.workspaceId, workspaceId), eq(mcpToolApprovals.id, approvalId))
          )
          .returning()
      )
      if (updated) finalRow = updated
    }
  }

  await insertResolutionEvent({
    dbClients,
    realtimeHub,
    workspaceId,
    approval: finalRow,
    serverName: loaded.server.name,
    userId,
    userName,
    decision: decision === 'reject' ? 'rejected' : executionError ? 'failed' : 'executed',
    ...(executionResult !== undefined ? { result: executionResult } : {}),
    ...(executionError ? { error: executionError } : {})
  })

  // Resume the paused AI turn; the resolution event is now durable conversation context.
  await jobQueue?.send(aiJobNames.processTurn, {
    workspaceId,
    conversationId: finalRow.conversationId,
    continuationApprovalId: finalRow.id
  })

  return { ok: true, data: { approval: mapApproval(finalRow, loaded.server.name) } }
}

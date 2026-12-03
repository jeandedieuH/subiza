import type { KeyRingConfig } from '@subiza/auth'
import { safeOutboundFetch } from '@subiza/auth'
import {
  and,
  conversations,
  type DbClients,
  desc,
  eq,
  macros,
  slaPolicies,
  teams,
  timelineEvents,
  users,
  withWorkspace,
  workflowDefinitions,
  workflowRuns
} from '@subiza/db'
import {
  generateUuidV7,
  type MacroDto,
  type SlaPolicyDto,
  safeParsePublicId,
  toPublicId,
  type WorkflowAction,
  type WorkflowActionResult,
  type WorkflowDefinition,
  type WorkflowRunDto,
  type WorkflowTrigger
} from '@subiza/shared'
import {
  calculateSlaDueDates,
  parseWorkflowYaml,
  planWorkflowActions,
  workflowToYaml
} from '@subiza/workflows'
import type { JobQueue } from '../../libs/job-queue'
import type { RealtimeHub } from '../../libs/realtime-hub'
import { aiJobNames } from '../ai/jobs'
import { allocateWorkspaceSeq } from '../conversations/sequence'
import { loadConversationSummary, mapTimelineEventRow } from '../conversations/service'
import { createEngineeringIssue, sendSlackAlert } from '../integrations/service'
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
      requiredRole: role
    })
  )
}

function mapWorkflow(row: typeof workflowDefinitions.$inferSelect) {
  return {
    id: toPublicId('workflow', row.id),
    workspaceId: toPublicId('workspace', row.workspaceId),
    name: row.name,
    triggerType: row.triggerType as WorkflowTrigger,
    yamlSource: row.yamlSource,
    definition: row.definitionJson,
    enabled: row.enabled,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  }
}

function mapRun(row: typeof workflowRuns.$inferSelect): WorkflowRunDto {
  return {
    id: row.id,
    workspaceId: toPublicId('workspace', row.workspaceId),
    workflowId: toPublicId('workflow', row.workflowId),
    triggerType: row.triggerType as WorkflowTrigger,
    conversationId: row.conversationId ? toPublicId('conversation', row.conversationId) : null,
    timelineEventId: row.timelineEventId ? toPublicId('event', row.timelineEventId) : null,
    status: row.status as WorkflowRunDto['status'],
    actionResults: row.actionResultsJson,
    error: row.error,
    createdAt: row.createdAt.toISOString(),
    completedAt: row.completedAt?.toISOString() ?? null
  }
}

function mapSla(row: typeof slaPolicies.$inferSelect): SlaPolicyDto {
  return {
    id: row.id,
    workspaceId: toPublicId('workspace', row.workspaceId),
    name: row.name,
    conditions: row.conditionsJson as SlaPolicyDto['conditions'],
    targetsByPriority: row.targetsByPriorityJson,
    businessHours: row.businessHoursJson,
    warningThreshold: row.warningThreshold / 100,
    enabled: row.enabled,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  }
}

function mapMacro(row: typeof macros.$inferSelect): MacroDto {
  return {
    id: row.id,
    workspaceId: toPublicId('workspace', row.workspaceId),
    title: row.title,
    shortcut: row.shortcut,
    bodyMarkdown: row.bodyMarkdown,
    actions: row.actionsJson as MacroDto['actions'],
    visibility: row.visibility as 'personal' | 'workspace',
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  }
}

export async function validateWorkflowInput(input: {
  yamlSource?: string | undefined
  definition?: unknown
}) {
  const result = input.yamlSource
    ? parseWorkflowYaml(input.yamlSource)
    : (await import('@subiza/workflows')).validateWorkflowDefinition(input.definition)
  return {
    valid: result.valid,
    definition: result.definition,
    yamlSource: result.definition ? workflowToYaml(result.definition) : null,
    errors: result.errors
  }
}

export async function listWorkflows({ dbClients, workspaceId, userId }: AccessInput) {
  if (!(await hasAccess({ dbClients, workspaceId, userId }, 'agent')))
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .select()
      .from(workflowDefinitions)
      .where(eq(workflowDefinitions.workspaceId, workspaceId))
      .orderBy(desc(workflowDefinitions.createdAt))
  )
  return { ok: true as const, workflows: rows.map(mapWorkflow) }
}

export async function upsertWorkflow({
  dbClients,
  workspaceId,
  userId,
  workflowId,
  input
}: AccessInput & {
  workflowId?: string
  input: {
    name?: string | undefined
    yamlSource?: string | undefined
    definition?: WorkflowDefinition | undefined
    enabled?: boolean | undefined
  }
}) {
  if (!(await hasAccess({ dbClients, workspaceId, userId }, 'admin')))
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  const validated = await validateWorkflowInput({
    yamlSource: input.yamlSource,
    definition: input.definition
  })
  if (!validated.valid || !validated.definition)
    return { ok: false as const, statusCode: 422 as const, error: validated.errors.join('; ') }
  const definition = validated.definition
  const yamlSource = workflowToYaml(definition)
  const now = new Date()
  const row = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    if (workflowId) {
      const existing = await tx
        .select()
        .from(workflowDefinitions)
        .where(
          and(
            eq(workflowDefinitions.workspaceId, workspaceId),
            eq(workflowDefinitions.id, workflowId)
          )
        )
        .limit(1)
      const [updated] = await tx
        .update(workflowDefinitions)
        .set({
          name: input.name ?? definition.name,
          triggerType: definition.trigger,
          yamlSource,
          definitionJson: definition,
          enabled: input.enabled ?? definition.enabled,
          version: (existing[0]?.version ?? 0) + 1,
          updatedAt: now
        })
        .where(
          and(
            eq(workflowDefinitions.workspaceId, workspaceId),
            eq(workflowDefinitions.id, workflowId)
          )
        )
        .returning()
      return updated
    }
    const [created] = await tx
      .insert(workflowDefinitions)
      .values({
        workspaceId,
        name: input.name ?? definition.name,
        triggerType: definition.trigger,
        yamlSource,
        definitionJson: definition,
        enabled: input.enabled ?? definition.enabled,
        createdByUserId: userId,
        createdAt: now,
        updatedAt: now
      })
      .returning()
    return created
  })
  if (!row) return { ok: false as const, statusCode: 404 as const, error: 'Workflow not found' }
  return { ok: true as const, workflow: mapWorkflow(row) }
}

export async function deleteWorkflow({
  dbClients,
  workspaceId,
  userId,
  workflowId
}: AccessInput & { workflowId: string }) {
  if (!(await hasAccess({ dbClients, workspaceId, userId }, 'admin')))
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .delete(workflowDefinitions)
      .where(
        and(
          eq(workflowDefinitions.workspaceId, workspaceId),
          eq(workflowDefinitions.id, workflowId)
        )
      )
      .returning({ id: workflowDefinitions.id })
  )
  if (!rows.length)
    return { ok: false as const, statusCode: 404 as const, error: 'Workflow not found' }
  return { ok: true as const }
}

export async function listWorkflowRuns({ dbClients, workspaceId, userId }: AccessInput) {
  if (!(await hasAccess({ dbClients, workspaceId, userId }, 'agent')))
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .select()
      .from(workflowRuns)
      .where(eq(workflowRuns.workspaceId, workspaceId))
      .orderBy(desc(workflowRuns.createdAt))
      .limit(100)
  )
  return { ok: true as const, runs: rows.map(mapRun) }
}

async function insertSystemTimelineEvent({
  dbClients,
  realtimeHub,
  workspaceId,
  conversationId,
  eventType,
  bodyMarkdown,
  visibility = 'internal',
  channelMeta = {}
}: {
  dbClients: DbClients
  realtimeHub: RealtimeHub | null
  workspaceId: string
  conversationId: string
  eventType: string
  bodyMarkdown: string
  visibility?: 'public' | 'internal'
  channelMeta?: Record<string, unknown>
}) {
  const result = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const seqNum = await allocateWorkspaceSeq({ tx, workspaceId })
    const eventId = generateUuidV7()
    const now = new Date()
    const [event] = await tx
      .insert(timelineEvents)
      .values({
        id: eventId,
        workspaceId,
        conversationId,
        seqNum,
        actorType: 'system',
        actorId: null,
        actorName: 'Subiza Automation',
        eventType,
        visibility,
        bodyMarkdown,
        channelMetaJson: channelMeta,
        createdAt: now
      })
      .returning()
    await tx
      .update(conversations)
      .set({
        lastEventId: eventId,
        lastEventAt: now,
        lastEventPreview: bodyMarkdown.replace(/\s+/g, ' ').slice(0, 140),
        updatedAt: now
      })
      .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, conversationId)))
    const summary = await loadConversationSummary({ tx, workspaceId, conversationId })
    return { event, summary }
  })
  if (realtimeHub && result.event) {
    await realtimeHub.publishTimelineEvent({
      workspaceId,
      event: mapTimelineEventRow(result.event)
    })
    if (result.summary)
      await realtimeHub.publishConversationUpdated({ workspaceId, conversation: result.summary })
  }
}

function normalizeId(entity: 'user' | 'team' | 'channelConnection', value?: string) {
  if (!value) return null
  return safeParsePublicId(entity, value) ?? (/^[0-9a-f-]{36}$/i.test(value) ? value : null)
}

async function executeWorkflowAction({
  dbClients,
  realtimeHub,
  jobQueue,
  keyConfig,
  allowlist,
  workspaceId,
  conversationId,
  action,
  depth = 0
}: {
  dbClients: DbClients
  realtimeHub: RealtimeHub | null
  jobQueue: JobQueue
  keyConfig: KeyRingConfig
  allowlist?: string | undefined
  workspaceId: string
  conversationId: string | null
  action: WorkflowAction
  depth?: number
}): Promise<string> {
  switch (action.type) {
    case 'set_priority':
    case 'set_status': {
      if (!conversationId) throw new Error('Action requires a conversation')
      await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
        await tx
          .update(conversations)
          .set({
            ...(action.type === 'set_priority'
              ? { priority: action.priority }
              : { status: action.status }),
            ...(action.type === 'set_status' && action.status === 'resolved'
              ? { resolvedAt: new Date() }
              : {}),
            updatedAt: new Date()
          })
          .where(
            and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, conversationId))
          )
      })
      return `Updated conversation ${action.type === 'set_priority' ? 'priority' : 'status'}`
    }
    case 'add_tags':
    case 'remove_tags': {
      if (!conversationId) throw new Error('Action requires a conversation')
      await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
        const [conversation] = await tx
          .select()
          .from(conversations)
          .where(
            and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, conversationId))
          )
          .limit(1)
        if (!conversation) throw new Error('Conversation not found')
        const tags = new Set(conversation.tagsText)
        for (const tag of action.tags) action.type === 'add_tags' ? tags.add(tag) : tags.delete(tag)
        await tx
          .update(conversations)
          .set({ tagsText: [...tags].sort(), updatedAt: new Date() })
          .where(eq(conversations.id, conversationId))
      })
      return 'Updated conversation tags'
    }
    case 'assign_agent': {
      if (!conversationId) throw new Error('Action requires a conversation')
      const agentUuid = normalizeId('user', action.agentId)
      const userRow = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
        if (agentUuid) {
          const [row] = await tx.select().from(users).where(eq(users.id, agentUuid)).limit(1)
          return row
        }
        if (action.agentEmail) {
          const [row] = await tx
            .select()
            .from(users)
            .where(eq(users.email, action.agentEmail))
            .limit(1)
          return row
        }
        return null
      })
      if (!userRow) throw new Error('Assignable agent not found')
      await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
        await tx
          .update(conversations)
          .set({ assigneeId: userRow.id, updatedAt: new Date() })
          .where(
            and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, conversationId))
          )
      })
      return `Assigned agent ${userRow.email}`
    }
    case 'assign_team': {
      if (!conversationId) throw new Error('Action requires a conversation')
      const teamUuid = normalizeId('team', action.teamId)
      const teamRow = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
        const rows = await tx.select().from(teams).where(eq(teams.workspaceId, workspaceId))
        return rows.find((row) => row.id === teamUuid || row.slug === action.teamSlug) ?? null
      })
      if (!teamRow) throw new Error('Team not found')
      await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
        await tx
          .update(conversations)
          .set({ teamId: teamRow.id, updatedAt: new Date() })
          .where(
            and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, conversationId))
          )
      })
      return `Assigned team ${teamRow.name}`
    }
    case 'reply_template': {
      if (!conversationId) throw new Error('Action requires a conversation')
      await insertSystemTimelineEvent({
        dbClients,
        realtimeHub,
        workspaceId,
        conversationId,
        eventType: action.visibility === 'public' ? 'message' : 'internal_note',
        bodyMarkdown: action.bodyMarkdown,
        visibility: action.visibility
      })
      return 'Inserted templated reply'
    }
    case 'trigger_ai_agent': {
      if (!conversationId) throw new Error('Action requires a conversation')
      await jobQueue.send(
        aiJobNames.processTurn,
        { workspaceId, conversationId },
        { singletonKey: `ai-turn:${conversationId}` }
      )
      return 'Queued AI agent turn'
    }
    case 'send_webhook': {
      const body = action.bodyTemplate ?? JSON.stringify({ conversationId, workspaceId })
      const result = await safeOutboundFetch(action.url, {
        method: action.method,
        body,
        allowlist,
        timeoutMs: 8000,
        maxBytes: 64 * 1024,
        headers: { 'content-type': 'application/json', ...action.headers }
      })
      if (!result.response.ok)
        throw new Error(`Webhook action returned HTTP ${result.response.status}`)
      return `Webhook action returned HTTP ${result.response.status}`
    }
    case 'invoke_macro': {
      if (depth > 2) throw new Error('Macro invocation depth exceeded')
      if (!conversationId) throw new Error('Action requires a conversation')
      const macro = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
        const rows = await tx.select().from(macros).where(eq(macros.workspaceId, workspaceId))
        return (
          rows.find((row) => row.id === action.macroId || row.shortcut === action.shortcut) ?? null
        )
      })
      if (!macro) throw new Error('Macro not found')
      if (macro.bodyMarkdown) {
        await insertSystemTimelineEvent({
          dbClients,
          realtimeHub,
          workspaceId,
          conversationId,
          eventType: 'message',
          bodyMarkdown: macro.bodyMarkdown,
          visibility: 'public'
        })
      }
      for (const nested of macro.actionsJson as WorkflowAction[]) {
        await executeWorkflowAction({
          dbClients,
          realtimeHub,
          jobQueue,
          keyConfig,
          allowlist,
          workspaceId,
          conversationId,
          action: nested,
          depth: depth + 1
        })
      }
      return `Invoked macro ${macro.title}`
    }
    case 'send_slack_alert': {
      await sendSlackAlert({
        dbClients,
        keyConfig,
        workspaceId,
        channel: action.channel,
        text: action.text
      })
      return 'Sent Slack alert'
    }
    case 'create_issue': {
      if (!conversationId) throw new Error('Action requires a conversation')
      const connectionId = normalizeId('channelConnection', action.connectionId)
      const result = await createEngineeringIssue({
        dbClients,
        keyConfig,
        realtimeHub,
        workspaceId,
        userId: 'system',
        input: {
          provider: action.provider,
          conversationId,
          ...(connectionId ? { connectionId } : {}),
          title: action.title,
          body: action.bodyTemplate ?? ''
        }
      })
      if (!result.ok) throw new Error(result.error)
      return `Created ${action.provider} issue ${result.link.externalId}`
    }
  }
}

export async function executeWorkflowsForEvent({
  dbClients,
  realtimeHub,
  jobQueue,
  keyConfig,
  allowlist,
  workspaceId,
  triggerType,
  conversationId,
  timelineEventId,
  manualMacro
}: {
  dbClients: DbClients
  realtimeHub: RealtimeHub | null
  jobQueue: JobQueue
  keyConfig: KeyRingConfig
  allowlist?: string | undefined
  workspaceId: string
  triggerType: WorkflowTrigger
  conversationId?: string | null | undefined
  timelineEventId?: string | null | undefined
  manualMacro?: string | undefined
}) {
  const workflows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .select()
      .from(workflowDefinitions)
      .where(
        and(
          eq(workflowDefinitions.workspaceId, workspaceId),
          eq(workflowDefinitions.triggerType, triggerType),
          eq(workflowDefinitions.enabled, true)
        )
      )
  )
  if (!workflows.length) return

  const { conversation, event } = await withWorkspace(
    { db: dbClients.appDb, workspaceId },
    async (tx) => {
      const conversationRow = conversationId
        ? (
            await tx
              .select()
              .from(conversations)
              .where(
                and(
                  eq(conversations.workspaceId, workspaceId),
                  eq(conversations.id, conversationId)
                )
              )
              .limit(1)
          )[0]
        : null
      const eventRow = timelineEventId
        ? (
            await tx
              .select()
              .from(timelineEvents)
              .where(
                and(
                  eq(timelineEvents.workspaceId, workspaceId),
                  eq(timelineEvents.id, timelineEventId)
                )
              )
              .limit(1)
          )[0]
        : null
      return { conversation: conversationRow, event: eventRow }
    }
  )

  if (triggerType === 'conversation.created' && conversation) {
    await applyMatchingSlaPolicy({ dbClients, workspaceId, conversationId: conversation.id })
  }

  const context = {
    trigger: { type: triggerType, manualMacro },
    workspace: { id: toPublicId('workspace', workspaceId) },
    conversation: conversation
      ? {
          id: toPublicId('conversation', conversation.id),
          channel: conversation.channel,
          status: conversation.status,
          priority: conversation.priority,
          subject: conversation.subject,
          tags: conversation.tagsText,
          assigneeId: conversation.assigneeId,
          teamId: conversation.teamId,
          metadata: conversation.metadataJson
        }
      : null,
    event: event
      ? {
          id: toPublicId('event', event.id),
          type: event.eventType,
          visibility: event.visibility,
          actorType: event.actorType,
          actorName: event.actorName,
          body: event.bodyMarkdown,
          channelMeta: event.channelMetaJson
        }
      : null
  }

  for (const workflow of workflows) {
    const runId = generateUuidV7()
    const actionResults: WorkflowActionResult[] = []
    let terminalError: string | null = null
    const planned = planWorkflowActions(workflow.definitionJson, context)

    if (!planned.length) {
      actionResults.push({
        actionType: 'workflow',
        status: 'skipped',
        detail: 'No conditions matched'
      })
    } else {
      for (const plannedAction of planned) {
        try {
          const detail = await executeWorkflowAction({
            dbClients,
            realtimeHub,
            jobQueue,
            keyConfig,
            allowlist,
            workspaceId,
            conversationId: conversation?.id ?? null,
            action: plannedAction.action
          })
          actionResults.push({ actionType: plannedAction.action.type, status: 'executed', detail })
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          actionResults.push({
            actionType: plannedAction.action.type,
            status: 'failed',
            error: message
          })
          terminalError ??= message
        }
      }
    }

    const failed = actionResults.some((result) => result.status === 'failed')
    const skipped = actionResults.every((result) => result.status === 'skipped')
    const status = skipped
      ? 'skipped'
      : failed
        ? actionResults.some((result) => result.status === 'executed')
          ? 'partially_failed'
          : 'failed'
        : 'completed'
    await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
      await tx.insert(workflowRuns).values({
        id: runId,
        workspaceId,
        workflowId: workflow.id,
        triggerType,
        conversationId: conversation?.id ?? null,
        timelineEventId: event?.id ?? null,
        status,
        actionResultsJson: actionResults,
        error: terminalError,
        completedAt: new Date()
      })
    })
  }

  if (realtimeHub && conversation) {
    const summary = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
      loadConversationSummary({ tx, workspaceId, conversationId: conversation.id })
    )
    if (summary)
      await realtimeHub.publishConversationUpdated({ workspaceId, conversation: summary })
  }
}

export async function applyMatchingSlaPolicy({
  dbClients,
  workspaceId,
  conversationId
}: {
  dbClients: DbClients
  workspaceId: string
  conversationId: string
}) {
  const { evaluateWorkflowCondition } = await import('@subiza/workflows')
  const loaded = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [conversation] = await tx
      .select()
      .from(conversations)
      .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, conversationId)))
      .limit(1)
    const policies = await tx
      .select()
      .from(slaPolicies)
      .where(and(eq(slaPolicies.workspaceId, workspaceId), eq(slaPolicies.enabled, true)))
    return { conversation, policies }
  })
  if (!loaded.conversation || loaded.conversation.slaPolicyId) return
  const context = {
    conversation: {
      channel: loaded.conversation.channel,
      priority: loaded.conversation.priority,
      status: loaded.conversation.status,
      tags: loaded.conversation.tagsText
    }
  }
  const policy = loaded.policies.find(
    (row) => !row.conditionsJson || evaluateWorkflowCondition(row.conditionsJson as never, context)
  )
  if (!policy) return
  const targets =
    policy.targetsByPriorityJson[
      loaded.conversation.priority as keyof typeof policy.targetsByPriorityJson
    ] ?? policy.targetsByPriorityJson.normal
  const due = calculateSlaDueDates({
    createdAt: loaded.conversation.createdAt,
    firstResponseMinutes: targets.firstResponseMinutes,
    resolutionMinutes: targets.resolutionMinutes,
    businessHours: policy.businessHoursJson
  })
  await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    await tx
      .update(conversations)
      .set({
        slaPolicyId: policy.id,
        firstResponseDueAt: due.firstResponseDueAt,
        resolutionDueAt: due.resolutionDueAt,
        updatedAt: new Date()
      })
      .where(eq(conversations.id, conversationId))
  })
}

export async function scanSlaViolations({
  dbClients,
  realtimeHub,
  workspaceId
}: {
  dbClients: DbClients
  realtimeHub: RealtimeHub | null
  workspaceId: string
}) {
  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const convs = await tx
      .select()
      .from(conversations)
      .where(eq(conversations.workspaceId, workspaceId))
    const policies = await tx
      .select()
      .from(slaPolicies)
      .where(eq(slaPolicies.workspaceId, workspaceId))
    return { convs, policies }
  })
  const now = Date.now()
  for (const conversation of rows.convs) {
    if (
      !conversation.slaPolicyId ||
      conversation.status === 'resolved' ||
      conversation.status === 'archived'
    )
      continue
    const policy = rows.policies.find((row) => row.id === conversation.slaPolicyId)
    if (!policy) continue
    const meta = conversation.metadataJson
    const targets =
      policy.targetsByPriorityJson[
        conversation.priority as keyof typeof policy.targetsByPriorityJson
      ] ?? policy.targetsByPriorityJson.normal
    const warningRatio = policy.warningThreshold / 100

    const firstResponseWarningAt = conversation.firstResponseDueAt
      ? conversation.firstResponseDueAt.getTime() -
        targets.firstResponseMinutes * 60_000 * (1 - warningRatio)
      : null
    const shouldWarn =
      !meta.slaWarningAt &&
      ((!conversation.firstRespondedAt &&
        firstResponseWarningAt &&
        now >= firstResponseWarningAt) ||
        (conversation.resolutionDueAt &&
          now >=
            conversation.resolutionDueAt.getTime() -
              targets.resolutionMinutes * 60_000 * (1 - warningRatio)))
    const breached =
      !meta.slaBreachedAt &&
      ((!conversation.firstRespondedAt &&
        conversation.firstResponseDueAt &&
        now > conversation.firstResponseDueAt.getTime()) ||
        (!conversation.resolvedAt &&
          conversation.resolutionDueAt &&
          now > conversation.resolutionDueAt.getTime()))

    if (shouldWarn || breached) {
      const type = breached ? 'sla_breach' : 'sla_warning'
      await insertSystemTimelineEvent({
        dbClients,
        realtimeHub,
        workspaceId,
        conversationId: conversation.id,
        eventType: type,
        bodyMarkdown: breached
          ? `SLA breached for policy ${policy.name}`
          : `SLA warning for policy ${policy.name}`,
        visibility: 'internal',
        channelMeta: { slaPolicyId: policy.id, warningThreshold: warningRatio }
      })
      await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
        await tx
          .update(conversations)
          .set({
            metadataJson: {
              ...meta,
              ...(shouldWarn ? { slaWarningAt: new Date().toISOString() } : {}),
              ...(breached ? { slaBreachedAt: new Date().toISOString() } : {})
            },
            updatedAt: new Date()
          })
          .where(eq(conversations.id, conversation.id))
      })
    }
  }
}

export async function listSlaPolicies({ dbClients, workspaceId, userId }: AccessInput) {
  if (!(await hasAccess({ dbClients, workspaceId, userId }, 'agent')))
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .select()
      .from(slaPolicies)
      .where(eq(slaPolicies.workspaceId, workspaceId))
      .orderBy(desc(slaPolicies.createdAt))
  )
  return { ok: true as const, policies: rows.map(mapSla) }
}

export async function upsertSlaPolicy({
  dbClients,
  workspaceId,
  userId,
  slaPolicyId,
  input
}: AccessInput & {
  slaPolicyId?: string
  input: Omit<SlaPolicyDto, 'id' | 'workspaceId' | 'createdAt' | 'updatedAt'>
}) {
  if (!(await hasAccess({ dbClients, workspaceId, userId }, 'admin')))
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  const values = {
    name: input.name,
    conditionsJson: input.conditions,
    targetsByPriorityJson: input.targetsByPriority,
    businessHoursJson: input.businessHours,
    warningThreshold: Math.round(input.warningThreshold * 100),
    enabled: input.enabled,
    updatedAt: new Date()
  }
  const row = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    if (slaPolicyId) {
      const [updated] = await tx
        .update(slaPolicies)
        .set(values)
        .where(and(eq(slaPolicies.workspaceId, workspaceId), eq(slaPolicies.id, slaPolicyId)))
        .returning()
      return updated
    }
    const [created] = await tx
      .insert(slaPolicies)
      .values({ workspaceId, ...values })
      .returning()
    return created
  })
  if (!row) return { ok: false as const, statusCode: 404 as const, error: 'SLA policy not found' }
  return { ok: true as const, policy: mapSla(row) }
}

export async function listMacros({ dbClients, workspaceId, userId }: AccessInput) {
  if (!(await hasAccess({ dbClients, workspaceId, userId }, 'agent')))
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .select()
      .from(macros)
      .where(eq(macros.workspaceId, workspaceId))
      .orderBy(desc(macros.createdAt))
  )
  return {
    ok: true as const,
    macros: rows
      .filter((row) => row.visibility === 'workspace' || row.createdByUserId === userId)
      .map(mapMacro)
  }
}

export async function upsertMacro({
  dbClients,
  workspaceId,
  userId,
  macroId,
  input
}: AccessInput & {
  macroId?: string
  input: {
    title: string
    shortcut: string | null
    bodyMarkdown: string
    actions: WorkflowAction[]
    visibility: 'personal' | 'workspace'
  }
}) {
  if (!(await hasAccess({ dbClients, workspaceId, userId }, 'agent')))
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  const values = {
    title: input.title,
    shortcut: input.shortcut,
    bodyMarkdown: input.bodyMarkdown,
    actionsJson: input.actions,
    visibility: input.visibility,
    updatedAt: new Date()
  }
  const row = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    if (macroId) {
      const [updated] = await tx
        .update(macros)
        .set(values)
        .where(and(eq(macros.workspaceId, workspaceId), eq(macros.id, macroId)))
        .returning()
      return updated
    }
    const [created] = await tx
      .insert(macros)
      .values({ workspaceId, createdByUserId: userId, ...values })
      .returning()
    return created
  })
  if (!row) return { ok: false as const, statusCode: 404 as const, error: 'Macro not found' }
  return { ok: true as const, macro: mapMacro(row) }
}

export async function runMacro({
  dbClients,
  realtimeHub,
  jobQueue,
  keyConfig,
  allowlist,
  workspaceId,
  userId,
  macroId,
  conversationId
}: AccessInput & {
  realtimeHub: RealtimeHub | null
  jobQueue: JobQueue
  keyConfig: KeyRingConfig
  allowlist?: string | undefined
  macroId: string
  conversationId: string
}) {
  if (!(await hasAccess({ dbClients, workspaceId, userId }, 'agent')))
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  const macro = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [row] = await tx
      .select()
      .from(macros)
      .where(and(eq(macros.workspaceId, workspaceId), eq(macros.id, macroId)))
      .limit(1)
    return row
  })
  if (!macro || (macro.visibility === 'personal' && macro.createdByUserId !== userId))
    return { ok: false as const, statusCode: 404 as const, error: 'Macro not found' }
  if (macro.bodyMarkdown) {
    await insertSystemTimelineEvent({
      dbClients,
      realtimeHub,
      workspaceId,
      conversationId,
      eventType: 'message',
      bodyMarkdown: macro.bodyMarkdown,
      visibility: 'public',
      channelMeta: { macroId: macro.id }
    })
  }
  for (const action of macro.actionsJson as WorkflowAction[]) {
    await executeWorkflowAction({
      dbClients,
      realtimeHub,
      jobQueue,
      keyConfig,
      allowlist,
      workspaceId,
      conversationId,
      action
    })
  }
  return { ok: true as const }
}

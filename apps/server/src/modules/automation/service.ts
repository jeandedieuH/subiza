import { createHmac } from 'node:crypto'
import { generateWithFallback } from '@subiza/ai'
import { decryptSecret, type KeyRingConfig, safeOutboundFetch } from '@subiza/auth'
import {
  and,
  asc,
  contacts,
  conversations,
  type DbClients,
  desc,
  eq,
  externalThreadLinks,
  macros,
  slaPolicies,
  sql,
  teams,
  timelineEvents,
  users,
  withWorkspace,
  workflowDefinitions,
  workflowRuns,
  workspaceMembers,
  workspaces
} from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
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
  evaluateWorkflowCondition,
  parseWorkflowYaml,
  planWorkflowActions,
  planWorkflowActionsAsync,
  workflowToYaml
} from '@subiza/workflows'
import { z } from 'zod'
import { featureError, workspaceHasFeature } from '../../libs/entitlements'
import type { JobQueue } from '../../libs/job-queue'
import type { RealtimeHub } from '../../libs/realtime-hub'
import type { StorageDriver } from '../../libs/storage'
import { aiJobNames } from '../ai/jobs'
import { loadRuntime } from '../ai/service'
import { dispatchOutboundEmailReply } from '../channels/service'
import { allocateWorkspaceSeq } from '../conversations/sequence'
import { loadConversationSummary, mapTimelineEventRow } from '../conversations/service'
import { createEngineeringIssue, sendSlackAlert } from '../integrations/service'
import { dispatchAgentNotification } from '../notifications/service'
import { requireWorkspaceAccess } from '../workspaces/service'
import { assignConversationByPolicy } from './inbox-operations-service'
import { applyMatchingSlaPolicy, recalculateSlaForConversation } from './sla-service'

export { applyMatchingSlaPolicy, recalculateSlaForConversation }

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
      resource: 'workflows'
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

function mapRun(
  row: typeof workflowRuns.$inferSelect,
  workflowName?: string | null
): WorkflowRunDto {
  return {
    id: row.id,
    workspaceId: toPublicId('workspace', row.workspaceId),
    workflowId: toPublicId('workflow', row.workflowId),
    workflowName: workflowName ?? null,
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

type EntitlementEnv = Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE' | 'ADMIN_ALLOWLIST_EMAILS'>

async function workflowFeatureDenied({
  dbClients,
  workspaceId,
  env
}: {
  dbClients: DbClients
  workspaceId: string
  env: EntitlementEnv
}) {
  const allowed = await workspaceHasFeature({ dbClients, workspaceId, env, feature: 'workflows' })
  return allowed
    ? null
    : { ok: false as const, statusCode: 403 as const, error: featureError('workflows') }
}

function actionUsesTeamRouting(action: WorkflowAction): boolean {
  return (
    action.type === 'assign_team' &&
    (action.strategy === 'round_robin' || action.strategy === 'load_balanced')
  )
}

function workflowDefinitionUsesTeamRouting(definition: WorkflowDefinition): boolean {
  return (
    definition.actions.some(actionUsesTeamRouting) ||
    definition.branches.some((branch) => branch.actions.some(actionUsesTeamRouting))
  )
}

async function teamRoutingFeatureDenied({
  dbClients,
  workspaceId,
  env
}: {
  dbClients: DbClients
  workspaceId: string
  env: EntitlementEnv
}) {
  const allowed = await workspaceHasFeature({ dbClients, workspaceId, env, feature: 'teamRouting' })
  return allowed
    ? null
    : { ok: false as const, statusCode: 403 as const, error: featureError('teamRouting') }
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

/**
 * Dry-runs a workflow definition against a sample context without persisting runs
 * or triggering side effects, so admins can verify conditions and branches before saving.
 */
export async function simulateWorkflowInput(input: {
  yamlSource?: string | undefined
  definition?: unknown
  context: Record<string, unknown>
}) {
  const validated = await validateWorkflowInput({
    yamlSource: input.yamlSource,
    definition: input.definition
  })
  if (!validated.valid || !validated.definition) {
    return {
      valid: false,
      errors: validated.errors,
      entryConditionMatched: false,
      matchedBranches: [] as string[],
      plannedActions: []
    }
  }
  const definition = validated.definition
  const entryConditionMatched = evaluateWorkflowCondition(definition.conditions, input.context)
  const matchedBranches = entryConditionMatched
    ? definition.branches
        .filter((branch) => evaluateWorkflowCondition(branch.conditions, input.context))
        .map((branch) => branch.name)
    : []
  const plannedActions = planWorkflowActions(definition, input.context)
  return {
    valid: true,
    errors: [] as string[],
    entryConditionMatched,
    matchedBranches,
    plannedActions
  }
}

export async function listWorkflows({
  dbClients,
  workspaceId,
  userId,
  env
}: AccessInput & { env: EntitlementEnv }) {
  const denied = await workflowFeatureDenied({ dbClients, workspaceId, env })
  if (denied) return denied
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
  env,
  workflowId,
  input
}: AccessInput & {
  env: EntitlementEnv
  workflowId?: string
  input: {
    name?: string | undefined
    yamlSource?: string | undefined
    definition?: WorkflowDefinition | undefined
    enabled?: boolean | undefined
  }
}) {
  const denied = await workflowFeatureDenied({ dbClients, workspaceId, env })
  if (denied) return denied
  if (!(await hasAccess({ dbClients, workspaceId, userId }, 'admin')))
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  const validated = await validateWorkflowInput({
    yamlSource: input.yamlSource,
    definition: input.definition
  })
  if (!validated.valid || !validated.definition)
    return { ok: false as const, statusCode: 422 as const, error: validated.errors.join('; ') }
  const definition: WorkflowDefinition = {
    ...validated.definition,
    ...(input.name !== undefined ? { name: input.name } : {}),
    ...(input.enabled !== undefined ? { enabled: input.enabled } : {})
  }
  if (workflowDefinitionUsesTeamRouting(definition)) {
    const denied = await teamRoutingFeatureDenied({ dbClients, workspaceId, env })
    if (denied) return denied
  }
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
          name: definition.name,
          triggerType: definition.trigger,
          yamlSource,
          definitionJson: definition,
          enabled: definition.enabled,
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
        name: definition.name,
        triggerType: definition.trigger,
        yamlSource,
        definitionJson: definition,
        enabled: definition.enabled,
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
  workflowId,
  env
}: AccessInput & { workflowId: string; env: EntitlementEnv }) {
  const denied = await workflowFeatureDenied({ dbClients, workspaceId, env })
  if (denied) return denied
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

export async function listWorkflowRuns({
  dbClients,
  workspaceId,
  userId,
  env
}: AccessInput & { env: EntitlementEnv }) {
  const denied = await workflowFeatureDenied({ dbClients, workspaceId, env })
  if (denied) return denied
  if (!(await hasAccess({ dbClients, workspaceId, userId }, 'agent')))
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .select({
        run: workflowRuns,
        workflowName: workflowDefinitions.name
      })
      .from(workflowRuns)
      .leftJoin(workflowDefinitions, eq(workflowRuns.workflowId, workflowDefinitions.id))
      .where(eq(workflowRuns.workspaceId, workspaceId))
      .orderBy(desc(workflowRuns.createdAt))
      .limit(100)
  )
  return { ok: true as const, runs: rows.map((row) => mapRun(row.run, row.workflowName)) }
}

const FORBIDDEN_TEMPLATE_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

function resolveSafeTemplateValue(context: Record<string, unknown>, path: string): string {
  let current: unknown = context
  for (const part of path.split('.')) {
    if (
      !part ||
      FORBIDDEN_TEMPLATE_KEYS.has(part) ||
      !current ||
      typeof current !== 'object' ||
      !Object.hasOwn(current, part)
    ) {
      return ''
    }
    current = (current as Record<string, unknown>)[part]
  }
  if (current === null || current === undefined) return ''
  if (typeof current === 'object') return JSON.stringify(current)
  return String(current)
}

function interpolateTemplate(
  template: string,
  context: Record<string, unknown>,
  asJsonValues = false
): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g, (_, path: string) => {
    const resolved = resolveSafeTemplateValue(context, path)
    if (!asJsonValues) return resolved
    const jsonEncoded = JSON.stringify(resolved)
    return jsonEncoded.slice(1, -1)
  })
}

async function insertSystemTimelineEvent({
  dbClients,
  realtimeHub,
  workspaceId,
  conversationId,
  eventType,
  bodyMarkdown,
  visibility = 'internal',
  channelMeta = {},
  depth = 0,
  workflowOrigin = true,
  actorType = 'system',
  actorId = null,
  actorName = 'Subiza Automation',
  markAgentReply = false
}: {
  dbClients: DbClients
  realtimeHub: RealtimeHub | null
  workspaceId: string
  conversationId: string
  eventType: string
  bodyMarkdown: string
  visibility?: 'public' | 'internal'
  channelMeta?: Record<string, unknown>
  depth?: number
  workflowOrigin?: boolean
  actorType?: 'system' | 'agent'
  actorId?: string | null
  actorName?: string
  markAgentReply?: boolean
}) {
  const result = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [existingConv] = await tx
      .select({ firstRespondedAt: conversations.firstRespondedAt })
      .from(conversations)
      .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, conversationId)))
      .limit(1)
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
        actorType,
        actorId,
        actorName,
        eventType,
        visibility,
        bodyMarkdown,
        channelMetaJson: {
          ...channelMeta,
          workflowOrigin,
          workflowDepth: depth + 1
        },
        createdAt: now
      })
      .returning()
    const isPublic = visibility === 'public'
    await tx
      .update(conversations)
      .set({
        lastEventId: eventId,
        lastEventAt: now,
        // Never overwrite inbox message preview with internal SLA alerts or system notes.
        ...(isPublic ? { lastEventPreview: bodyMarkdown.replace(/\s+/g, ' ').slice(0, 140) } : {}),
        ...(isPublic && markAgentReply
          ? {
              lastAgentMessageAt: now,
              ...(!existingConv?.firstRespondedAt ? { firstRespondedAt: now } : {})
            }
          : {}),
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
  env,
  storageDriver,
  allowlist,
  workspaceId,
  conversationId,
  action,
  context = {},
  depth = 0
}: {
  dbClients: DbClients
  realtimeHub: RealtimeHub | null
  jobQueue: JobQueue
  keyConfig: KeyRingConfig
  env?: AppEnv | undefined
  storageDriver?: StorageDriver | undefined
  allowlist?: string | undefined
  workspaceId: string
  conversationId: string | null
  action: WorkflowAction
  context?: Record<string, unknown>
  depth?: number
}): Promise<string> {
  switch (action.type) {
    case 'set_priority':
    case 'set_status': {
      if (!conversationId) throw new Error('Action requires a conversation')
      const now = new Date()
      await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
        await tx
          .update(conversations)
          .set({
            ...(action.type === 'set_priority'
              ? { priority: action.priority }
              : {
                  status: action.status,
                  resolvedAt: action.status === 'resolved' ? now : null,
                  snoozedUntil:
                    action.status === 'snoozed'
                      ? new Date(now.getTime() + (action.snoozeMinutes ?? 60) * 60_000)
                      : null
                }),
            updatedAt: now
          })
          .where(
            and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, conversationId))
          )
      })
      if (action.type === 'set_priority') {
        await recalculateSlaForConversation({ dbClients, workspaceId, conversationId })
      }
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
          const [row] = await tx
            .select({ id: users.id, email: users.email })
            .from(users)
            .innerJoin(
              workspaceMembers,
              and(
                eq(workspaceMembers.userId, users.id),
                eq(workspaceMembers.workspaceId, workspaceId)
              )
            )
            .where(eq(users.id, agentUuid))
            .limit(1)
          return row ?? null
        }
        if (action.agentEmail) {
          const [row] = await tx
            .select({ id: users.id, email: users.email })
            .from(users)
            .innerJoin(
              workspaceMembers,
              and(
                eq(workspaceMembers.userId, users.id),
                eq(workspaceMembers.workspaceId, workspaceId)
              )
            )
            .where(eq(users.email, action.agentEmail))
            .limit(1)
          return row ?? null
        }
        return null
      })
      if (!userRow) throw new Error('Assignable workspace member not found')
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
      const routed = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
        const rows = await tx.select().from(teams).where(eq(teams.workspaceId, workspaceId))
        const teamRow =
          rows.find((row) => row.id === teamUuid || row.slug === action.teamSlug) ?? null
        if (!teamRow) return null

        await tx
          .update(conversations)
          .set({
            teamId: teamRow.id,
            updatedAt: new Date()
          })
          .where(
            and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, conversationId))
          )
        return { teamId: teamRow.id, teamName: teamRow.name, routingMode: teamRow.routingMode }
      })
      if (!routed) throw new Error('Team not found')

      const canAutoRoute = env
        ? await workspaceHasFeature({ dbClients, workspaceId, env, feature: 'teamRouting' })
        : true
      if (!canAutoRoute) {
        return `Assigned team ${routed.teamName} (manual queue)`
      }

      // Unified Assignment Policy v2 + team.routingMode fallback with FOR UPDATE row locking.
      const overrideMode =
        action.strategy === 'round_robin'
          ? 'round_robin'
          : action.strategy === 'load_balanced'
            ? 'balanced'
            : undefined
      const policyResult = await assignConversationByPolicy({
        dbClients,
        realtimeHub,
        env,
        workspaceId,
        conversationId,
        targetType: 'team',
        targetId: routed.teamId,
        ...(overrideMode ? { overrideDistributionMode: overrideMode } : {})
      })
      if (policyResult.assignedUserId) {
        return `Assigned team ${routed.teamName} (auto-routed)`
      }
      return `Assigned team ${routed.teamName}`
    }
    case 'reply_template': {
      if (!conversationId) throw new Error('Action requires a conversation')
      const renderedBody = interpolateTemplate(action.bodyMarkdown, context, false)
      await insertSystemTimelineEvent({
        dbClients,
        realtimeHub,
        workspaceId,
        conversationId,
        eventType: action.visibility === 'public' ? 'message' : 'internal_note',
        bodyMarkdown: renderedBody,
        visibility: action.visibility,
        depth
      })
      if (action.visibility === 'public' && storageDriver) {
        try {
          const emailCtx = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
            const [row] = await tx
              .select({
                channel: conversations.channel,
                subject: conversations.subject,
                contactEmail: contacts.primaryEmail,
                contactName: contacts.name
              })
              .from(conversations)
              .innerJoin(contacts, eq(conversations.contactId, contacts.id))
              .where(
                and(
                  eq(conversations.workspaceId, workspaceId),
                  eq(conversations.id, conversationId)
                )
              )
              .limit(1)
            return row ?? null
          })
          if (emailCtx?.channel === 'email') {
            await dispatchOutboundEmailReply({
              dbClients,
              keyConfig,
              storageDriver,
              env,
              workspaceId,
              conversationId,
              contactEmail: emailCtx.contactEmail,
              contactName: emailCtx.contactName,
              agentName: 'Subiza Automation',
              subject: emailCtx.subject ?? 'Support Reply',
              bodyMarkdown: renderedBody,
              attachmentRows: []
            })
          }
        } catch {
          // Best-effort outbound email delivery inside workflow reply_template.
        }
      }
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
      const body = action.bodyTemplate
        ? interpolateTemplate(action.bodyTemplate, context, true)
        : JSON.stringify({ conversationId, workspaceId, ...context })
      const timestamp = String(Math.floor(Date.now() / 1000))
      const [ws] = await dbClients.adminDb
        .select({ hmacSecretEncrypted: workspaces.hmacSecretEncrypted })
        .from(workspaces)
        .where(eq(workspaces.id, workspaceId))
        .limit(1)
      let signatureHeader: string | undefined
      if (ws?.hmacSecretEncrypted) {
        try {
          const secret = decryptSecret({
            ciphertext: ws.hmacSecretEncrypted,
            workspaceId,
            keyConfig
          })
          const sig = createHmac('sha256', secret)
            .update(`${timestamp}.${body}`, 'utf8')
            .digest('hex')
          signatureHeader = `sha256=${sig}`
        } catch {
          // Leave unsigned only if workspace HMAC secret could not be decrypted.
        }
      }
      const result = await safeOutboundFetch(action.url, {
        method: action.method,
        body,
        allowlist,
        timeoutMs: 8000,
        maxBytes: 64 * 1024,
        headers: {
          'content-type': 'application/json',
          'x-subiza-timestamp': timestamp,
          ...(signatureHeader ? { 'x-subiza-signature': signatureHeader } : {}),
          ...action.headers
        }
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
      if (macro.bodyMarkdown.trim()) {
        const renderedBody = interpolateTemplate(macro.bodyMarkdown, context, false)
        await insertSystemTimelineEvent({
          dbClients,
          realtimeHub,
          workspaceId,
          conversationId,
          eventType: 'message',
          bodyMarkdown: renderedBody,
          visibility: 'public',
          channelMeta: { macroId: macro.id },
          depth
        })
        if (storageDriver) {
          try {
            const emailCtx = await withWorkspace(
              { db: dbClients.appDb, workspaceId },
              async (tx) => {
                const [row] = await tx
                  .select({
                    channel: conversations.channel,
                    subject: conversations.subject,
                    contactEmail: contacts.primaryEmail,
                    contactName: contacts.name
                  })
                  .from(conversations)
                  .innerJoin(contacts, eq(conversations.contactId, contacts.id))
                  .where(
                    and(
                      eq(conversations.workspaceId, workspaceId),
                      eq(conversations.id, conversationId)
                    )
                  )
                  .limit(1)
                return row ?? null
              }
            )
            if (emailCtx?.channel === 'email') {
              await dispatchOutboundEmailReply({
                dbClients,
                keyConfig,
                storageDriver,
                env,
                workspaceId,
                conversationId,
                contactEmail: emailCtx.contactEmail,
                contactName: emailCtx.contactName,
                agentName: 'Subiza Automation',
                subject: emailCtx.subject ?? 'Support Reply',
                bodyMarkdown: renderedBody,
                attachmentRows: []
              })
            }
          } catch {
            // Best-effort outbound email delivery inside macro invocation.
          }
        }
      }
      for (const nested of macro.actionsJson as WorkflowAction[]) {
        await executeWorkflowAction({
          dbClients,
          realtimeHub,
          jobQueue,
          keyConfig,
          env,
          storageDriver,
          allowlist,
          workspaceId,
          conversationId,
          action: nested,
          context,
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
        channel: interpolateTemplate(action.channel, context, false),
        text: interpolateTemplate(action.text, context, false)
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
          title: interpolateTemplate(action.title, context, false),
          body: action.bodyTemplate ? interpolateTemplate(action.bodyTemplate, context, false) : ''
        }
      })
      if (!result.ok) throw new Error(result.error)
      return `Created ${action.provider} issue ${result.link.externalId}`
    }
  }
}

async function maybeAutoRouteNewConversation({
  dbClients,
  realtimeHub,
  env,
  workspaceId,
  conversationId
}: {
  dbClients: DbClients
  realtimeHub: RealtimeHub | null
  env?: AppEnv | undefined
  workspaceId: string
  conversationId: string
}) {
  if (
    env &&
    !(await workspaceHasFeature({ dbClients, workspaceId, env, feature: 'teamRouting' }))
  ) {
    return
  }
  const convInfo = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [conv] = await tx
      .select({
        id: conversations.id,
        status: conversations.status,
        assigneeId: conversations.assigneeId,
        teamId: conversations.teamId,
        metadataJson: conversations.metadataJson
      })
      .from(conversations)
      .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, conversationId)))
      .limit(1)
    if (!conv || conv.status !== 'open' || conv.assigneeId) return null
    if (conv.teamId) return { targetType: 'team' as const, targetId: conv.teamId }

    const metaConnId =
      typeof (conv.metadataJson as { channelConnectionId?: unknown } | null)
        ?.channelConnectionId === 'string'
        ? (conv.metadataJson as { channelConnectionId: string }).channelConnectionId
        : null
    if (metaConnId) return { targetType: 'channel' as const, targetId: metaConnId }

    const [link] = await tx
      .select({ metaJson: externalThreadLinks.metaJson })
      .from(externalThreadLinks)
      .where(
        and(
          eq(externalThreadLinks.workspaceId, workspaceId),
          eq(externalThreadLinks.conversationId, conversationId)
        )
      )
      .orderBy(desc(externalThreadLinks.createdAt))
      .limit(1)
    const rawLinkConnId = (link?.metaJson as { connectionId?: unknown } | null | undefined)
      ?.connectionId
    const linkConnId = typeof rawLinkConnId === 'string' ? rawLinkConnId : null
    if (linkConnId) return { targetType: 'channel' as const, targetId: linkConnId }
    return { targetType: 'workspace' as const, targetId: workspaceId }
  })
  if (!convInfo) return
  await assignConversationByPolicy({
    dbClients,
    realtimeHub,
    env,
    workspaceId,
    conversationId,
    targetType: convInfo.targetType,
    targetId: convInfo.targetId
  })
}

export async function executeWorkflowsForEvent({
  dbClients,
  realtimeHub,
  jobQueue,
  keyConfig,
  env,
  storageDriver,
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
  env?: AppEnv | undefined
  storageDriver?: StorageDriver | undefined
  allowlist?: string | undefined
  workspaceId: string
  triggerType: WorkflowTrigger
  conversationId?: string | null | undefined
  timelineEventId?: string | null | undefined
  manualMacro?: string | undefined
}) {
  // Always apply matching SLA policies on new conversations even if workflows are disabled/missing.
  if (triggerType === 'conversation.created' && conversationId) {
    await applyMatchingSlaPolicy({ dbClients, workspaceId, conversationId })
  }

  const canWorkflows = env
    ? await workspaceHasFeature({ dbClients, workspaceId, env, feature: 'workflows' })
    : true

  const workflows = canWorkflows
    ? await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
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
          .orderBy(asc(workflowDefinitions.createdAt))
      )
    : []

  if (!workflows.length) {
    if (triggerType === 'conversation.created' && conversationId) {
      await maybeAutoRouteNewConversation({
        dbClients,
        realtimeHub,
        env,
        workspaceId,
        conversationId
      })
    }
    return
  }

  const { conversation, event, contact } = await withWorkspace(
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
      const contactRow = conversationRow?.contactId
        ? (
            await tx
              .select()
              .from(contacts)
              .where(
                and(
                  eq(contacts.workspaceId, workspaceId),
                  eq(contacts.id, conversationRow.contactId)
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
      return { conversation: conversationRow, event: eventRow, contact: contactRow }
    }
  )

  const interactivePayload = event?.interactivePayloadJson as
    | { kind?: unknown; formId?: unknown; values?: unknown }
    | undefined
  const formValues =
    interactivePayload?.values &&
    typeof interactivePayload.values === 'object' &&
    !Array.isArray(interactivePayload.values)
      ? interactivePayload.values
      : {}
  const form =
    interactivePayload?.kind === 'form_submission' && typeof interactivePayload.formId === 'string'
      ? { id: interactivePayload.formId, values: formValues }
      : null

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
    contact: contact
      ? {
          id: toPublicId('contact', contact.id),
          name: contact.name,
          email: contact.primaryEmail,
          phone: contact.phone,
          locale: contact.locale,
          timezone: contact.timezone,
          attributes: contact.attributesJson
        }
      : null,
    ai: event?.channelMetaJson ?? {},
    form,
    event: event
      ? {
          id: toPublicId('event', event.id),
          type: event.eventType,
          visibility: event.visibility,
          actorType: event.actorType,
          actorName: event.actorName,
          body: event.bodyMarkdown,
          channelMeta: event.channelMetaJson,
          interactivePayload: event.interactivePayloadJson
        }
      : null
  }

  const aiDetectsCache = new Map<string, boolean>()
  const aiDetectSchema = z.object({ detected: z.boolean() })
  const evaluateAiDetects = async ({
    text,
    predicate
  }: {
    field: string
    text: string
    predicate: string
  }): Promise<boolean> => {
    const runtime = await loadRuntime({
      dbClients,
      keyConfig,
      env: env ?? {
        SUBIZA_DEPLOYMENT_MODE: 'self-hosted',
        AI_GATEWAY_API_KEY: '',
        ADMIN_ALLOWLIST_EMAILS: ''
      },
      workspaceId
    })
    if (!runtime || runtime.resolved.blockedReason || runtime.agent.autonomyMode === 'off') {
      return false
    }
    try {
      const candidates = runtime.resolved.slotOverrides?.router?.candidateModelRefs ?? [
        runtime.agent.routerModel
      ]
      const res = await generateWithFallback({
        workspaceAiConfig: runtime.workspaceAiConfig,
        candidateModelRefs: candidates,
        schema: aiDetectSchema,
        schemaName: 'workflow_ai_detects',
        system:
          'Determine if the provided support text matches the condition predicate. Return detected=true or detected=false.',
        prompt: `<predicate>${predicate}</predicate>\n<text>${text.slice(0, 8000)}</text>`,
        temperature: 0,
        maxOutputTokens: 60,
        pricingOverrides: runtime.resolved.pricingOverrides,
        billingSource: runtime.resolved.billingSource,
        ssrfAllowlist: allowlist ?? env?.SUBIZA_SSRF_ALLOWLIST
      })
      return res.object.detected
    } catch {
      return false
    }
  }

  for (const workflow of workflows) {
    const runId = generateUuidV7()
    const actionResults: WorkflowActionResult[] = []
    let terminalError: string | null = null
    const planned = await planWorkflowActionsAsync(workflow.definitionJson, context, {
      evaluateAiDetects,
      cache: aiDetectsCache
    })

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
            env,
            storageDriver,
            allowlist,
            workspaceId,
            conversationId: conversation?.id ?? null,
            action: plannedAction.action,
            context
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

  if (triggerType === 'conversation.created' && conversation?.id) {
    await maybeAutoRouteNewConversation({
      dbClients,
      realtimeHub,
      env,
      workspaceId,
      conversationId: conversation.id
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

export async function scanSlaViolations({
  dbClients,
  realtimeHub,
  workspaceId,
  env
}: {
  dbClients: DbClients
  realtimeHub: RealtimeHub | null
  workspaceId: string
  env: EntitlementEnv
}) {
  if (!(await workspaceHasFeature({ dbClients, workspaceId, env, feature: 'workflows' }))) return
  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const convs = await tx
      .select()
      .from(conversations)
      .where(
        and(
          eq(conversations.workspaceId, workspaceId),
          sql`${conversations.slaPolicyId} IS NOT NULL`,
          sql`${conversations.status} NOT IN ('resolved', 'archived')`,
          sql`((${conversations.firstRespondedAt} IS NULL AND ${conversations.firstResponseDueAt} IS NOT NULL) OR (${conversations.resolvedAt} IS NULL AND ${conversations.resolutionDueAt} IS NOT NULL))`
        )
      )
      .limit(500)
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

    // Evaluate first-response and resolution targets independently so a first-response
    // alert never silences a subsequent resolution warning or breach.
    const frtBreached = Boolean(
      !meta.slaFirstResponseBreachedAt &&
        !conversation.firstRespondedAt &&
        conversation.firstResponseDueAt &&
        now > conversation.firstResponseDueAt.getTime()
    )
    const frtWarned = Boolean(
      !frtBreached &&
        !meta.slaFirstResponseWarningAt &&
        !meta.slaFirstResponseBreachedAt &&
        !conversation.firstRespondedAt &&
        conversation.firstResponseDueAt &&
        now >=
          conversation.firstResponseDueAt.getTime() -
            targets.firstResponseMinutes * 60_000 * (1 - warningRatio)
    )
    const resBreached = Boolean(
      !meta.slaResolutionBreachedAt &&
        !conversation.resolvedAt &&
        conversation.resolutionDueAt &&
        now > conversation.resolutionDueAt.getTime()
    )
    const resWarned = Boolean(
      !resBreached &&
        !meta.slaResolutionWarningAt &&
        !meta.slaResolutionBreachedAt &&
        !conversation.resolvedAt &&
        conversation.resolutionDueAt &&
        now >=
          conversation.resolutionDueAt.getTime() -
            targets.resolutionMinutes * 60_000 * (1 - warningRatio)
    )

    const alerts: Array<{
      kind: 'sla_breach' | 'sla_warning'
      target: 'first_response' | 'resolution'
      label: string
    }> = []
    if (frtBreached)
      alerts.push({ kind: 'sla_breach', target: 'first_response', label: 'First response' })
    else if (frtWarned)
      alerts.push({ kind: 'sla_warning', target: 'first_response', label: 'First response' })
    if (resBreached) alerts.push({ kind: 'sla_breach', target: 'resolution', label: 'Resolution' })
    else if (resWarned)
      alerts.push({ kind: 'sla_warning', target: 'resolution', label: 'Resolution' })

    if (alerts.length === 0) continue

    const nowIso = new Date().toISOString()
    const nextMeta: Record<string, unknown> = {
      ...meta,
      ...(frtWarned || frtBreached
        ? { slaFirstResponseWarningAt: meta.slaFirstResponseWarningAt ?? nowIso }
        : {}),
      ...(frtBreached ? { slaFirstResponseBreachedAt: nowIso } : {}),
      ...(resWarned || resBreached
        ? { slaResolutionWarningAt: meta.slaResolutionWarningAt ?? nowIso }
        : {}),
      ...(resBreached ? { slaResolutionBreachedAt: nowIso } : {}),
      ...(frtWarned || resWarned || frtBreached || resBreached
        ? { slaWarningAt: meta.slaWarningAt ?? nowIso }
        : {}),
      ...(frtBreached || resBreached ? { slaBreachedAt: meta.slaBreachedAt ?? nowIso } : {})
    }

    await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
      await tx
        .update(conversations)
        .set({ metadataJson: nextMeta, updatedAt: new Date() })
        .where(eq(conversations.id, conversation.id))
    })

    for (const alert of alerts) {
      const isBreach = alert.kind === 'sla_breach'
      await insertSystemTimelineEvent({
        dbClients,
        realtimeHub,
        workspaceId,
        conversationId: conversation.id,
        eventType: alert.kind,
        bodyMarkdown: isBreach
          ? `${alert.label} SLA breached for policy ${policy.name}`
          : `${alert.label} SLA warning for policy ${policy.name}`,
        visibility: 'internal',
        channelMeta: {
          slaPolicyId: policy.id,
          slaTarget: alert.target,
          warningThreshold: warningRatio
        },
        workflowOrigin: false
      })
      if (conversation.assigneeId) {
        await dispatchAgentNotification({
          dbClients,
          realtimeHub,
          workspaceId,
          userId: conversation.assigneeId,
          conversationId: conversation.id,
          kind: alert.kind,
          title: isBreach
            ? `${alert.label} SLA breached (${policy.name})`
            : `${alert.label} SLA warning (${policy.name})`,
          bodyPreview: conversation.subject ?? 'Check SLA targets on this conversation'
        })
      }
    }
  }
}

export async function listSlaPolicies({
  dbClients,
  workspaceId,
  userId,
  env
}: AccessInput & { env: EntitlementEnv }) {
  const denied = await workflowFeatureDenied({ dbClients, workspaceId, env })
  if (denied) return denied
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
  env,
  slaPolicyId,
  input
}: AccessInput & {
  env: EntitlementEnv
  slaPolicyId?: string
  input: Omit<SlaPolicyDto, 'id' | 'workspaceId' | 'createdAt' | 'updatedAt'>
}) {
  const denied = await workflowFeatureDenied({ dbClients, workspaceId, env })
  if (denied) return denied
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

export async function deleteSlaPolicy({
  dbClients,
  workspaceId,
  userId,
  slaPolicyId,
  env
}: AccessInput & { slaPolicyId: string; env: EntitlementEnv }) {
  const denied = await workflowFeatureDenied({ dbClients, workspaceId, env })
  if (denied) return denied
  if (!(await hasAccess({ dbClients, workspaceId, userId }, 'admin')))
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  const deleted = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const rows = await tx
      .delete(slaPolicies)
      .where(and(eq(slaPolicies.workspaceId, workspaceId), eq(slaPolicies.id, slaPolicyId)))
      .returning({ id: slaPolicies.id })
    if (rows.length > 0) {
      await tx
        .update(conversations)
        .set({ slaPolicyId: null, updatedAt: new Date() })
        .where(
          and(
            eq(conversations.workspaceId, workspaceId),
            eq(conversations.slaPolicyId, slaPolicyId)
          )
        )
    }
    return rows
  })
  if (!deleted.length)
    return { ok: false as const, statusCode: 404 as const, error: 'SLA policy not found' }
  return { ok: true as const }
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
  env,
  macroId,
  input
}: AccessInput & {
  env: EntitlementEnv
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
  if (input.actions.some(actionUsesTeamRouting)) {
    const denied = await teamRoutingFeatureDenied({ dbClients, workspaceId, env })
    if (denied) return denied
  }
  const values = {
    title: input.title,
    shortcut: input.shortcut,
    bodyMarkdown: input.bodyMarkdown,
    actionsJson: input.actions,
    visibility: input.visibility,
    updatedAt: new Date()
  }
  if (macroId) {
    const existing = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
      const [found] = await tx
        .select()
        .from(macros)
        .where(and(eq(macros.workspaceId, workspaceId), eq(macros.id, macroId)))
        .limit(1)
      return found ?? null
    })
    if (!existing) return { ok: false as const, statusCode: 404 as const, error: 'Macro not found' }
    if (existing.visibility === 'personal' && existing.createdByUserId !== userId) {
      return {
        ok: false as const,
        statusCode: 403 as const,
        error: 'Cannot modify another user’s personal macro'
      }
    }
  }
  let row: typeof macros.$inferSelect | undefined
  try {
    row = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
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
  } catch (error) {
    const pgCode =
      (error as { code?: string; cause?: { code?: string } } | null)?.code ??
      (error as { cause?: { code?: string } } | null)?.cause?.code
    if (pgCode === '23505') {
      return {
        ok: false as const,
        statusCode: 409 as const,
        error: 'A macro with this shortcut already exists in this workspace.'
      }
    }
    throw error
  }
  if (!row) return { ok: false as const, statusCode: 404 as const, error: 'Macro not found' }
  return { ok: true as const, macro: mapMacro(row) }
}

export async function deleteMacro({
  dbClients,
  workspaceId,
  userId,
  macroId
}: AccessInput & { macroId: string }) {
  if (!(await hasAccess({ dbClients, workspaceId, userId }, 'agent')))
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  const outcome = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [existing] = await tx
      .select()
      .from(macros)
      .where(and(eq(macros.workspaceId, workspaceId), eq(macros.id, macroId)))
      .limit(1)
    if (!existing) return { kind: 'not_found' as const }
    if (existing.visibility === 'personal' && existing.createdByUserId !== userId) {
      return { kind: 'forbidden' as const }
    }
    await tx.delete(macros).where(and(eq(macros.workspaceId, workspaceId), eq(macros.id, macroId)))
    return { kind: 'ok' as const }
  })
  if (outcome.kind === 'forbidden') {
    return {
      ok: false as const,
      statusCode: 403 as const,
      error: 'Cannot delete another user’s personal macro'
    }
  }
  if (outcome.kind === 'not_found') {
    return { ok: false as const, statusCode: 404 as const, error: 'Macro not found' }
  }
  return { ok: true as const }
}

export async function runMacro({
  dbClients,
  realtimeHub,
  jobQueue,
  keyConfig,
  env,
  storageDriver,
  allowlist,
  workspaceId,
  userId,
  macroId,
  conversationId
}: AccessInput & {
  realtimeHub: RealtimeHub | null
  jobQueue: JobQueue
  keyConfig: KeyRingConfig
  env?: AppEnv | undefined
  storageDriver?: StorageDriver | undefined
  allowlist?: string | undefined
  macroId: string
  conversationId: string
}) {
  if (!(await hasAccess({ dbClients, workspaceId, userId }, 'agent')))
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }

  const loaded = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [macroRow] = await tx
      .select()
      .from(macros)
      .where(and(eq(macros.workspaceId, workspaceId), eq(macros.id, macroId)))
      .limit(1)
    const [convRow] = await tx
      .select()
      .from(conversations)
      .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, conversationId)))
      .limit(1)
    const contactRow = convRow?.contactId
      ? (
          await tx
            .select()
            .from(contacts)
            .where(and(eq(contacts.workspaceId, workspaceId), eq(contacts.id, convRow.contactId)))
            .limit(1)
        )[0]
      : null
    const [agentRow] = await tx
      .select({ id: users.id, name: users.name, email: users.email })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1)
    const [wsRow] = await tx
      .select({ name: workspaces.name })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .limit(1)
    return {
      macro: macroRow,
      conversation: convRow,
      contact: contactRow,
      agent: agentRow,
      workspace: wsRow
    }
  })

  const macro = loaded.macro
  if (!macro || (macro.visibility === 'personal' && macro.createdByUserId !== userId))
    return { ok: false as const, statusCode: 404 as const, error: 'Macro not found' }
  if (!loaded.conversation)
    return { ok: false as const, statusCode: 404 as const, error: 'Conversation not found' }

  const context: Record<string, unknown> = {
    workspace: {
      id: toPublicId('workspace', workspaceId),
      name: loaded.workspace?.name ?? ''
    },
    agent: {
      id: toPublicId('user', userId),
      name: loaded.agent?.name ?? 'Agent',
      email: loaded.agent?.email ?? ''
    },
    conversation: {
      id: toPublicId('conversation', loaded.conversation.id),
      channel: loaded.conversation.channel,
      status: loaded.conversation.status,
      priority: loaded.conversation.priority,
      subject: loaded.conversation.subject ?? '',
      tags: loaded.conversation.tagsText,
      assigneeId: loaded.conversation.assigneeId,
      teamId: loaded.conversation.teamId,
      metadata: loaded.conversation.metadataJson
    },
    contact: loaded.contact
      ? {
          id: toPublicId('contact', loaded.contact.id),
          name: loaded.contact.name ?? 'there',
          email: loaded.contact.primaryEmail ?? '',
          phone: loaded.contact.phone ?? '',
          locale: loaded.contact.locale,
          timezone: loaded.contact.timezone ?? '',
          attributes: loaded.contact.attributesJson
        }
      : { name: 'there', email: '' }
  }

  const agentName = loaded.agent?.name ?? 'Agent'
  if (macro.bodyMarkdown.trim()) {
    const renderedBody = interpolateTemplate(macro.bodyMarkdown, context, false)
    await insertSystemTimelineEvent({
      dbClients,
      realtimeHub,
      workspaceId,
      conversationId,
      eventType: 'message',
      bodyMarkdown: renderedBody,
      visibility: 'public',
      channelMeta: { macroId: macro.id },
      actorType: 'agent',
      actorId: userId,
      actorName: agentName,
      markAgentReply: true
    })
    if (loaded.conversation.channel === 'email' && storageDriver) {
      try {
        await dispatchOutboundEmailReply({
          dbClients,
          keyConfig,
          storageDriver,
          env,
          workspaceId,
          conversationId,
          contactEmail: loaded.contact?.primaryEmail ?? null,
          contactName: loaded.contact?.name ?? null,
          agentName,
          subject: loaded.conversation.subject ?? 'Support Reply',
          bodyMarkdown: renderedBody,
          attachmentRows: []
        })
      } catch {
        // Best-effort outbound email delivery when invoking a macro on an email thread.
      }
    }
  }
  for (const action of macro.actionsJson as WorkflowAction[]) {
    await executeWorkflowAction({
      dbClients,
      realtimeHub,
      jobQueue,
      keyConfig,
      env,
      storageDriver,
      allowlist,
      workspaceId,
      conversationId,
      action,
      context
    })
  }
  // Fire any workflows bound to manual_macro trigger for this macro.
  await executeWorkflowsForEvent({
    dbClients,
    realtimeHub,
    jobQueue,
    keyConfig,
    env,
    storageDriver,
    allowlist,
    workspaceId,
    triggerType: 'manual_macro',
    conversationId,
    manualMacro: macro.title
  })
  // Always broadcast the updated conversation state (status/priority/tags/assignee/SLA)
  // even when no manual_macro workflows exist.
  if (realtimeHub) {
    const summary = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
      loadConversationSummary({ tx, workspaceId, conversationId })
    )
    if (summary) {
      await realtimeHub.publishConversationUpdated({ workspaceId, conversation: summary })
    }
  }
  return { ok: true as const }
}

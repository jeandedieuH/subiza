import {
  and,
  asc,
  contacts,
  conversations,
  type DbClients,
  eq,
  slaPolicies,
  withWorkspace
} from '@subiza/db'
import { toPublicId } from '@subiza/shared'
import { calculateSlaDueDates, evaluateWorkflowCondition } from '@subiza/workflows'

function safeCalculateSlaDueDates(input: Parameters<typeof calculateSlaDueDates>[0]) {
  try {
    return calculateSlaDueDates(input)
  } catch {
    // Guard against legacy rows with invalid timezones by falling back to UTC.
    return calculateSlaDueDates({
      ...input,
      businessHours: { ...input.businessHours, timezone: 'UTC' }
    })
  }
}

/**
 * Evaluates enabled SLA policies for a newly created conversation.
 * Policies with explicit conditions take precedence over unconditional catch-all
 * defaults so specialized VIP/channel SLAs always win deterministically.
 */
export async function applyMatchingSlaPolicy({
  dbClients,
  workspaceId,
  conversationId
}: {
  dbClients: DbClients
  workspaceId: string
  conversationId: string
}) {
  const loaded = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [conversation] = await tx
      .select()
      .from(conversations)
      .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, conversationId)))
      .limit(1)
    const contact = conversation?.contactId
      ? (
          await tx
            .select()
            .from(contacts)
            .where(
              and(eq(contacts.workspaceId, workspaceId), eq(contacts.id, conversation.contactId))
            )
            .limit(1)
        )[0]
      : null
    const policies = await tx
      .select()
      .from(slaPolicies)
      .where(and(eq(slaPolicies.workspaceId, workspaceId), eq(slaPolicies.enabled, true)))
      .orderBy(asc(slaPolicies.createdAt))
    return { conversation, contact, policies }
  })
  if (!loaded.conversation || loaded.conversation.slaPolicyId) return

  const context = {
    conversation: {
      id: toPublicId('conversation', loaded.conversation.id),
      channel: loaded.conversation.channel,
      priority: loaded.conversation.priority,
      status: loaded.conversation.status,
      subject: loaded.conversation.subject,
      tags: loaded.conversation.tagsText,
      teamId: loaded.conversation.teamId ? toPublicId('team', loaded.conversation.teamId) : null,
      metadata: loaded.conversation.metadataJson
    },
    contact: loaded.contact
      ? {
          id: toPublicId('contact', loaded.contact.id),
          name: loaded.contact.name,
          email: loaded.contact.primaryEmail,
          phone: loaded.contact.phone,
          locale: loaded.contact.locale,
          timezone: loaded.contact.timezone,
          attributes: loaded.contact.attributesJson
        }
      : null
  }

  // Prefer targeted conditional policies before unconditional workspace defaults.
  const orderedPolicies = [
    ...loaded.policies.filter((row) => Boolean(row.conditionsJson)),
    ...loaded.policies.filter((row) => !row.conditionsJson)
  ]
  const policy = orderedPolicies.find(
    (row) => !row.conditionsJson || evaluateWorkflowCondition(row.conditionsJson as never, context)
  )
  if (!policy) return

  const targets =
    policy.targetsByPriorityJson[
      loaded.conversation.priority as keyof typeof policy.targetsByPriorityJson
    ] ?? policy.targetsByPriorityJson.normal
  const due = safeCalculateSlaDueDates({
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
      .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, conversationId)))
  })
}

/**
 * Recalculates unmet SLA due dates when a conversation's priority changes
 * (e.g., upgraded from normal to urgent by an agent or workflow).
 */
export async function recalculateSlaForConversation({
  dbClients,
  workspaceId,
  conversationId
}: {
  dbClients: DbClients
  workspaceId: string
  conversationId: string
}) {
  await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [conversation] = await tx
      .select()
      .from(conversations)
      .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, conversationId)))
      .limit(1)
    if (
      !conversation?.slaPolicyId ||
      conversation.status === 'resolved' ||
      conversation.status === 'archived'
    ) {
      return
    }
    const [policy] = await tx
      .select()
      .from(slaPolicies)
      .where(
        and(eq(slaPolicies.workspaceId, workspaceId), eq(slaPolicies.id, conversation.slaPolicyId))
      )
      .limit(1)
    if (!policy) return

    const targets =
      policy.targetsByPriorityJson[
        conversation.priority as keyof typeof policy.targetsByPriorityJson
      ] ?? policy.targetsByPriorityJson.normal
    const due = safeCalculateSlaDueDates({
      createdAt: conversation.createdAt,
      firstResponseMinutes: targets.firstResponseMinutes,
      resolutionMinutes: targets.resolutionMinutes,
      businessHours: policy.businessHoursJson
    })

    const nextMeta = { ...conversation.metadataJson }
    // Clear prior warning/breach flags for unmet targets whose new deadline is now in the future.
    const nowMs = Date.now()
    if (!conversation.firstRespondedAt && due.firstResponseDueAt.getTime() > nowMs) {
      delete nextMeta.slaFirstResponseWarningAt
      delete nextMeta.slaFirstResponseBreachedAt
    }
    if (!conversation.resolvedAt && due.resolutionDueAt.getTime() > nowMs) {
      delete nextMeta.slaResolutionWarningAt
      delete nextMeta.slaResolutionBreachedAt
    }
    if (!nextMeta.slaFirstResponseWarningAt && !nextMeta.slaResolutionWarningAt) {
      delete nextMeta.slaWarningAt
    }
    if (!nextMeta.slaFirstResponseBreachedAt && !nextMeta.slaResolutionBreachedAt) {
      delete nextMeta.slaBreachedAt
    }

    await tx
      .update(conversations)
      .set({
        ...(conversation.firstRespondedAt ? {} : { firstResponseDueAt: due.firstResponseDueAt }),
        ...(conversation.resolvedAt ? {} : { resolutionDueAt: due.resolutionDueAt }),
        metadataJson: nextMeta,
        updatedAt: new Date()
      })
      .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, conversationId)))
  })
}

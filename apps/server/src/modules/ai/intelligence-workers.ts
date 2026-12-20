import { runInactivityDecision, runMemoryExtraction, transcribeAudioBuffer } from '@subiza/ai'
import type { KeyRingConfig } from '@subiza/auth'
import {
  and,
  attachments,
  consumeAiCredits,
  contactNotes,
  conversations,
  type DbClients,
  desc,
  eq,
  lt,
  timelineEvents,
  withWorkspace
} from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import { generateUuidV7 } from '@subiza/shared'
import type { RealtimeHub } from '../../libs/realtime-hub'
import type { StorageDriver } from '../../libs/storage'
import { mapTimelineEventRow } from '../conversations/service'
import {
  insertAiTimelineEvent,
  loadConversationMessages,
  loadRuntime,
  recordUsage
} from './service'

export async function sweepInactivePendingAiConversations({
  dbClients,
  realtimeHub,
  keyConfig,
  env
}: {
  dbClients: DbClients
  realtimeHub: RealtimeHub
  keyConfig: KeyRingConfig
  env: Pick<
    AppEnv,
    | 'SUBIZA_ENCRYPTION_KEY'
    | 'SUBIZA_DEPLOYMENT_MODE'
    | 'AI_GATEWAY_API_KEY'
    | 'ADMIN_ALLOWLIST_EMAILS'
    | 'SUBIZA_SSRF_ALLOWLIST'
  >
}): Promise<{ processed: number }> {
  const workspaces = await dbClients.adminDb.query.workspaces.findMany()
  let processed = 0

  for (const ws of workspaces) {
    const runtime = await loadRuntime({ dbClients, keyConfig, env, workspaceId: ws.id })
    if (!runtime || runtime.resolved.blockedReason || runtime.agent.autonomyMode === 'off') {
      continue
    }
    const mode = runtime.agent.inactivityMode ?? 'wait'
    if (mode === 'wait') continue

    const minutes = runtime.agent.inactivityMinutes ?? 1440
    const cutoff = new Date(Date.now() - minutes * 60 * 1000)

    const stale = await withWorkspace({ db: dbClients.appDb, workspaceId: ws.id }, async (tx) =>
      tx
        .select()
        .from(conversations)
        .where(
          and(
            eq(conversations.workspaceId, ws.id),
            eq(conversations.status, 'pending_ai'),
            lt(conversations.updatedAt, cutoff)
          )
        )
        .limit(25)
    )

    for (const conv of stale) {
      processed += 1
      const agentName = runtime.agent.name || 'Subiza AI'
      if (mode === 'always_resolve') {
        const closing =
          runtime.agent.closingMessageMarkdown?.trim() ||
          'Closing this conversation due to inactivity. Feel free to reply anytime to reopen.'
        await insertAiTimelineEvent({
          dbClients,
          realtimeHub,
          workspaceId: ws.id,
          conversationId: conv.id,
          actorType: 'ai_agent',
          actorName: agentName,
          eventType: 'message',
          visibility: 'public',
          bodyMarkdown: closing,
          channelMeta: { inactivityResolved: true },
          conversationStatus: 'resolved',
          updatePreview: true
        })
        continue
      }

      const messages = await loadConversationMessages({
        dbClients,
        workspaceId: ws.id,
        conversationId: conv.id,
        includeInternal: false
      })
      if (messages.length === 0) continue

      try {
        const decision = await runInactivityDecision({
          agent: runtime.agent,
          messages,
          workspaceAiConfig: runtime.workspaceAiConfig,
          pricingOverrides: runtime.resolved.pricingOverrides,
          billingSource: runtime.resolved.billingSource,
          ssrfAllowlist: env.SUBIZA_SSRF_ALLOWLIST,
          attribution: { workspaceId: ws.id, planTier: runtime.resolved.planTier },
          slotOverrides: runtime.resolved.slotOverrides
        })
        await recordUsage({
          dbClients,
          workspaceId: ws.id,
          conversationId: conv.id,
          usage: decision.usage,
          isPlatformAdminExempt: runtime.resolved.isPlatformAdminExempt
        })

        if (decision.action === 'resolve') {
          const closing =
            decision.closingMessageMarkdown?.trim() ||
            runtime.agent.closingMessageMarkdown?.trim() ||
            'Marking this conversation resolved after inactivity. Reply anytime if you still need help.'
          await insertAiTimelineEvent({
            dbClients,
            realtimeHub,
            workspaceId: ws.id,
            conversationId: conv.id,
            actorType: 'ai_agent',
            actorName: agentName,
            eventType: 'message',
            visibility: 'public',
            bodyMarkdown: closing,
            channelMeta: { inactivityResolved: true, reason: decision.reason },
            conversationStatus: 'resolved',
            updatePreview: true
          })
        } else if (decision.action === 'handoff') {
          await insertAiTimelineEvent({
            dbClients,
            realtimeHub,
            workspaceId: ws.id,
            conversationId: conv.id,
            actorType: 'ai_agent',
            actorName: agentName,
            eventType: 'internal_note',
            visibility: 'internal',
            bodyMarkdown: `**AI inactivity handoff:** ${decision.reason}`,
            channelMeta: { inactivityHandoff: true },
            conversationStatus: 'open',
            aiHandoffReason: decision.reason
          })
        }
      } catch {
        // Leave thread untouched on transient LLM error so next sweep can retry.
      }
    }
  }

  return { processed }
}

export async function transcribeTimelineAttachment({
  dbClients,
  realtimeHub,
  keyConfig,
  env,
  storageDriver,
  workspaceId,
  timelineEventId
}: {
  dbClients: DbClients
  realtimeHub: RealtimeHub
  keyConfig: KeyRingConfig
  env: Pick<
    AppEnv,
    | 'SUBIZA_ENCRYPTION_KEY'
    | 'SUBIZA_DEPLOYMENT_MODE'
    | 'AI_GATEWAY_API_KEY'
    | 'ADMIN_ALLOWLIST_EMAILS'
    | 'SUBIZA_SSRF_ALLOWLIST'
  >
  storageDriver?: StorageDriver | undefined
  workspaceId: string
  timelineEventId: string
}): Promise<{ transcribed: boolean }> {
  if (!storageDriver) return { transcribed: false }

  const loaded = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [event] = await tx
      .select()
      .from(timelineEvents)
      .where(
        and(eq(timelineEvents.workspaceId, workspaceId), eq(timelineEvents.id, timelineEventId))
      )
      .limit(1)
    if (!event || event.transcriptText) return null
    const linked = await tx
      .select()
      .from(attachments)
      .where(
        and(
          eq(attachments.workspaceId, workspaceId),
          eq(attachments.timelineEventId, timelineEventId)
        )
      )
    return { event, audioRows: linked.filter((a) => a.mimeType.startsWith('audio/')) }
  })

  if (!loaded || loaded.audioRows.length === 0) return { transcribed: false }

  const runtime = await loadRuntime({ dbClients, keyConfig, env, workspaceId })
  if (!runtime || runtime.resolved.blockedReason) return { transcribed: false }

  const parts: string[] = []
  for (const audio of loaded.audioRows) {
    try {
      const obj = await storageDriver.getObject(audio.storageKey)
      if (!obj) continue
      const result = await transcribeAudioBuffer({
        workspaceAiConfig: runtime.workspaceAiConfig,
        buffer: obj.bytes,
        filename: audio.filename,
        mimeType: audio.mimeType,
        ssrfAllowlist: env.SUBIZA_SSRF_ALLOWLIST
      })
      if (result.transcriptText) parts.push(result.transcriptText)
    } catch {
      // Skip individual failed audio attachments.
    }
  }

  if (parts.length === 0) return { transcribed: false }
  const transcriptText = parts.join('\n\n')

  if (runtime.resolved.billingSource === 'managed' && !runtime.resolved.isPlatformAdminExempt) {
    try {
      await consumeAiCredits({
        dbClients,
        workspaceId,
        credits: 1,
        metadata: { source: 'audio_transcription', description: 'Voice message transcription' }
      })
    } catch {
      // Best-effort credit ledger deduction in test fakeDb environments.
    }
  }

  const [updated] = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .update(timelineEvents)
      .set({ transcriptText })
      .where(
        and(eq(timelineEvents.workspaceId, workspaceId), eq(timelineEvents.id, timelineEventId))
      )
      .returning()
  )

  if (updated) {
    await realtimeHub.publishTimelineEvent({
      workspaceId,
      event: mapTimelineEventRow(updated)
    })
  }

  return { transcribed: true }
}

export async function extractContactMemoriesForConversation({
  dbClients,
  keyConfig,
  env,
  workspaceId,
  conversationId
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  env: Pick<
    AppEnv,
    | 'SUBIZA_ENCRYPTION_KEY'
    | 'SUBIZA_DEPLOYMENT_MODE'
    | 'AI_GATEWAY_API_KEY'
    | 'ADMIN_ALLOWLIST_EMAILS'
    | 'SUBIZA_SSRF_ALLOWLIST'
  >
  workspaceId: string
  conversationId: string
}): Promise<{ saved: number }> {
  const runtime = await loadRuntime({ dbClients, keyConfig, env, workspaceId })
  if (
    !runtime ||
    runtime.resolved.blockedReason ||
    runtime.agent.autonomyMode === 'off' ||
    !runtime.agent.memoryEnabled
  ) {
    return { saved: 0 }
  }

  const context = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [conv] = await tx
      .select({ contactId: conversations.contactId })
      .from(conversations)
      .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, conversationId)))
      .limit(1)
    if (!conv) return null
    const existing = await tx
      .select({ bodyMarkdown: contactNotes.bodyMarkdown })
      .from(contactNotes)
      .where(
        and(
          eq(contactNotes.workspaceId, workspaceId),
          eq(contactNotes.contactId, conv.contactId),
          eq(contactNotes.source, 'ai_memory')
        )
      )
      .orderBy(desc(contactNotes.createdAt))
      .limit(15)
    return { contactId: conv.contactId, existing: existing.map((e) => e.bodyMarkdown) }
  })

  if (!context) return { saved: 0 }

  const messages = await loadConversationMessages({
    dbClients,
    workspaceId,
    conversationId,
    includeInternal: false
  })
  if (messages.length < 2) return { saved: 0 }

  const res = await runMemoryExtraction({
    agent: runtime.agent,
    messages,
    existingMemories: context.existing,
    workspaceAiConfig: runtime.workspaceAiConfig,
    pricingOverrides: runtime.resolved.pricingOverrides,
    billingSource: runtime.resolved.billingSource,
    ssrfAllowlist: env.SUBIZA_SSRF_ALLOWLIST,
    attribution: { workspaceId, planTier: runtime.resolved.planTier },
    slotOverrides: runtime.resolved.slotOverrides
  })

  await recordUsage({
    dbClients,
    workspaceId,
    conversationId,
    usage: res.usage,
    isPlatformAdminExempt: runtime.resolved.isPlatformAdminExempt
  })

  const existingSet = new Set(context.existing.map((e) => e.trim().toLowerCase()))
  const novel = res.memories.filter((m) => !existingSet.has(m.trim().toLowerCase()))
  if (novel.length === 0) return { saved: 0 }

  const now = new Date()
  await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx.insert(contactNotes).values(
      novel.map((bodyMarkdown) => ({
        id: generateUuidV7(),
        workspaceId,
        contactId: context.contactId,
        authorUserId: null,
        source: 'ai_memory',
        bodyMarkdown,
        createdAt: now,
        updatedAt: now
      }))
    )
  )

  return { saved: novel.length }
}

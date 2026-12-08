import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { generateUuidV7 } from '@subiza/shared'
import { eq } from 'drizzle-orm'
import {
  agentNotificationPreferences,
  agentNotifications,
  agentPushSubscriptions,
  aiAgentChannelBindings,
  aiAgents,
  aiCreditLedger,
  aiKbSuggestions,
  aiMonitorMatches,
  aiMonitors,
  aiUsageLedger,
  analyticsDailyMetrics,
  analyticsDimensionDaily,
  analyticsDimensionHourly,
  analyticsHourlyMetrics,
  apiKeys,
  assignmentPolicies,
  attachments,
  auditLogs,
  channelConnections,
  companies,
  contactIdentities,
  contactImportJobs,
  contactNotes,
  contacts,
  conversationReadStates,
  conversations,
  copilotMessages,
  copilotThreads,
  createDbClients,
  csatRatings,
  customAttributeDefinitions,
  customRoles,
  type DbClients,
  emailThreadRefs,
  gdprRequests,
  kbArticleFeedback,
  kbArticles,
  kbChunkEmbeddings,
  kbChunks,
  kbCollections,
  kbMediaAssets,
  kbPortals,
  kbReindexJobs,
  kbSources,
  liveCardEndpoints,
  macros,
  mcpServers,
  mcpToolApprovals,
  migrationImports,
  mobileDevices,
  platformAiProviders,
  proactiveWidgetTriggers,
  runMigrations,
  savedSegments,
  savedViews,
  slaPolicies,
  ssoProviders,
  teams,
  timelineEvents,
  users,
  webhookEndpoints,
  whatsappMessages,
  whatsappTemplates,
  withUser,
  withWorkspace,
  workflowDefinitions,
  workspaceInvitations,
  workspaceLabels,
  workspaceMembers,
  workspaceSequences,
  workspaceSubscriptions,
  workspaces
} from '../index'

const appUrl = process.env.DATABASE_URL
const adminUrl = process.env.DATABASE_ADMIN_URL
const hasDbEnv = Boolean(appUrl && adminUrl)

describe.skipIf(!hasDbEnv)('PostgreSQL Row-Level Security (subiza_app)', () => {
  let clients: DbClients
  const wsA = generateUuidV7()
  const wsB = generateUuidV7()

  beforeAll(async () => {
    clients = createDbClients({
      appUrl: appUrl as string,
      adminUrl: adminUrl as string
    })

    await runMigrations({ adminPool: clients.adminPool })

    await withWorkspace({ db: clients.appDb, workspaceId: wsA }, async (tx) => {
      await tx.insert(workspaces).values({
        id: wsA,
        slug: `rls-a-${wsA.slice(0, 8)}`,
        name: 'Workspace A',
        hmacSecretEncrypted: 'v1:test:test:test'
      })
      await tx.insert(teams).values({
        id: generateUuidV7(),
        workspaceId: wsA,
        slug: 'team-a',
        name: 'Alpha Team'
      })
    })

    await withWorkspace({ db: clients.appDb, workspaceId: wsB }, async (tx) => {
      await tx.insert(workspaces).values({
        id: wsB,
        slug: `rls-b-${wsB.slice(0, 8)}`,
        name: 'Workspace B',
        hmacSecretEncrypted: 'v1:test:test:test'
      })
      await tx.insert(teams).values({
        id: generateUuidV7(),
        workspaceId: wsB,
        slug: 'team-b',
        name: 'Beta Team'
      })
    })
  })

  afterAll(async () => {
    if (!clients) return
    await clients.adminDb.delete(workspaces).where(eq(workspaces.id, wsA))
    await clients.adminDb.delete(workspaces).where(eq(workspaces.id, wsB))
    await clients.close()
  })

  test('returns zero rows when queried without withWorkspace() RLS context', async () => {
    const unscoped = await clients.appDb.select().from(teams)
    expect(unscoped.length).toBe(0)
    expect(await clients.appDb.select().from(kbSources)).toHaveLength(0)
    expect(await clients.appDb.select().from(kbCollections)).toHaveLength(0)
    expect(await clients.appDb.select().from(kbArticles)).toHaveLength(0)
    expect(await clients.appDb.select().from(kbChunks)).toHaveLength(0)
    expect(await clients.appDb.select().from(kbChunkEmbeddings)).toHaveLength(0)
    expect(await clients.appDb.select().from(kbReindexJobs)).toHaveLength(0)
    expect(await clients.appDb.select().from(kbPortals)).toHaveLength(0)
    expect(await clients.appDb.select().from(kbArticleFeedback)).toHaveLength(0)
    expect(await clients.appDb.select().from(kbMediaAssets)).toHaveLength(0)
  })

  test('Workspace A context cannot read or modify Workspace B teams', async () => {
    const visibleToA = await withWorkspace({ db: clients.appDb, workspaceId: wsA }, async (tx) => {
      return tx.select().from(teams)
    })

    expect(visibleToA.length).toBe(1)
    expect(visibleToA[0]?.workspaceId).toBe(wsA)
    expect(visibleToA[0]?.slug).toBe('team-a')

    // Attempting to update Workspace B rows while scoped to Workspace A affects 0 rows
    const updated = await withWorkspace({ db: clients.appDb, workspaceId: wsA }, async (tx) => {
      return tx
        .update(teams)
        .set({ name: 'Tampered' })
        .where(eq(teams.workspaceId, wsB))
        .returning({ id: teams.id })
    })
    expect(updated.length).toBe(0)

    // Attempting to insert a row claiming workspaceId = wsB while scoped to wsA fails RLS WITH CHECK
    await expect(
      withWorkspace({ db: clients.appDb, workspaceId: wsA }, async (tx) => {
        await tx.insert(teams).values({
          id: generateUuidV7(),
          workspaceId: wsB,
          slug: 'forged',
          name: 'Forged'
        })
      })
    ).rejects.toThrow()
  })

  test('enforces RLS isolation across M1 contacts, conversations, timeline_events, attachments, and sequences', async () => {
    const contactA = generateUuidV7()
    const contactB = generateUuidV7()
    const convA = generateUuidV7()
    const convB = generateUuidV7()
    const evtA = generateUuidV7()
    const evtB = generateUuidV7()

    await withWorkspace({ db: clients.appDb, workspaceId: wsA }, async (tx) => {
      await tx.insert(contacts).values({ id: contactA, workspaceId: wsA, name: 'Alice A' })
      await tx.insert(contactIdentities).values({
        id: generateUuidV7(),
        workspaceId: wsA,
        contactId: contactA,
        provider: 'anonymous_token',
        identifier: `anon-${contactA}`
      })
      await tx.insert(workspaceSequences).values({ workspaceId: wsA, lastSeq: 1 })
      await tx.insert(conversations).values({
        id: convA,
        workspaceId: wsA,
        contactId: contactA,
        subject: 'A Thread'
      })
      await tx.insert(timelineEvents).values({
        id: evtA,
        workspaceId: wsA,
        conversationId: convA,
        seqNum: 1,
        actorType: 'contact',
        actorId: contactA,
        eventType: 'message',
        bodyMarkdown: 'Secret from A'
      })
      await tx.insert(attachments).values({
        id: generateUuidV7(),
        workspaceId: wsA,
        conversationId: convA,
        timelineEventId: evtA,
        storageKey: `${wsA}/file.png`,
        filename: 'file.png',
        mimeType: 'image/png',
        sizeBytes: 128,
        uploadedByType: 'contact',
        uploadedById: contactA
      })
    })

    await withWorkspace({ db: clients.appDb, workspaceId: wsB }, async (tx) => {
      await tx.insert(contacts).values({ id: contactB, workspaceId: wsB, name: 'Bob B' })
      await tx.insert(contactIdentities).values({
        id: generateUuidV7(),
        workspaceId: wsB,
        contactId: contactB,
        provider: 'anonymous_token',
        identifier: `anon-${contactB}`
      })
      await tx.insert(workspaceSequences).values({ workspaceId: wsB, lastSeq: 1 })
      await tx.insert(conversations).values({
        id: convB,
        workspaceId: wsB,
        contactId: contactB,
        subject: 'B Thread'
      })
      await tx.insert(timelineEvents).values({
        id: evtB,
        workspaceId: wsB,
        conversationId: convB,
        seqNum: 1,
        actorType: 'contact',
        actorId: contactB,
        eventType: 'message',
        bodyMarkdown: 'Secret from B'
      })
      await tx.insert(attachments).values({
        id: generateUuidV7(),
        workspaceId: wsB,
        conversationId: convB,
        timelineEventId: evtB,
        storageKey: `${wsB}/file.png`,
        filename: 'file.png',
        mimeType: 'image/png',
        sizeBytes: 256,
        uploadedByType: 'contact',
        uploadedById: contactB
      })
    })

    const scopedA = await withWorkspace({ db: clients.appDb, workspaceId: wsA }, async (tx) => ({
      contacts: await tx.select().from(contacts),
      identities: await tx.select().from(contactIdentities),
      sequences: await tx.select().from(workspaceSequences),
      conversations: await tx.select().from(conversations),
      events: await tx.select().from(timelineEvents),
      attachments: await tx.select().from(attachments)
    }))

    expect(scopedA.contacts.map((c) => c.id)).toEqual([contactA])
    expect(scopedA.identities.every((i) => i.workspaceId === wsA)).toBe(true)
    expect(scopedA.sequences.map((s) => s.workspaceId)).toEqual([wsA])
    expect(scopedA.conversations.map((c) => c.id)).toEqual([convA])
    expect(scopedA.events.map((e) => e.id)).toEqual([evtA])
    expect(scopedA.attachments.every((a) => a.workspaceId === wsA)).toBe(true)

    await expect(
      withWorkspace({ db: clients.appDb, workspaceId: wsA }, async (tx) => {
        await tx.insert(conversations).values({
          id: generateUuidV7(),
          workspaceId: wsB,
          contactId: contactB
        })
      })
    ).rejects.toThrow()
  })

  test('enforces RLS isolation across M2 channel_connections and email_thread_refs', async () => {
    const convA = generateUuidV7()
    const convB = generateUuidV7()
    const contactA = generateUuidV7()
    const contactB = generateUuidV7()

    await withWorkspace({ db: clients.appDb, workspaceId: wsA }, async (tx) => {
      await tx.insert(contacts).values({ id: contactA, workspaceId: wsA, name: 'Email A' })
      await tx.insert(conversations).values({
        id: convA,
        workspaceId: wsA,
        contactId: contactA,
        channel: 'email',
        subject: 'Email A'
      })
      await tx.insert(channelConnections).values({
        id: generateUuidV7(),
        workspaceId: wsA,
        provider: 'email_webhook',
        name: 'Resend A',
        configEncrypted: 'v1:test:test:test'
      })
      await tx.insert(emailThreadRefs).values({
        id: generateUuidV7(),
        workspaceId: wsA,
        conversationId: convA,
        messageIdHeader: `<msg-a-${convA}@example.com>`,
        referencesHeaders: []
      })
    })

    await withWorkspace({ db: clients.appDb, workspaceId: wsB }, async (tx) => {
      await tx.insert(contacts).values({ id: contactB, workspaceId: wsB, name: 'Email B' })
      await tx.insert(conversations).values({
        id: convB,
        workspaceId: wsB,
        contactId: contactB,
        channel: 'email',
        subject: 'Email B'
      })
      await tx.insert(channelConnections).values({
        id: generateUuidV7(),
        workspaceId: wsB,
        provider: 'email_webhook',
        name: 'Resend B',
        configEncrypted: 'v1:test:test:test'
      })
      await tx.insert(emailThreadRefs).values({
        id: generateUuidV7(),
        workspaceId: wsB,
        conversationId: convB,
        messageIdHeader: `<msg-b-${convB}@example.com>`,
        referencesHeaders: []
      })
    })

    const scopedA = await withWorkspace({ db: clients.appDb, workspaceId: wsA }, async (tx) => ({
      connections: await tx.select().from(channelConnections),
      refs: await tx.select().from(emailThreadRefs)
    }))

    expect(scopedA.connections.every((c) => c.workspaceId === wsA)).toBe(true)
    expect(scopedA.refs.every((r) => r.workspaceId === wsA)).toBe(true)
  })

  test('enforces RLS isolation across all M3 knowledge-base tables', async () => {
    const sourceA = generateUuidV7()
    const collectionA = generateUuidV7()
    const articleA = generateUuidV7()
    const chunkA = generateUuidV7()
    const embeddingA = generateUuidV7()
    const reindexA = generateUuidV7()

    const sourceB = generateUuidV7()
    const collectionB = generateUuidV7()
    const articleB = generateUuidV7()
    const chunkB = generateUuidV7()
    const embeddingB = generateUuidV7()
    const reindexB = generateUuidV7()

    async function seedKnowledgeWorkspace({
      workspaceId,
      sourceId,
      collectionId,
      articleId,
      chunkId,
      embeddingId,
      reindexJobId,
      suffix
    }: {
      workspaceId: string
      sourceId: string
      collectionId: string
      articleId: string
      chunkId: string
      embeddingId: string
      reindexJobId: string
      suffix: string
    }) {
      await withWorkspace({ db: clients.appDb, workspaceId }, async (tx) => {
        await tx.insert(kbSources).values({
          id: sourceId,
          workspaceId,
          type: 'manual',
          name: `Manual ${suffix}`,
          configEncrypted: 'v1:test:test:test'
        })
        const portalId = generateUuidV7()
        await tx.insert(kbPortals).values({
          id: portalId,
          workspaceId,
          slug: `portal-${suffix}`,
          name: `Portal ${suffix}`
        })
        await tx.insert(kbCollections).values({
          id: collectionId,
          workspaceId,
          portalId,
          slug: `docs-${suffix}`,
          title: `Docs ${suffix}`
        })
        await tx.insert(kbArticles).values({
          id: articleId,
          workspaceId,
          collectionId,
          sourceId,
          slug: `article-${suffix}`,
          title: `Article ${suffix}`,
          contentMarkdown: `# Secret ${suffix}`,
          contentHash: `hash-${suffix}`,
          status: 'published',
          translationGroupId: articleId
        })
        await tx.insert(kbArticleFeedback).values({
          workspaceId,
          articleId,
          helpful: true,
          comment: `Useful ${suffix}`
        })
        await tx.insert(kbMediaAssets).values({
          workspaceId,
          portalId,
          storageKey: `kb-media/${workspaceId}/rls-${suffix}.mp4`,
          filename: `rls-${suffix}.mp4`,
          mimeType: 'video/mp4',
          sizeBytes: 1024
        })
        await tx.insert(kbChunks).values({
          id: chunkId,
          workspaceId,
          articleId,
          chunkIndex: 0,
          contentText: `Secret retrieval content ${suffix}`,
          tokenCount: 4
        })
        await tx.insert(kbChunkEmbeddings).values({
          id: embeddingId,
          workspaceId,
          chunkId,
          modelId: 'rls-smoke-768',
          dimensions: 768,
          embedding: Array.from({ length: 768 }, () => 0.01),
          isActive: true
        })
        await tx.insert(kbReindexJobs).values({
          id: reindexJobId,
          workspaceId,
          targetModelId: 'rls-smoke-768',
          targetDimensions: 768,
          targetConfigEncrypted: 'v1:test:test:test',
          status: 'queued'
        })
      })
    }

    await seedKnowledgeWorkspace({
      workspaceId: wsA,
      sourceId: sourceA,
      collectionId: collectionA,
      articleId: articleA,
      chunkId: chunkA,
      embeddingId: embeddingA,
      reindexJobId: reindexA,
      suffix: 'a'
    })
    await seedKnowledgeWorkspace({
      workspaceId: wsB,
      sourceId: sourceB,
      collectionId: collectionB,
      articleId: articleB,
      chunkId: chunkB,
      embeddingId: embeddingB,
      reindexJobId: reindexB,
      suffix: 'b'
    })

    const scopedA = await withWorkspace({ db: clients.appDb, workspaceId: wsA }, async (tx) => ({
      sources: await tx.select().from(kbSources),
      collections: await tx.select().from(kbCollections),
      articles: await tx.select().from(kbArticles),
      chunks: await tx.select().from(kbChunks),
      embeddings: await tx.select().from(kbChunkEmbeddings),
      jobs: await tx.select().from(kbReindexJobs),
      portals: await tx.select().from(kbPortals),
      feedback: await tx.select().from(kbArticleFeedback),
      media: await tx.select().from(kbMediaAssets)
    }))

    expect(scopedA.sources.map((row) => row.id)).toEqual([sourceA])
    expect(scopedA.collections.map((row) => row.id)).toEqual([collectionA])
    expect(scopedA.articles.map((row) => row.id)).toEqual([articleA])
    expect(scopedA.chunks.map((row) => row.id)).toEqual([chunkA])
    expect(scopedA.embeddings.map((row) => row.id)).toEqual([embeddingA])
    expect(scopedA.jobs.map((row) => row.id)).toEqual([reindexA])
    expect(scopedA.portals.every((row) => row.workspaceId === wsA)).toBe(true)
    expect(scopedA.feedback.every((row) => row.workspaceId === wsA)).toBe(true)
    expect(scopedA.media.every((row) => row.workspaceId === wsA)).toBe(true)

    // RLS WITH CHECK must reject writes that attempt to forge Workspace B ownership.
    await expect(
      withWorkspace({ db: clients.appDb, workspaceId: wsA }, async (tx) => {
        await tx.insert(kbCollections).values({
          id: generateUuidV7(),
          workspaceId: wsB,
          slug: 'forged-kb',
          title: 'Forged KB'
        })
      })
    ).rejects.toThrow()
  })

  test('enforces RLS isolation across M6 analytics, omnichannel, proactive, device, CSAT, and GDPR tables', async () => {
    async function seedM6(workspaceId: string, suffix: string) {
      const contactId = generateUuidV7()
      const conversationId = generateUuidV7()
      const connectionId = generateUuidV7()
      await withWorkspace({ db: clients.appDb, workspaceId }, async (tx) => {
        await tx.insert(contacts).values({ id: contactId, workspaceId, name: `M6 ${suffix}` })
        await tx.insert(conversations).values({ id: conversationId, workspaceId, contactId })
        await tx.insert(channelConnections).values({
          id: connectionId,
          workspaceId,
          provider: 'whatsapp',
          name: `WhatsApp ${suffix}`,
          configEncrypted: 'v1:test:test:test'
        })
        await tx.insert(timelineEvents).values({
          id: generateUuidV7(),
          workspaceId,
          conversationId,
          seqNum: 100,
          actorType: 'contact',
          eventType: 'message',
          bodyMarkdown: `m6 ${suffix}`
        })
        await tx.insert(analyticsHourlyMetrics).values({
          workspaceId,
          bucketHour: new Date('2025-01-01T00:00:00Z'),
          channel: 'whatsapp',
          conversationsOpened: 1
        })
        await tx.insert(analyticsDailyMetrics).values({
          workspaceId,
          bucketDay: new Date('2025-01-01T00:00:00Z'),
          channel: 'whatsapp',
          conversationsOpened: 1
        })
        await tx.insert(whatsappTemplates).values({
          workspaceId,
          connectionId,
          name: `template_${suffix}`,
          bodyText: `Hello ${suffix}`
        })
        await tx.insert(whatsappMessages).values({
          workspaceId,
          connectionId,
          conversationId,
          direction: 'inbound',
          waMessageId: `wam-${suffix}`
        })
        await tx.insert(proactiveWidgetTriggers).values({
          workspaceId,
          name: `trigger-${suffix}`,
          messageMarkdown: 'hello',
          rulesJson: { urlIncludes: [suffix] }
        })
        await tx.insert(mobileDevices).values({
          workspaceId,
          contactId,
          platform: 'ios',
          pushToken: `token-${suffix}`
        })
        await tx.insert(csatRatings).values({
          workspaceId,
          conversationId,
          contactId,
          score: 5,
          channel: 'whatsapp'
        })
        await tx.insert(gdprRequests).values({
          workspaceId,
          contactId,
          requestType: 'export',
          status: 'completed'
        })
      })
      return { contactId, conversationId, connectionId }
    }

    const a = await seedM6(wsA, 'a')
    await seedM6(wsB, 'b')

    const scopedA = await withWorkspace({ db: clients.appDb, workspaceId: wsA }, async (tx) => ({
      hourly: await tx.select().from(analyticsHourlyMetrics),
      daily: await tx.select().from(analyticsDailyMetrics),
      templates: await tx.select().from(whatsappTemplates),
      messages: await tx.select().from(whatsappMessages),
      triggers: await tx.select().from(proactiveWidgetTriggers),
      devices: await tx.select().from(mobileDevices),
      ratings: await tx.select().from(csatRatings),
      gdpr: await tx.select().from(gdprRequests)
    }))

    expect(scopedA.hourly.every((row) => row.workspaceId === wsA)).toBe(true)
    expect(scopedA.daily.every((row) => row.workspaceId === wsA)).toBe(true)
    expect(scopedA.templates.map((row) => row.connectionId)).toEqual([a.connectionId])
    expect(scopedA.messages.map((row) => row.conversationId)).toEqual([a.conversationId])
    expect(scopedA.triggers).toHaveLength(1)
    expect(scopedA.devices.map((row) => row.contactId)).toEqual([a.contactId])
    expect(scopedA.ratings.map((row) => row.contactId)).toEqual([a.contactId])
    expect(scopedA.gdpr.map((row) => row.contactId)).toEqual([a.contactId])

    await expect(
      withWorkspace({ db: clients.appDb, workspaceId: wsA }, async (tx) => {
        await tx.insert(proactiveWidgetTriggers).values({
          workspaceId: wsB,
          name: 'forged-trigger',
          messageMarkdown: 'forged'
        })
      })
    ).rejects.toThrow()
  })

  test('enforces RLS isolation on workspace_invitations', async () => {
    const tokenA = `hash-a-${wsA}`
    const tokenB = `hash-b-${wsB}`
    const expiresAt = new Date(Date.now() + 3600_000)

    await withWorkspace({ db: clients.appDb, workspaceId: wsA }, async (tx) => {
      await tx.insert(workspaceInvitations).values({
        workspaceId: wsA,
        email: 'a@example.com',
        role: 'agent',
        tokenHash: tokenA,
        expiresAt
      })
    })

    await withWorkspace({ db: clients.appDb, workspaceId: wsB }, async (tx) => {
      await tx.insert(workspaceInvitations).values({
        workspaceId: wsB,
        email: 'b@example.com',
        role: 'admin',
        tokenHash: tokenB,
        expiresAt
      })
    })

    expect(await clients.appDb.select().from(workspaceInvitations)).toHaveLength(0)

    const visibleToA = await withWorkspace({ db: clients.appDb, workspaceId: wsA }, async (tx) =>
      tx.select().from(workspaceInvitations)
    )
    expect(visibleToA.map((row) => row.workspaceId)).toEqual([wsA])
  })

  test('enforces RLS isolation across M4 AI/MCP, M5 automation, and M7 importer tables', async () => {
    const convA = generateUuidV7()
    const contactA = generateUuidV7()
    const serverA = generateUuidV7()
    const approvalA = generateUuidV7()
    const workflowA = generateUuidV7()

    await withWorkspace({ db: clients.appDb, workspaceId: wsA }, async (tx) => {
      await tx.insert(contacts).values({ id: contactA, workspaceId: wsA, name: 'M4 Contact' })
      await tx.insert(conversations).values({ id: convA, workspaceId: wsA, contactId: contactA })
      await tx.insert(aiAgents).values({
        workspaceId: wsA,
        name: 'Agent A',
        routerModel: 'gpt-4o-mini',
        agentModel: 'gpt-4o-mini',
        copilotModel: 'gpt-4o-mini'
      })
      await tx.insert(aiUsageLedger).values({
        workspaceId: wsA,
        conversationId: convA,
        provider: 'openai',
        model: 'gpt-4o-mini',
        tier: 'support_agent'
      })
      await tx.insert(mcpServers).values({
        id: serverA,
        workspaceId: wsA,
        name: 'MCP A',
        endpointUrl: 'https://mcp.example.com'
      })
      await tx.insert(mcpToolApprovals).values({
        id: approvalA,
        workspaceId: wsA,
        conversationId: convA,
        serverId: serverA,
        toolName: 'lookup'
      })
      await tx.insert(apiKeys).values({
        workspaceId: wsA,
        name: 'Key A',
        keyPrefix: 'szk_a',
        keyHash: `hash-${wsA}`
      })
      await tx.insert(webhookEndpoints).values({
        workspaceId: wsA,
        url: 'https://hook.example.com',
        eventsText: ['message.created'],
        signingSecretEncrypted: 'v1:test:test:test'
      })
      await tx.insert(liveCardEndpoints).values({
        workspaceId: wsA,
        name: 'Card A',
        webhookUrl: 'https://card.example.com',
        signingSecretEncrypted: 'v1:test:test:test'
      })
      await tx.insert(workflowDefinitions).values({
        id: workflowA,
        workspaceId: wsA,
        name: 'Workflow A',
        triggerType: 'conversation.created',
        yamlSource: 'version: 1',
        definitionJson: {
          version: 1,
          name: 'Workflow A',
          enabled: true,
          trigger: 'conversation.created',
          actions: [],
          branches: []
        }
      })
      await tx.insert(slaPolicies).values({
        workspaceId: wsA,
        name: 'SLA A',
        targetsByPriorityJson: {
          urgent: { firstResponseMinutes: 15, resolutionMinutes: 60 },
          high: { firstResponseMinutes: 30, resolutionMinutes: 120 },
          normal: { firstResponseMinutes: 60, resolutionMinutes: 240 },
          low: { firstResponseMinutes: 120, resolutionMinutes: 480 }
        },
        businessHoursJson: {
          timezone: 'UTC',
          schedule: {
            mon: [{ start: '09:00', end: '17:00' }],
            tue: [],
            wed: [],
            thu: [],
            fri: [],
            sat: [],
            sun: []
          },
          holidays: []
        }
      })
      await tx.insert(macros).values({ workspaceId: wsA, title: 'Macro A' })
      await tx.insert(migrationImports).values({
        workspaceId: wsA,
        provider: 'intercom',
        sourceType: 'json',
        configEncrypted: ''
      })
    })

    const visibleToB = await withWorkspace({ db: clients.appDb, workspaceId: wsB }, async (tx) => ({
      agents: await tx.select().from(aiAgents),
      usage: await tx.select().from(aiUsageLedger),
      mcpServers: await tx.select().from(mcpServers),
      approvals: await tx.select().from(mcpToolApprovals),
      apiKeys: await tx.select().from(apiKeys),
      webhooks: await tx.select().from(webhookEndpoints),
      liveCards: await tx.select().from(liveCardEndpoints),
      workflows: await tx.select().from(workflowDefinitions),
      slas: await tx.select().from(slaPolicies),
      macros: await tx.select().from(macros),
      imports: await tx.select().from(migrationImports)
    }))

    expect(visibleToB.agents).toHaveLength(0)
    expect(visibleToB.usage).toHaveLength(0)
    expect(visibleToB.mcpServers).toHaveLength(0)
    expect(visibleToB.approvals).toHaveLength(0)
    expect(visibleToB.apiKeys).toHaveLength(0)
    expect(visibleToB.webhooks).toHaveLength(0)
    expect(visibleToB.liveCards).toHaveLength(0)
    expect(visibleToB.workflows).toHaveLength(0)
    expect(visibleToB.slas).toHaveLength(0)
    expect(visibleToB.macros).toHaveLength(0)
    expect(visibleToB.imports).toHaveLength(0)
  })

  test('blocks subiza_app from platform admin tables, audit_logs mutation, and withUser deletes', async () => {
    await expect(clients.appDb.select().from(platformAiProviders).execute()).rejects.toThrow()

    const userId = generateUuidV7()
    await clients.adminDb.insert(users).values({
      id: userId,
      name: 'Member User',
      email: `member-${userId}@example.com`
    })
    await withWorkspace({ db: clients.appDb, workspaceId: wsA }, async (tx) => {
      await tx.insert(workspaceMembers).values({
        workspaceId: wsA,
        userId,
        role: 'viewer'
      })
      await tx.insert(auditLogs).values({
        workspaceId: wsA,
        actorUserId: userId,
        action: 'test.event',
        targetType: 'workspace',
        targetId: wsA
      })
    })

    // withUser() can SELECT workspaces but cannot DELETE workspaces
    const userWorkspaces = await withUser({ db: clients.appDb, userId }, async (tx) =>
      tx.select({ id: workspaces.id }).from(workspaces)
    )
    expect(userWorkspaces.map((w) => w.id)).toEqual([wsA])

    // withUser() can SELECT workspaces but cannot DELETE workspaces (RLS filters out non-workspace deletes)
    const deletedWorkspaces = await withUser({ db: clients.appDb, userId }, async (tx) =>
      tx.delete(workspaces).where(eq(workspaces.id, wsA)).returning({ id: workspaces.id })
    )
    expect(deletedWorkspaces).toHaveLength(0)
    const stillExists = await clients.adminDb
      .select({ id: workspaces.id })
      .from(workspaces)
      .where(eq(workspaces.id, wsA))
    expect(stillExists).toHaveLength(1)

    // Append-only audit_logs cannot be updated or deleted by subiza_app
    await expect(
      withWorkspace({ db: clients.appDb, workspaceId: wsA }, async (tx) => {
        await tx.update(auditLogs).set({ action: 'tampered' })
      })
    ).rejects.toThrow()
    await expect(
      withWorkspace({ db: clients.appDb, workspaceId: wsA }, async (tx) => {
        await tx.delete(auditLogs)
      })
    ).rejects.toThrow()

    await clients.adminDb.delete(users).where(eq(users.id, userId))
  })

  test('isolates M8 notifications, read states, assignment policies, labels, and saved views across workspaces', async () => {
    const userId = generateUuidV7()
    const contactId = generateUuidV7()
    const convId = generateUuidV7()

    await clients.adminDb.insert(users).values({
      id: userId,
      name: 'M8 RLS User',
      email: `m8-rls-${userId}@example.com`
    })

    await withWorkspace({ db: clients.appDb, workspaceId: wsA }, async (tx) => {
      await tx.insert(contacts).values({ id: contactId, workspaceId: wsA, name: 'M8 Contact' })
      await tx.insert(conversations).values({
        id: convId,
        workspaceId: wsA,
        contactId,
        channel: 'widget',
        status: 'open'
      })
      await tx.insert(agentNotifications).values({
        id: generateUuidV7(),
        workspaceId: wsA,
        userId,
        conversationId: convId,
        kind: 'mention',
        title: 'Mention in A',
        bodyPreview: 'Check this'
      })
      await tx.insert(agentNotificationPreferences).values({
        id: generateUuidV7(),
        workspaceId: wsA,
        userId
      })
      await tx.insert(agentPushSubscriptions).values({
        id: generateUuidV7(),
        workspaceId: wsA,
        userId,
        kind: 'web_push',
        endpointOrToken: `https://push.example.com/${userId}`
      })
      await tx.insert(conversationReadStates).values({
        workspaceId: wsA,
        conversationId: convId,
        userId,
        lastReadSeq: 5
      })
      await tx.insert(assignmentPolicies).values({
        id: generateUuidV7(),
        workspaceId: wsA,
        name: 'Policy A',
        targetType: 'workspace'
      })
      await tx.insert(workspaceLabels).values({
        id: generateUuidV7(),
        workspaceId: wsA,
        slug: 'vip-a',
        title: 'VIP A'
      })
      await tx.insert(savedViews).values({
        id: generateUuidV7(),
        workspaceId: wsA,
        ownerUserId: userId,
        name: 'View A'
      })
    })

    const visibleToB = await withWorkspace({ db: clients.appDb, workspaceId: wsB }, async (tx) => ({
      notifications: await tx.select().from(agentNotifications),
      prefs: await tx.select().from(agentNotificationPreferences),
      pushSubs: await tx.select().from(agentPushSubscriptions),
      readStates: await tx.select().from(conversationReadStates),
      policies: await tx.select().from(assignmentPolicies),
      labels: await tx.select().from(workspaceLabels),
      views: await tx.select().from(savedViews)
    }))

    expect(visibleToB.notifications).toHaveLength(0)
    expect(visibleToB.prefs).toHaveLength(0)
    expect(visibleToB.pushSubs).toHaveLength(0)
    expect(visibleToB.readStates).toHaveLength(0)
    expect(visibleToB.policies).toHaveLength(0)
    expect(visibleToB.labels).toHaveLength(0)
    expect(visibleToB.views).toHaveLength(0)

    await clients.adminDb.delete(users).where(eq(users.id, userId))
  })

  test('isolates M9 companies, contact_notes, segments, attribute definitions, and import jobs across workspaces', async () => {
    const userId = generateUuidV7()
    const contactId = generateUuidV7()

    await clients.adminDb.insert(users).values({
      id: userId,
      name: 'M9 RLS User',
      email: `m9-rls-${userId}@example.com`
    })

    await withWorkspace({ db: clients.appDb, workspaceId: wsA }, async (tx) => {
      await tx.insert(companies).values({
        id: generateUuidV7(),
        workspaceId: wsA,
        name: 'Company A',
        domain: 'acme-a.com'
      })
      await tx.insert(contacts).values({ id: contactId, workspaceId: wsA, name: 'M9 Contact' })
      await tx.insert(contactNotes).values({
        id: generateUuidV7(),
        workspaceId: wsA,
        contactId,
        authorUserId: userId,
        source: 'manual',
        bodyMarkdown: 'Private note in workspace A'
      })
      await tx.insert(customAttributeDefinitions).values({
        id: generateUuidV7(),
        workspaceId: wsA,
        scope: 'contact',
        key: 'plan',
        displayName: 'Plan',
        dataType: 'list',
        optionsJson: ['free', 'pro']
      })
      await tx.insert(savedSegments).values({
        id: generateUuidV7(),
        workspaceId: wsA,
        name: 'Segment A',
        scope: 'contact',
        filtersJson: { filters: [] },
        createdByUserId: userId
      })
      await tx.insert(contactImportJobs).values({
        id: generateUuidV7(),
        workspaceId: wsA,
        status: 'pending',
        columnMappingJson: { email: 'email' },
        createdByUserId: userId
      })
    })

    // Workspace B must see none of Workspace A's CRM rows, and unscoped queries see nothing.
    const visibleToB = await withWorkspace({ db: clients.appDb, workspaceId: wsB }, async (tx) => ({
      companies: await tx.select().from(companies),
      notes: await tx.select().from(contactNotes),
      attributes: await tx.select().from(customAttributeDefinitions),
      segments: await tx.select().from(savedSegments),
      importJobs: await tx.select().from(contactImportJobs)
    }))

    expect(visibleToB.companies).toHaveLength(0)
    expect(visibleToB.notes).toHaveLength(0)
    expect(visibleToB.attributes).toHaveLength(0)
    expect(visibleToB.segments).toHaveLength(0)
    expect(visibleToB.importJobs).toHaveLength(0)

    expect(await clients.appDb.select().from(companies)).toHaveLength(0)
    expect(await clients.appDb.select().from(contactNotes)).toHaveLength(0)
    expect(await clients.appDb.select().from(customAttributeDefinitions)).toHaveLength(0)
    expect(await clients.appDb.select().from(savedSegments)).toHaveLength(0)
    expect(await clients.appDb.select().from(contactImportJobs)).toHaveLength(0)

    // Inserts forged for another tenant are rejected by the WITH CHECK clause.
    await expect(
      withWorkspace({ db: clients.appDb, workspaceId: wsA }, async (tx) => {
        await tx.insert(companies).values({
          id: generateUuidV7(),
          workspaceId: wsB,
          name: 'Forged Company'
        })
      })
    ).rejects.toThrow()

    await clients.adminDb.delete(users).where(eq(users.id, userId))
  })

  test('isolates M11 AI bindings, copilot threads/messages, monitors/matches, and kb suggestions across workspaces', async () => {
    const userId = generateUuidV7()
    const contactId = generateUuidV7()
    const conversationId = generateUuidV7()
    const aiAgentId = generateUuidV7()
    const threadId = generateUuidV7()
    const monitorId = generateUuidV7()

    await clients.adminDb.insert(users).values({
      id: userId,
      name: 'M11 RLS User',
      email: `m11-rls-${userId}@example.com`
    })

    await withWorkspace({ db: clients.appDb, workspaceId: wsA }, async (tx) => {
      await tx.insert(contacts).values({ id: contactId, workspaceId: wsA, name: 'M11 Contact' })
      await tx.insert(conversations).values({
        id: conversationId,
        workspaceId: wsA,
        contactId
      })
      await tx.insert(aiAgents).values({
        id: aiAgentId,
        workspaceId: wsA,
        name: 'M11 Agent A',
        routerModel: 'openai:gpt-4o-mini',
        agentModel: 'openai:gpt-4o-mini',
        copilotModel: 'openai:gpt-4o'
      })
      await tx.insert(aiAgentChannelBindings).values({
        id: generateUuidV7(),
        workspaceId: wsA,
        aiAgentId,
        channelType: 'widget',
        priority: 10
      })
      await tx.insert(copilotThreads).values({
        id: threadId,
        workspaceId: wsA,
        conversationId,
        userId,
        aiAgentId,
        title: 'Secret Copilot Thread A'
      })
      await tx.insert(copilotMessages).values({
        id: generateUuidV7(),
        workspaceId: wsA,
        threadId,
        role: 'user',
        contentMarkdown: 'Summarize thread A'
      })
      await tx.insert(aiMonitors).values({
        id: monitorId,
        workspaceId: wsA,
        name: 'Monitor A',
        descriptionPrompt: 'Timeout issues'
      })
      await tx.insert(aiMonitorMatches).values({
        id: generateUuidV7(),
        workspaceId: wsA,
        monitorId,
        conversationId,
        confidence: 0.9
      })
      await tx.insert(aiKbSuggestions).values({
        id: generateUuidV7(),
        workspaceId: wsA,
        aiAgentId,
        sourceConversationId: conversationId,
        question: 'How to reset SSO?',
        proposedAnswerMarkdown: 'Go to security settings.'
      })
    })

    const visibleToB = await withWorkspace({ db: clients.appDb, workspaceId: wsB }, async (tx) => ({
      bindings: await tx.select().from(aiAgentChannelBindings),
      threads: await tx.select().from(copilotThreads),
      messages: await tx.select().from(copilotMessages),
      monitors: await tx.select().from(aiMonitors),
      matches: await tx.select().from(aiMonitorMatches),
      suggestions: await tx.select().from(aiKbSuggestions)
    }))

    expect(visibleToB.bindings).toHaveLength(0)
    expect(visibleToB.threads).toHaveLength(0)
    expect(visibleToB.messages).toHaveLength(0)
    expect(visibleToB.monitors).toHaveLength(0)
    expect(visibleToB.matches).toHaveLength(0)
    expect(visibleToB.suggestions).toHaveLength(0)

    expect(await clients.appDb.select().from(aiAgentChannelBindings)).toHaveLength(0)
    expect(await clients.appDb.select().from(copilotThreads)).toHaveLength(0)
    expect(await clients.appDb.select().from(copilotMessages)).toHaveLength(0)
    expect(await clients.appDb.select().from(aiMonitors)).toHaveLength(0)
    expect(await clients.appDb.select().from(aiMonitorMatches)).toHaveLength(0)
    expect(await clients.appDb.select().from(aiKbSuggestions)).toHaveLength(0)

    await clients.adminDb.delete(users).where(eq(users.id, userId))
  })

  test('isolates M13 dimensional analytics, custom roles, sso providers, subscriptions, and credit ledger across workspaces', async () => {
    await withWorkspace({ db: clients.appDb, workspaceId: wsA }, async (tx) => {
      await tx.insert(analyticsDimensionHourly).values({
        id: generateUuidV7(),
        workspaceId: wsA,
        bucketAt: new Date('2025-01-01T00:00:00Z'),
        dimensionType: 'channel',
        dimensionKey: 'widget',
        conversationsOpened: 3
      })
      await tx.insert(analyticsDimensionDaily).values({
        id: generateUuidV7(),
        workspaceId: wsA,
        bucketAt: new Date('2025-01-01T00:00:00Z'),
        dimensionType: 'channel',
        dimensionKey: 'widget',
        conversationsOpened: 3
      })
      await tx.insert(customRoles).values({
        id: generateUuidV7(),
        workspaceId: wsA,
        name: 'RLS Role A'
      })
      await tx.insert(ssoProviders).values({
        id: generateUuidV7(),
        workspaceId: wsA,
        providerType: 'oidc',
        domain: `rls-${wsA.slice(0, 6)}.example.com`,
        issuer: 'https://idp.example.com'
      })
      await tx.insert(workspaceSubscriptions).values({
        id: generateUuidV7(),
        workspaceId: wsA,
        planTier: 'pro',
        seatLimit: 50,
        aiCreditBalance: 5000
      })
      await tx.insert(aiCreditLedger).values({
        id: generateUuidV7(),
        workspaceId: wsA,
        delta: 5000,
        reason: 'monthly_grant'
      })
    })

    const visibleToB = await withWorkspace({ db: clients.appDb, workspaceId: wsB }, async (tx) => ({
      dimHourly: await tx.select().from(analyticsDimensionHourly),
      dimDaily: await tx.select().from(analyticsDimensionDaily),
      roles: await tx.select().from(customRoles),
      sso: await tx.select().from(ssoProviders),
      subs: await tx.select().from(workspaceSubscriptions),
      ledger: await tx.select().from(aiCreditLedger)
    }))

    expect(visibleToB.dimHourly).toHaveLength(0)
    expect(visibleToB.dimDaily).toHaveLength(0)
    expect(visibleToB.roles).toHaveLength(0)
    expect(visibleToB.sso).toHaveLength(0)
    expect(visibleToB.subs).toHaveLength(0)
    expect(visibleToB.ledger).toHaveLength(0)

    expect(await clients.appDb.select().from(analyticsDimensionHourly)).toHaveLength(0)
    expect(await clients.appDb.select().from(analyticsDimensionDaily)).toHaveLength(0)
    expect(await clients.appDb.select().from(customRoles)).toHaveLength(0)
    expect(await clients.appDb.select().from(ssoProviders)).toHaveLength(0)
    expect(await clients.appDb.select().from(workspaceSubscriptions)).toHaveLength(0)
    expect(await clients.appDb.select().from(aiCreditLedger)).toHaveLength(0)
  })
})

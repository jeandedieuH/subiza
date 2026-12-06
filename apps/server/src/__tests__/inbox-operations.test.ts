import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import {
  assignmentPolicies,
  contacts,
  conversations,
  createDbClients,
  type DbClients,
  eq,
  runMigrations,
  teamMembers,
  teams,
  users,
  withWorkspace,
  workspaceMembers,
  workspaces
} from '@subiza/db'
import { generateUuidV7, toPublicId } from '@subiza/shared'
import { createInMemoryPubSub } from '../libs/pubsub'
import { RealtimeHub } from '../libs/realtime-hub'
import {
  assignConversationByPolicy,
  autoResolveIdleConversations,
  wakeExpiredSnoozedConversations
} from '../modules/automation/inbox-operations-service'
import { bulkUpdateConversations } from '../modules/conversations/conversation-actions-service'
import { createAgentTimelineEvent } from '../modules/conversations/service'
import { listAgentNotifications } from '../modules/notifications/service'

const appUrl = process.env.DATABASE_URL
const adminUrl = process.env.DATABASE_ADMIN_URL
const hasDbEnv = Boolean(appUrl && adminUrl)

describe.skipIf(!hasDbEnv)('Inbox Operations, Routing v2 & Notifications', () => {
  let clients: DbClients
  let realtimeHub: RealtimeHub
  const workspaceId = generateUuidV7()
  const teamId = generateUuidV7()
  const agentOnlineId = generateUuidV7()
  const agentOfflineId = generateUuidV7()
  const contactId = generateUuidV7()

  beforeAll(async () => {
    clients = createDbClients({
      appUrl: appUrl as string,
      adminUrl: adminUrl as string
    })
    await runMigrations({ adminPool: clients.adminPool })
    const pubsub = createInMemoryPubSub()
    await pubsub.start()
    realtimeHub = new RealtimeHub(pubsub)

    await clients.adminDb.insert(users).values([
      { id: agentOnlineId, name: 'Online Agent', email: `online-${agentOnlineId}@example.com` },
      { id: agentOfflineId, name: 'Offline Agent', email: `offline-${agentOfflineId}@example.com` }
    ])

    await withWorkspace({ db: clients.appDb, workspaceId }, async (tx) => {
      await tx.insert(workspaces).values({
        id: workspaceId,
        slug: `inbox-ops-${workspaceId.slice(0, 8)}`,
        name: 'Inbox Ops Workspace',
        hmacSecretEncrypted: 'v1:test:test:test',
        autoResolveMinutes: 60
      })
      await tx.insert(workspaceMembers).values([
        {
          workspaceId,
          userId: agentOnlineId,
          role: 'agent',
          presenceStatus: 'online',
          maxConcurrentChats: 2
        },
        {
          workspaceId,
          userId: agentOfflineId,
          role: 'agent',
          presenceStatus: 'offline',
          maxConcurrentChats: 10
        }
      ])
      await tx.insert(teams).values({
        id: teamId,
        workspaceId,
        slug: 'support',
        name: 'Support'
      })
      await tx.insert(teamMembers).values([
        { workspaceId, teamId, userId: agentOnlineId },
        { workspaceId, teamId, userId: agentOfflineId }
      ])
      await tx.insert(assignmentPolicies).values({
        id: generateUuidV7(),
        workspaceId,
        name: 'Support Capacity Policy',
        targetType: 'team',
        targetId: teamId,
        distributionMode: 'round_robin',
        queuePriority: 'earliest_created',
        respectPresence: true,
        respectCapacity: true,
        enabled: true
      })
      await tx.insert(contacts).values({
        id: contactId,
        workspaceId,
        name: 'Inbox Customer',
        primaryEmail: 'cust@example.com'
      })
    })
  })

  afterAll(async () => {
    realtimeHub?.close()
    if (clients) {
      await clients.adminDb.delete(workspaces).where(eq(workspaces.id, workspaceId))
      await clients.adminDb.delete(users).where(eq(users.id, agentOnlineId))
      await clients.adminDb.delete(users).where(eq(users.id, agentOfflineId))
      await clients.appPool.end()
      await clients.adminPool.end()
    }
  })

  test('concurrent assignment bursts respect presenceStatus and maxConcurrentChats', async () => {
    const convIds = [generateUuidV7(), generateUuidV7(), generateUuidV7(), generateUuidV7()]
    await withWorkspace({ db: clients.appDb, workspaceId }, async (tx) => {
      await tx.insert(conversations).values(
        convIds.map((id, i) => ({
          id,
          workspaceId,
          contactId,
          teamId,
          channel: 'widget',
          status: 'open',
          subject: `Burst thread ${i}`
        }))
      )
    })

    const results = await Promise.all(
      convIds.map((conversationId) =>
        assignConversationByPolicy({
          dbClients: clients,
          realtimeHub,
          workspaceId,
          conversationId,
          targetType: 'team',
          targetId: teamId
        })
      )
    )

    const assigned = results.filter((r) => r.assignedUserId !== null)
    // Only agentOnlineId is online and maxConcurrentChats = 2, so exactly 2 threads should assign.
    expect(assigned).toHaveLength(2)
    expect(assigned.every((r) => r.assignedUserId === agentOnlineId)).toBe(true)
  })

  test('snooze-wake reopens expired snoozed threads and notifies assignee', async () => {
    const snoozedId = generateUuidV7()
    await withWorkspace({ db: clients.appDb, workspaceId }, async (tx) => {
      await tx.insert(conversations).values({
        id: snoozedId,
        workspaceId,
        contactId,
        assigneeId: agentOnlineId,
        channel: 'widget',
        status: 'snoozed',
        snoozedUntil: new Date(Date.now() - 60_000),
        subject: 'Expired Snooze'
      })
    })

    const res = await wakeExpiredSnoozedConversations({
      dbClients: clients,
      realtimeHub,
      workspaceId
    })
    expect(res.woken).toBeGreaterThanOrEqual(1)

    const [updated] = await withWorkspace({ db: clients.appDb, workspaceId }, async (tx) =>
      tx.select().from(conversations).where(eq(conversations.id, snoozedId))
    )
    expect(updated?.status).toBe('open')
    expect(updated?.snoozedUntil).toBeNull()
    expect(updated?.snoozeWakeReason).toBe('timer_expired')
  })

  test('auto-resolve closes idle open conversations where agent replied last', async () => {
    const idleId = generateUuidV7()
    const twoHoursAgo = new Date(Date.now() - 120 * 60_000)
    await withWorkspace({ db: clients.appDb, workspaceId }, async (tx) => {
      await tx.insert(conversations).values({
        id: idleId,
        workspaceId,
        contactId,
        channel: 'widget',
        status: 'open',
        lastCustomerMessageAt: new Date(twoHoursAgo.getTime() - 10 * 60_000),
        lastAgentMessageAt: twoHoursAgo,
        subject: 'Idle Conversation'
      })
    })

    const res = await autoResolveIdleConversations({
      dbClients: clients,
      realtimeHub,
      workspaceId
    })
    expect(res.resolved).toBeGreaterThanOrEqual(1)

    const [updated] = await withWorkspace({ db: clients.appDb, workspaceId }, async (tx) =>
      tx.select().from(conversations).where(eq(conversations.id, idleId))
    )
    expect(updated?.status).toBe('resolved')
  })

  test('bulk update modifies 50 conversations in < 150 ms', async () => {
    const bulkIds = Array.from({ length: 50 }, () => generateUuidV7())
    await withWorkspace({ db: clients.appDb, workspaceId }, async (tx) => {
      await tx.insert(conversations).values(
        bulkIds.map((id, i) => ({
          id,
          workspaceId,
          contactId,
          channel: 'widget',
          status: 'open',
          priority: 'normal',
          subject: `Bulk ${i}`
        }))
      )
    })

    const t0 = performance.now()
    const res = await bulkUpdateConversations({
      dbClients: clients,
      realtimeHub,
      workspaceId,
      userId: agentOnlineId,
      input: {
        conversationIds: bulkIds.map((id) => toPublicId('conversation', id)),
        priority: 'urgent',
        status: 'resolved'
      }
    })
    const elapsedMs = performance.now() - t0

    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.data.updatedCount).toBe(50)
      expect(res.data.conversations.every((c) => c.priority === 'urgent')).toBe(true)
    }
    expect(elapsedMs).toBeLessThan(150)
  })

  test('@[userId] mention in internal note persists agent_notifications', async () => {
    const convId = generateUuidV7()
    await withWorkspace({ db: clients.appDb, workspaceId }, async (tx) => {
      await tx.insert(conversations).values({
        id: convId,
        workspaceId,
        contactId,
        channel: 'widget',
        status: 'open',
        subject: 'Mention Test'
      })
    })

    const env = {
      APP_URL: 'http://localhost:3001',
      BETTER_AUTH_SECRET: 'test-secret-32-chars-minimum-123456'
    } as never
    const postRes = await createAgentTimelineEvent({
      dbClients: clients,
      realtimeHub,
      env,
      workspaceId,
      conversationId: convId,
      userId: agentOnlineId,
      userName: 'Online Agent',
      input: {
        bodyMarkdown: `Hey @[${toPublicId('user', agentOfflineId)}] please review this account.`,
        visibility: 'internal'
      }
    })
    expect(postRes.ok).toBe(true)

    const notifRes = await listAgentNotifications({
      dbClients: clients,
      workspaceId,
      userId: agentOfflineId,
      limit: 20
    })
    expect(notifRes.ok).toBe(true)
    if (notifRes.ok) {
      const mention = notifRes.data.notifications.find((n) => n.kind === 'mention')
      expect(mention).toBeTruthy()
      expect(mention?.title).toContain('Online Agent mentioned you')
    }
  })
})

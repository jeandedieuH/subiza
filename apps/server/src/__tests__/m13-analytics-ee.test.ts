import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { createHmac } from 'node:crypto'
import {
  contacts,
  conversations,
  createDbClients,
  customRoles,
  type DbClients,
  eq,
  users,
  withWorkspace,
  workspaceMembers,
  workspaces
} from '@subiza/db'
import {
  type BusinessHoursConfig,
  generateUuidV7,
  planHasFeature,
  toPublicId
} from '@subiza/shared'
import { calculateBusinessDurationMs } from '@subiza/workflows'
import { createInMemoryPubSub } from '../libs/pubsub'
import { RealtimeHub } from '../libs/realtime-hub'
import {
  buildDimensionalAnalyticsCsv,
  buildOverviewAnalyticsCsv,
  escapeCsvCell
} from '../modules/analytics/csv'
import { getDimensionalAnalytics, getLiveAnalytics } from '../modules/analytics/queries'
import { rollupWorkspaceAnalytics } from '../modules/analytics/rollup'
import { listConversations } from '../modules/conversations/service'
import { canViewConversation } from '../modules/workspaces/permissions'

const BUSINESS_HOURS: BusinessHoursConfig = {
  timezone: 'UTC',
  holidays: ['2025-01-01'],
  schedule: {
    mon: [{ start: '09:00', end: '17:00' }],
    tue: [{ start: '09:00', end: '17:00' }],
    wed: [{ start: '09:00', end: '17:00' }],
    thu: [{ start: '09:00', end: '17:00' }],
    fri: [{ start: '09:00', end: '17:00' }],
    sat: [],
    sun: []
  }
}

describe('M13 dimensional analytics, RBAC visibility & /ee unit tests', () => {
  test('calculateBusinessDurationMs computes elapsed business hours across nights, weekends & holidays', () => {
    // 2025-01-02 is Thursday
    const sameDayStart = new Date('2025-01-02T10:00:00Z')
    const sameDayEnd = new Date('2025-01-02T12:30:00Z')
    expect(calculateBusinessDurationMs(sameDayStart, sameDayEnd, BUSINESS_HOURS)).toBe(150 * 60_000)

    // Overnight from Thursday 16:00 -> Friday 10:00 should count 1h + 1h = 2h
    const overnightStart = new Date('2025-01-02T16:00:00Z')
    const overnightEnd = new Date('2025-01-03T10:00:00Z')
    expect(calculateBusinessDurationMs(overnightStart, overnightEnd, BUSINESS_HOURS)).toBe(
      120 * 60_000
    )

    // Spanning New Year's Day holiday (2025-01-01 Wednesday) -> 2025-01-02 10:00 counts only Jan 2 09:00-10:00
    const holidayStart = new Date('2025-01-01T10:00:00Z')
    const holidayEnd = new Date('2025-01-02T10:00:00Z')
    expect(calculateBusinessDurationMs(holidayStart, holidayEnd, BUSINESS_HOURS)).toBe(60 * 60_000)

    // Null config falls back to calendar duration
    expect(calculateBusinessDurationMs(overnightStart, overnightEnd, null)).toBe(18 * 3600 * 1000)
  })

  test('canViewConversation enforces assigned_only, team, and channel restrictions', () => {
    const agentA = generateUuidV7()
    const agentB = generateUuidV7()
    const teamA = generateUuidV7()
    const teamB = generateUuidV7()

    const assignedOnlyPerms = {
      userId: agentA,
      conversationScope: 'assigned_only' as const,
      teamIds: [teamA],
      allowedChannelIds: []
    }
    expect(
      canViewConversation(assignedOnlyPerms, {
        assigneeId: toPublicId('user', agentA),
        teamId: toPublicId('team', teamB),
        channel: 'widget'
      })
    ).toBe(true)
    expect(
      canViewConversation(assignedOnlyPerms, {
        assigneeId: toPublicId('user', agentB),
        teamId: toPublicId('team', teamA),
        channel: 'widget'
      })
    ).toBe(false)
    expect(
      canViewConversation(assignedOnlyPerms, {
        assigneeId: null,
        teamId: null,
        channel: 'widget'
      })
    ).toBe(false)

    const channelRestrictedPerms = {
      userId: agentA,
      conversationScope: 'team' as const,
      teamIds: [teamA],
      allowedChannelIds: ['email']
    }
    expect(
      canViewConversation(channelRestrictedPerms, {
        assigneeId: toPublicId('user', agentB),
        teamId: toPublicId('team', teamA),
        channel: 'email'
      })
    ).toBe(true)
    expect(
      canViewConversation(channelRestrictedPerms, {
        assigneeId: toPublicId('user', agentA),
        teamId: toPublicId('team', teamA),
        channel: 'widget'
      })
    ).toBe(false)
  })

  test('RealtimeHub blocks conversation.updated delivery to assigned_only agent for unassigned/other-agent threads', async () => {
    const pubsub = createInMemoryPubSub()
    await pubsub.start()
    const hub = new RealtimeHub(pubsub)

    const wsId = generateUuidV7()
    const agentA = generateUuidV7()
    const agentB = generateUuidV7()
    const deliveredToA: string[] = []
    const deliveredToB: string[] = []

    hub.registerAgent({
      socket: {
        id: 'sock-a',
        send: (data) => deliveredToA.push(data),
        close: () => undefined
      },
      workspaceId: wsId,
      userId: agentA,
      userName: 'Agent A',
      permissions: {
        userId: agentA,
        conversationScope: 'assigned_only',
        teamIds: [],
        allowedChannelIds: []
      }
    })

    hub.registerAgent({
      socket: {
        id: 'sock-b',
        send: (data) => deliveredToB.push(data),
        close: () => undefined
      },
      workspaceId: wsId,
      userId: agentB,
      userName: 'Agent B',
      permissions: {
        userId: agentB,
        conversationScope: 'all',
        teamIds: [],
        allowedChannelIds: []
      }
    })

    await pubsub.publish({
      kind: 'conversation.updated',
      workspaceId: wsId,
      conversation: {
        id: toPublicId('conversation', generateUuidV7()),
        workspaceId: toPublicId('workspace', wsId),
        contactId: toPublicId('contact', generateUuidV7()),
        contactName: 'Customer',
        contactEmail: 'cust@example.com',
        channel: 'widget',
        status: 'open',
        priority: 'normal',
        assigneeId: toPublicId('user', agentB),
        assigneeName: 'Agent B',
        teamId: null,
        subject: 'Secret thread for B',
        tags: [],
        snoozedUntil: null,
        lastEventId: null,
        lastEventAt: null,
        lastEventPreview: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      }
    })

    expect(deliveredToA.length).toBe(0)
    expect(deliveredToB.length).toBe(1)

    await hub.close()
    await pubsub.close()
  })

  test('CSV export neutralizes formula cells and formats RFC 4180 rows', () => {
    expect(escapeCsvCell('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)")
    expect(escapeCsvCell('hello, "world"')).toBe('"hello, ""world"""')

    const overviewCsv = buildOverviewAnalyticsCsv({
      range: { from: '2025-01-01T00:00:00Z', to: '2025-01-02T00:00:00Z', granularity: 'day' },
      totals: {
        conversationsOpened: 5,
        conversationsResolved: 4,
        reopenedCount: 1,
        aiDeflected: 2,
        humanEscalated: 1,
        avgFirstResponseMs: 30_000,
        avgResolutionMs: 120_000,
        slaPercent: 100,
        aiDeflectionPercent: 66.7,
        aiTokensTotal: 500,
        aiCostUsd: 0.01,
        csatAverage: 4.5,
        csatCount: 2
      },
      series: [
        {
          bucketStart: '2025-01-01T00:00:00.000Z',
          channel: 'widget',
          conversationsOpened: 5,
          conversationsResolved: 4,
          reopenedCount: 1,
          aiDeflected: 2,
          humanEscalated: 1,
          avgFirstResponseMs: 30_000,
          avgResolutionMs: 120_000,
          slaPercent: 100,
          aiDeflectionPercent: 66.7,
          aiTokensTotal: 500,
          aiCostUsd: 0.01,
          csatAverage: 4.5,
          csatCount: 2
        }
      ]
    })
    expect(overviewCsv).toContain('bucket_start,channel,conversations_opened')
    expect(overviewCsv).toContain('2025-01-01T00:00:00.000Z,widget,5,4,1')

    const dimCsv = buildDimensionalAnalyticsCsv({
      dimensionType: 'agent',
      hoursMode: 'business',
      range: { from: '2025-01-01T00:00:00Z', to: '2025-01-02T00:00:00Z', granularity: 'day' },
      rows: [
        {
          dimensionKey: 'agent-1',
          displayName: 'Ada, Lovelace',
          conversationsOpened: 3,
          conversationsResolved: 3,
          reopenedCount: 0,
          avgFirstResponseMs: 1000,
          avgResolutionMs: 5000,
          slaMetCount: 3,
          slaBreachCount: 0,
          slaPercent: 100,
          aiResolvedCount: 0,
          aiHandedOffCount: 0,
          csatAverage: 5,
          csatCount: 1
        }
      ]
    })
    expect(dimCsv).toContain('agent,agent-1,"Ada, Lovelace",business,3,3,0')
  })

  test('Enterprise Polar webhook HMAC and SSO state signing verify valid payloads and reject tampering', async () => {
    const polarModPath = '../../../../ee/src/billing/polar.ts'
    const ssoModPath = '../../../../ee/src/sso/state.ts'
    const { verifyPolarWebhookSignature } = (await import(polarModPath)) as {
      verifyPolarWebhookSignature: (input: {
        payload: string
        webhookId: string | null
        timestamp: string | null
        signatureHeader: string | null
        secret: string
        toleranceSeconds?: number
      }) => boolean
    }
    const { signSsoState, verifySsoState } = (await import(ssoModPath)) as {
      signSsoState: (payload: Record<string, unknown>, secret: string) => string
      verifySsoState: <T extends Record<string, unknown>>(state: string, secret: string) => T | null
    }

    const rawSecret = Buffer.from('polar-webhook-test-secret')
    const secret = `whsec_${rawSecret.toString('base64')}`
    const payload = JSON.stringify({ id: 'evt_1', type: 'subscription.updated' })
    const webhookId = 'msg_test_123'
    const nowSec = Math.floor(Date.now() / 1000)
    const timestamp = String(nowSec)
    const signedPayload = `${webhookId}.${timestamp}.${payload}`
    const signature = createHmac('sha256', rawSecret).update(signedPayload).digest('base64')

    expect(
      verifyPolarWebhookSignature({
        payload,
        webhookId,
        timestamp,
        signatureHeader: `v1,${signature}`,
        secret
      })
    ).toBe(true)
    expect(
      verifyPolarWebhookSignature({
        payload,
        webhookId,
        timestamp,
        signatureHeader: 'v1,AAAA',
        secret
      })
    ).toBe(false)
    expect(
      verifyPolarWebhookSignature({
        payload,
        webhookId,
        timestamp: String(nowSec - 3600),
        signatureHeader: `v1,${signature}`,
        secret
      })
    ).toBe(false)

    const ssoState = signSsoState({ providerId: 'p1', exp: 9999999999999 }, 'sso-secret')
    expect(verifySsoState<{ providerId: string }>(ssoState, 'sso-secret')?.providerId).toBe('p1')
    expect(verifySsoState(`${ssoState}tampered`, 'sso-secret')).toBeNull()

    const { loadEnterprisePlugins } = await import('../libs/ee-loader')
    const { Elysia } = await import('elysia')
    const eeApp = new Elysia()
    await loadEnterprisePlugins({
      app: eeApp,
      dbClients: {} as never,
      auth: {} as never,
      authPlugin: new Elysia() as never,
      keyConfig: { currentKeyHex: '0'.repeat(64), currentVersion: 'v1' } as never,
      env: {
        APP_URL: 'http://localhost:3001',
        PLATFORM_URL: 'http://localhost:3000',
        BETTER_AUTH_SECRET: '0'.repeat(32),
        NODE_ENV: 'test'
      } as never,
      licenseKey: 'subiza-ee-test-key',
      logger: {
        info: () => undefined,
        warn: () => undefined,
        error: () => undefined,
        debug: () => undefined
      } as never
    })
    const statusRes = await eeApp.handle(new Request('http://localhost/api/v1/ee/status'))
    expect(statusRes.status).toBe(200)
    const statusJson = (await statusRes.json()) as { enabled: boolean; features: string[] }
    expect(statusJson.enabled).toBe(true)
    // Self-hosted EE enables SSO and custom roles; Cloud billing mounts only in cloud mode.
    expect(statusJson.features).toEqual(['custom_roles', 'sso'])

    const cloudEeApp = new Elysia()
    await loadEnterprisePlugins({
      app: cloudEeApp,
      dbClients: {} as never,
      auth: {} as never,
      authPlugin: new Elysia() as never,
      keyConfig: { currentKeyHex: '0'.repeat(64), currentVersion: 'v1' } as never,
      env: {
        APP_URL: 'http://localhost:3001',
        PLATFORM_URL: 'http://localhost:3000',
        BETTER_AUTH_SECRET: '0'.repeat(32),
        SUBIZA_DEPLOYMENT_MODE: 'cloud',
        NODE_ENV: 'test'
      } as never,
      licenseKey: 'subiza-ee-test-key',
      logger: {
        info: () => undefined,
        warn: () => undefined,
        error: () => undefined,
        debug: () => undefined
      } as never
    })
    const cloudStatusRes = await cloudEeApp.handle(new Request('http://localhost/api/v1/ee/status'))
    expect(cloudStatusRes.status).toBe(200)
    const cloudStatusJson = (await cloudStatusRes.json()) as {
      enabled: boolean
      features: string[]
    }
    expect(cloudStatusJson.features).toEqual(['custom_roles', 'sso', 'billing'])
  })

  test('verifySamlResponse rejects DTD/XXE and unsigned assertions', async () => {
    const { verifySamlResponse } = await import('../../../../ee/src/sso/saml')
    const dtdXml =
      '<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol"/>'
    const dtdResult = verifySamlResponse({
      samlResponseBase64: Buffer.from(dtdXml, 'utf8').toString('base64'),
      idpCertificatePem: '-----BEGIN CERTIFICATE-----\nINVALID\n-----END CERTIFICATE-----',
      expectedIssuer: 'https://idp.example.com',
      expectedAudience: 'https://app.example.com',
      expectedInResponseTo: null,
      expectedDomain: 'example.com'
    })
    expect(dtdResult.ok).toBe(false)

    const unsignedXml =
      '<samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion"><samlp:Status><samlp:StatusCode Value="urn:oasis:names:tc:SAML:2.0:status:Success"/></samlp:Status><saml:Assertion><saml:Issuer>https://idp.example.com</saml:Issuer></saml:Assertion></samlp:Response>'
    const unsignedResult = verifySamlResponse({
      samlResponseBase64: Buffer.from(unsignedXml, 'utf8').toString('base64'),
      idpCertificatePem: '-----BEGIN CERTIFICATE-----\nINVALID\n-----END CERTIFICATE-----',
      expectedIssuer: 'https://idp.example.com',
      expectedAudience: 'https://app.example.com',
      expectedInResponseTo: null,
      expectedDomain: 'example.com'
    })
    expect(unsignedResult.ok).toBe(false)
  })

  test('Cloud plan feature matrix matches pricing claims', () => {
    expect(planHasFeature('free', 'aiByok')).toBe(false)
    expect(planHasFeature('free', 'helpCenter')).toBe(false)
    expect(planHasFeature('starter', 'aiByok')).toBe(true)
    expect(planHasFeature('starter', 'aiManaged')).toBe(true)
    expect(planHasFeature('starter', 'workflows')).toBe(false)
    expect(planHasFeature('growth', 'workflows')).toBe(true)
    expect(planHasFeature('growth', 'teamRouting')).toBe(false)
    expect(planHasFeature('scale', 'teamRouting')).toBe(true)
    expect(planHasFeature('scale', 'privatePortals')).toBe(true)
    expect(planHasFeature('scale', 'whiteLabel')).toBe(true)
    expect(planHasFeature('scale', 'sso')).toBe(false)
    expect(planHasFeature('scale', 'customRoles')).toBe(false)
    expect(planHasFeature('enterprise', 'sso')).toBe(true)
    expect(planHasFeature('enterprise', 'customRoles')).toBe(true)
  })
})

const appUrl = process.env.DATABASE_URL
const adminUrl = process.env.DATABASE_ADMIN_URL
const hasDbEnv = Boolean(appUrl && adminUrl)

describe.skipIf(!hasDbEnv)(
  'M13 dimensional analytics & custom RBAC search isolation (PostgreSQL)',
  () => {
    let clients: DbClients
    const wsId = generateUuidV7()
    const agentA = generateUuidV7()
    const agentB = generateUuidV7()
    const contactId = generateUuidV7()
    const roleId = generateUuidV7()

    beforeAll(async () => {
      clients = createDbClients({ appUrl: appUrl as string, adminUrl: adminUrl as string })

      await clients.adminDb.insert(users).values([
        { id: agentA, name: 'M13 Agent A', email: `m13-a-${agentA}@example.com` },
        { id: agentB, name: 'M13 Agent B', email: `m13-b-${agentB}@example.com` }
      ])

      await withWorkspace({ db: clients.appDb, workspaceId: wsId }, async (tx) => {
        await tx.insert(workspaces).values({
          id: wsId,
          slug: `m13-test-${wsId.slice(0, 8)}`,
          name: 'M13 Analytics Workspace',
          hmacSecretEncrypted: 'v1:test:test:test',
          businessHoursJson: BUSINESS_HOURS
        })
        await tx.insert(customRoles).values({
          id: roleId,
          workspaceId: wsId,
          name: 'Restricted Tier 1',
          permissionsJson: {
            conversationScope: 'assigned_only',
            allowedChannelIds: [],
            contactsAccess: 'read',
            reportsAccess: true,
            kbAccess: 'read',
            workflowsAccess: false,
            channelsAccess: false,
            settingsAccess: false
          }
        })
        await tx.insert(workspaceMembers).values([
          { workspaceId: wsId, userId: agentA, role: 'agent', customRoleId: roleId },
          { workspaceId: wsId, userId: agentB, role: 'agent' }
        ])
        await tx.insert(contacts).values({ id: contactId, workspaceId: wsId, name: 'M13 Customer' })

        await tx.insert(conversations).values([
          {
            id: generateUuidV7(),
            workspaceId: wsId,
            contactId,
            channel: 'widget',
            status: 'resolved',
            assigneeId: agentA,
            subject: 'Alpha Refund',
            tagsText: ['billing'],
            reopenedCount: 1,
            createdAt: new Date('2025-01-02T16:00:00Z'),
            firstRespondedAt: new Date('2025-01-03T10:00:00Z'),
            resolvedAt: new Date('2025-01-03T11:00:00Z')
          },
          {
            id: generateUuidV7(),
            workspaceId: wsId,
            contactId,
            channel: 'email',
            status: 'open',
            assigneeId: agentB,
            subject: 'Beta Secret Invoice',
            tagsText: ['vip'],
            createdAt: new Date('2025-01-03T10:00:00Z')
          }
        ])
      })
    })

    afterAll(async () => {
      if (!clients) return
      await clients.adminDb.delete(workspaces).where(eq(workspaces.id, wsId))
      await clients.adminDb.delete(users).where(eq(users.id, agentA))
      await clients.adminDb.delete(users).where(eq(users.id, agentB))
      await clients.close()
    })

    test('rolls up dimensional metrics with business-hours vs calendar-hours FRT and live view', async () => {
      await rollupWorkspaceAnalytics({ dbClients: clients, workspaceId: wsId })

      const bizReport = await getDimensionalAnalytics({
        dbClients: clients,
        workspaceId: wsId,
        query: {
          dimensionType: 'agent',
          from: '2025-01-01T00:00:00.000Z',
          to: '2025-01-05T00:00:00.000Z',
          granularity: 'day',
          hoursMode: 'business'
        }
      })
      const rowA = bizReport.rows.find((r) => r.dimensionKey === agentA)
      expect(rowA).toBeDefined()
      expect(rowA?.reopenedCount).toBe(1)
      // Overnight 16:00 -> 10:00 business hours = 2h = 7,200,000 ms (vs 18h calendar)
      expect(rowA?.avgFirstResponseMs).toBe(7_200_000)

      const live = await getLiveAnalytics({ dbClients: clients, workspaceId: wsId })
      expect(live.counts.open).toBe(1)
      expect(live.agents.length).toBe(2)
    })

    test('assigned_only custom role cannot retrieve another agent conversation via search', async () => {
      const res = await listConversations({
        dbClients: clients,
        workspaceId: wsId,
        userId: agentA,
        query: {
          view: 'all_open',
          search: 'Beta Secret Invoice',
          limit: 20,
          sortBy: 'last_event_at',
          sortDir: 'desc'
        }
      })
      expect(res.ok).toBe(true)
      if (res.ok) {
        expect(res.data.conversations).toHaveLength(0)
      }

      const resB = await listConversations({
        dbClients: clients,
        workspaceId: wsId,
        userId: agentB,
        query: {
          view: 'all_open',
          search: 'Beta Secret Invoice',
          limit: 20,
          sortBy: 'last_event_at',
          sortDir: 'desc'
        }
      })
      expect(resB.ok).toBe(true)
      if (resB.ok) {
        expect(resB.data.conversations).toHaveLength(1)
      }
    })
  }
)

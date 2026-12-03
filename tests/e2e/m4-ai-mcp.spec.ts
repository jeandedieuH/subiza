import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { type APIRequestContext, expect, test } from '@playwright/test'

const hasServer = Boolean(process.env.E2E_BASE_URL || process.env.DATABASE_URL)
const OWNER_EMAIL = process.env.E2E_OWNER_EMAIL ?? 'e2e-ai@subiza.dev'
const OWNER_PASSWORD = process.env.E2E_OWNER_PASSWORD ?? 'SuperSecurePassword123!'
const MCP_SERVER_NAME = 'Playwright billing tools'

test.describe.configure({ mode: 'serial' })

async function listen(server: Server): Promise<number> {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return (server.address() as AddressInfo).port
}

function jsonRpcResult(id: unknown, result: unknown) {
  return { jsonrpc: '2.0', id, result }
}

async function startMockMcpServer() {
  const calls: Array<{ name: string; arguments: unknown }> = []
  const server = createServer(async (req, res) => {
    if (req.method !== 'POST') {
      res.writeHead(405).end()
      return
    }
    const body = JSON.parse(
      await new Promise<string>((resolve) => {
        let data = ''
        req.on('data', (chunk) => (data += chunk))
        req.on('end', () => resolve(data))
      })
    ) as { id?: unknown; method?: string; params?: { name?: string; arguments?: unknown } }

    if (body.id === undefined || body.id === null) {
      res.writeHead(202).end()
      return
    }

    let result: unknown
    if (body.method === 'initialize') {
      result = {
        protocolVersion: '2025-03-26',
        capabilities: { tools: {} },
        serverInfo: { name: 'playwright-mcp', version: '1.0.0' }
      }
    } else if (body.method === 'tools/list') {
      result = {
        tools: [
          {
            name: 'refund_order',
            description: 'Refunds a customer order',
            inputSchema: {
              type: 'object',
              properties: { orderId: { type: 'string' }, amount: { type: 'number' } },
              required: ['orderId', 'amount']
            },
            annotations: {}
          }
        ]
      }
    } else if (body.method === 'tools/call') {
      calls.push({ name: body.params?.name ?? '', arguments: body.params?.arguments })
      result = {
        content: [
          { type: 'text', text: `refunded ${JSON.stringify(body.params?.arguments ?? {})}` }
        ],
        isError: false
      }
    } else {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(
        JSON.stringify({
          jsonrpc: '2.0',
          id: body.id,
          error: { code: -32601, message: 'not implemented' }
        })
      )
      return
    }

    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify(jsonRpcResult(body.id, result)))
  })
  const port = await listen(server)
  return { server, port, calls }
}

async function startMockAiServer() {
  const server = createServer(async (req, res) => {
    const body = JSON.parse(
      await new Promise<string>((resolve) => {
        let data = ''
        req.on('data', (chunk) => (data += chunk))
        req.on('end', () => resolve(data))
      })
    ) as { model?: string; messages?: Array<{ role: string; content: string }> }

    const system = body.messages?.find((message) => message.role === 'system')?.content ?? ''
    const user = body.messages?.find((message) => message.role === 'user')?.content ?? ''
    let object: Record<string, unknown>
    if (system.includes('Classify the latest customer message')) {
      object = {
        intent: user.includes('refund order') ? 'action_request' : 'knowledge_question',
        urgency: 'normal',
        sentiment: 'neutral',
        language: 'en',
        requiresKnowledge: true,
        requiresHuman: user.includes('human please')
      }
    } else {
      const citations = [
        ...user.matchAll(/chunkId="([^"]+)" articleId="([^"]+)" title="([^"]+)"/g)
      ].map((match) => ({
        chunkId: match[1],
        articleId: match[2],
        title: match[3],
        excerpt: 'Refunds are available within 30 days.'
      }))
      const wantsTool = user.includes('refund order') && !user.includes('<tool_results>')
      const refundToolServerId = [
        ...user.matchAll(/<tool serverId="([^"]+)" serverName="([^"]+)" name="refund_order"/g)
      ].find((match) => match[2] === MCP_SERVER_NAME)?.[1]
      const lowConfidence = user.includes('unclear edge case')
      object = {
        replyMarkdown: lowConfidence
          ? null
          : wantsTool
            ? null
            : 'Yes, refunds are available within 30 days [1].',
        confidence: lowConfidence ? 0.2 : 0.95,
        citations,
        sentiment: 'neutral',
        detectedLanguage: 'en',
        escalate: lowConfidence || user.includes('human please'),
        escalationReason:
          lowConfidence || user.includes('human please')
            ? 'Low confidence or requested human'
            : null,
        internalSummary: [
          'Customer asked a support question',
          'Relevant policy was retrieved',
          'Human handoff context is pinned'
        ],
        toolCalls: wantsTool
          ? [
              {
                // Mirrors a well-formed model response: MCP tools are ambiguous across
                // servers unless the selected serverId is preserved.
                serverId: refundToolServerId,
                toolName: 'refund_order',
                arguments: { orderId: 'order-123', amount: 42.5 }
              }
            ]
          : []
      }
    }

    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(
      JSON.stringify({
        id: 'chatcmpl-e2e',
        object: 'chat.completion',
        created: 0,
        model: body.model,
        choices: [
          {
            index: 0,
            message: { role: 'assistant', content: JSON.stringify(object) },
            finish_reason: 'stop'
          }
        ],
        usage: { prompt_tokens: 20, completion_tokens: 20, total_tokens: 40 }
      })
    )
  })
  const port = await listen(server)
  return { server, port }
}

async function signInOrInitialize(request: APIRequestContext): Promise<string> {
  const statusResponse = await request.get('/api/v1/setup/status')
  const status = (await statusResponse.json()) as { initialized: boolean }
  if (!status.initialized) {
    const response = await request.post('/api/v1/setup/initialize', {
      data: {
        ownerName: 'E2E AI Admin',
        ownerEmail: OWNER_EMAIL,
        ownerPassword: OWNER_PASSWORD,
        workspaceName: 'E2E AI Workspace',
        workspaceSlug: 'e2e-ai-workspace'
      }
    })
    expect(response.status()).toBe(201)
    return ((await response.json()) as { workspace: { id: string } }).workspace.id
  }

  const login = await request.post('/api/auth/sign-in/email', {
    data: { email: OWNER_EMAIL, password: OWNER_PASSWORD }
  })
  expect(login.ok()).toBeTruthy()
  const workspaces = await request.get('/api/v1/workspaces')
  expect(workspaces.ok()).toBeTruthy()
  const payload = (await workspaces.json()) as { workspaces: Array<{ id: string }> }
  expect(payload.workspaces.length).toBeGreaterThan(0)
  return payload.workspaces[0]?.id ?? ''
}

async function configureKnowledgeAndAi(
  request: APIRequestContext,
  workspaceId: string,
  aiPort: number
) {
  const aiConfig = await request.put(`/api/v1/workspaces/${workspaceId}/ai/config`, {
    data: { providers: { ollama: { enabled: true, baseUrl: `http://127.0.0.1:${aiPort}/v1` } } }
  })
  expect(aiConfig.ok()).toBeTruthy()
  const agent = await request.put(`/api/v1/workspaces/${workspaceId}/ai/agent`, {
    data: {
      autonomyMode: 'autonomous',
      routerModel: 'ollama:e2e-model',
      agentModel: 'ollama:e2e-model',
      copilotModel: 'ollama:e2e-model',
      confidenceThreshold: 0.75,
      systemPrompt: '',
      piiRedactionEnabled: true,
      topicRules: {}
    }
  })
  expect(agent.ok()).toBeTruthy()

  const collection = await request.post(`/api/v1/workspaces/${workspaceId}/kb/collections`, {
    data: { title: `Policies ${Date.now()}`, visibility: 'public', locale: 'en', sortOrder: 0 }
  })
  expect(collection.status()).toBe(201)
  const collectionId = ((await collection.json()) as { collection: { id: string } }).collection.id
  const article = await request.post(`/api/v1/workspaces/${workspaceId}/kb/articles`, {
    data: {
      collectionId,
      title: 'Refund policy',
      contentMarkdown:
        '# Refund policy\n\nCustomers can request a refund within 30 days of purchase.',
      status: 'published',
      locale: 'en'
    }
  })
  expect(article.status()).toBe(201)

  await expect
    .poll(
      async () => {
        const search = await request.post(`/api/v1/workspaces/${workspaceId}/kb/search`, {
          data: { query: 'refund', limit: 5, includePrivate: true }
        })
        return search.ok() ? ((await search.json()) as { results: unknown[] }).results.length : 0
      },
      { timeout: 35_000 }
    )
    .toBeGreaterThan(0)
}

async function sendWidgetMessage(request: APIRequestContext, workspaceId: string, body: string) {
  const init = await request.post('/api/v1/widget/init', {
    data: { workspaceId, name: 'E2E Customer', email: `customer-${Date.now()}@example.com` }
  })
  expect(init.ok()).toBeTruthy()
  const session = (await init.json()) as { sessionToken: string; conversationId: string | null }
  const message = await request.post('/api/v1/widget/messages', {
    headers: { authorization: `Bearer ${session.sessionToken}` },
    data: { bodyMarkdown: body }
  })
  expect(message.status()).toBe(201)
  return ((await message.json()) as { conversationId: string }).conversationId
}

async function deleteMcpServersByName(
  request: APIRequestContext,
  workspaceId: string,
  name: string
) {
  const response = await request.get(`/api/v1/workspaces/${workspaceId}/mcp/servers`)
  expect(response.ok()).toBeTruthy()
  const payload = (await response.json()) as { servers: Array<{ id: string; name: string }> }

  // Live E2E runs share the same database, so remove prior mock registrations whose
  // ephemeral ports are now dead. Otherwise duplicate tool names can route to stale servers.
  for (const server of payload.servers.filter((item) => item.name === name)) {
    const deleted = await request.delete(
      `/api/v1/workspaces/${workspaceId}/mcp/servers/${server.id}`
    )
    expect(deleted.ok()).toBeTruthy()
  }
}

async function waitForTimelineEvent(
  request: APIRequestContext,
  workspaceId: string,
  conversationId: string,
  predicate: (event: Record<string, unknown>) => boolean
) {
  let events: Array<Record<string, unknown>> = []
  await expect
    .poll(
      async () => {
        const detail = await request.get(
          `/api/v1/workspaces/${workspaceId}/conversations/${conversationId}`
        )
        if (!detail.ok()) return false
        const payload = (await detail.json()) as { events: Array<Record<string, unknown>> }
        events = payload.events
        return payload.events.some(predicate)
      },
      { timeout: 35_000 }
    )
    .toBe(true)
  return events
}

test.describe('M4 AI Engine & MCP Tool Runner E2E', () => {
  test.skip(!hasServer, 'Requires running Subiza server + Postgres (E2E_BASE_URL)')

  let aiMock: Awaited<ReturnType<typeof startMockAiServer>>
  let mcpMock: Awaited<ReturnType<typeof startMockMcpServer>>
  let workspaceId = ''

  test.beforeAll(async ({ request }) => {
    aiMock = await startMockAiServer()
    mcpMock = await startMockMcpServer()
    workspaceId = await signInOrInitialize(request)
    await configureKnowledgeAndAi(request, workspaceId, aiMock.port)
  })

  test.beforeEach(async ({ request }) => {
    // Playwright isolates the request fixture per test, so the beforeAll
    // login cookie is not shared. Re-authenticate each test-local context.
    workspaceId = await signInOrInitialize(request)
  })

  test.afterAll(() => {
    aiMock.server.close()
    mcpMock.server.close()
  })

  test('autonomously answers a grounded question with citations and a trace', async ({
    request
  }) => {
    const conversationId = await sendWidgetMessage(request, workspaceId, 'refund')
    const events = await waitForTimelineEvent(
      request,
      workspaceId,
      conversationId,
      (event) => event.actorType === 'ai_agent' && event.eventType === 'message'
    )
    const reply = events.find(
      (event) => event.actorType === 'ai_agent' && event.eventType === 'message'
    )
    expect(String(reply?.bodyMarkdown)).toContain('30 days')
    expect(
      (reply?.channelMeta as { citations?: unknown[] } | undefined)?.citations?.length
    ).toBeGreaterThan(0)
    expect(events.some((event) => event.eventType === 'ai_trace')).toBe(true)
  })

  test('low confidence escalates without a public answer and pins a three-bullet internal summary', async ({
    request
  }) => {
    const conversationId = await sendWidgetMessage(
      request,
      workspaceId,
      'This is an unclear edge case'
    )
    const events = await waitForTimelineEvent(
      request,
      workspaceId,
      conversationId,
      (event) => event.actorType === 'ai_agent' && event.eventType === 'internal_note'
    )
    const note = events.find(
      (event) => event.actorType === 'ai_agent' && event.eventType === 'internal_note'
    )
    expect(String(note?.bodyMarkdown)).toContain('AI handoff summary')
    expect(String(note?.bodyMarkdown)).toContain('Low confidence')
    expect(
      events.some((event) => event.actorType === 'ai_agent' && event.eventType === 'message')
    ).toBe(false)
  })

  test('require_approval MCP execution pauses, executes after approval, and resumes the AI turn', async ({
    request
  }) => {
    await deleteMcpServersByName(request, workspaceId, MCP_SERVER_NAME)
    const create = await request.post(`/api/v1/workspaces/${workspaceId}/mcp/servers`, {
      data: {
        name: MCP_SERVER_NAME,
        transport: 'streamable_http',
        endpointUrl: `http://127.0.0.1:${mcpMock.port}/mcp`,
        authHeaders: {},
        toolPolicies: { refund_order: 'require_approval' },
        argGuardrails: {
          refund_order: {
            orderId: { type: 'string', required: true },
            amount: { type: 'number', min: 0.01, max: 100, required: true }
          }
        }
      }
    })
    expect(create.status()).toBe(201)
    const serverId = ((await create.json()) as { server: { id: string } }).server.id
    const sync = await request.post(
      `/api/v1/workspaces/${workspaceId}/mcp/servers/${serverId}/sync`
    )
    expect(sync.ok()).toBeTruthy()

    const conversationId = await sendWidgetMessage(
      request,
      workspaceId,
      'please refund order order-123'
    )
    const events = await waitForTimelineEvent(
      request,
      workspaceId,
      conversationId,
      (event) => event.eventType === 'tool_approval_request'
    )
    const approvalEvent = events.find((event) => event.eventType === 'tool_approval_request')
    const approvalId = (approvalEvent?.channelMeta as { approvalId?: string } | undefined)
      ?.approvalId
    expect(approvalId).toBeTruthy()
    expect(
      events.some((event) => event.actorType === 'ai_agent' && event.eventType === 'message')
    ).toBe(false)
    expect(mcpMock.calls).toHaveLength(0)

    const approve = await request.post(
      `/api/v1/workspaces/${workspaceId}/mcp/approvals/${approvalId}/approve`,
      {
        data: {}
      }
    )
    expect(approve.ok()).toBeTruthy()
    await expect.poll(() => mcpMock.calls.length, { timeout: 10_000 }).toBe(1)
    expect(mcpMock.calls[0]?.name).toBe('refund_order')

    await waitForTimelineEvent(
      request,
      workspaceId,
      conversationId,
      (event) => event.eventType === 'tool_approval_resolution'
    )
  })
})

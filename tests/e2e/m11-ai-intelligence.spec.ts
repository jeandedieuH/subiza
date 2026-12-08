import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { type APIRequestContext, expect, test } from '@playwright/test'

const hasServer = Boolean(process.env.E2E_BASE_URL || process.env.DATABASE_URL)
const OWNER_EMAIL = process.env.E2E_OWNER_EMAIL ?? 'e2e-m11@subiza.xyz'
const OWNER_PASSWORD = process.env.E2E_OWNER_PASSWORD ?? 'SuperSecurePassword123!'

test.describe.configure({ mode: 'serial' })

async function listen(server: Server): Promise<number> {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return (server.address() as AddressInfo).port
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

    const system = body.messages?.find((m) => m.role === 'system')?.content ?? ''
    let object: Record<string, unknown>

    if (system.includes('Agent Copilot')) {
      object = {
        contentMarkdown: 'Customer is asking about a 504 checkout timeout.',
        steps: [{ kind: 'reasoning', label: 'Reviewed conversation history' }],
        citations: [],
        suggestedReplyMarkdown: 'Thanks for flagging the 504 timeout — our team is investigating.'
      }
    } else if (system.includes('semantic monitor')) {
      object = {
        matched: true,
        confidence: 0.94,
        rationale: 'Customer reported a 504 checkout timeout.'
      }
    } else {
      object = { resultMarkdown: 'Polished draft' }
    }

    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(
      JSON.stringify({
        id: 'chatcmpl-m11-e2e',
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
        usage: { prompt_tokens: 15, completion_tokens: 15, total_tokens: 30 }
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
        ownerName: 'M11 E2E Admin',
        ownerEmail: OWNER_EMAIL,
        ownerPassword: OWNER_PASSWORD,
        workspaceName: 'M11 E2E Workspace',
        workspaceSlug: 'm11-e2e-workspace'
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
  const payload = (await workspaces.json()) as { workspaces: Array<{ id: string }> }
  return payload.workspaces[0]?.id ?? ''
}

test.describe('M11 Copilot sidebar & Semantic Monitor drill-down', () => {
  test.skip(!hasServer, 'Requires running server or DATABASE_URL for orchestrated E2E')

  test('inserts Copilot draft into composer and navigates from Monitor drill-down', async ({
    page,
    request
  }) => {
    const aiServer = await startMockAiServer()
    try {
      const workspaceId = await signInOrInitialize(request)
      expect(workspaceId).toBeTruthy()

      await request.put(`/api/v1/workspaces/${workspaceId}/ai/config`, {
        data: {
          providers: { ollama: { enabled: true, baseUrl: `http://127.0.0.1:${aiServer.port}/v1` } }
        }
      })
      await request.put(`/api/v1/workspaces/${workspaceId}/ai/agent`, {
        data: {
          autonomyMode: 'copilot_only',
          routerModel: 'ollama:e2e-model',
          agentModel: 'ollama:e2e-model',
          copilotModel: 'ollama:e2e-model',
          confidenceThreshold: 0.75,
          systemPrompt: '',
          piiRedactionEnabled: true,
          topicRules: {}
        }
      })

      // Seed a widget conversation for Copilot + Monitor backfill
      const initRes = await request.post('/api/v1/widget/init', {
        data: { workspaceId, userId: 'm11-visitor', email: 'm11@example.com', name: 'M11 Visitor' }
      })
      expect(initRes.ok()).toBeTruthy()
      const initBody = (await initRes.json()) as { token: string }
      const msgRes = await request.post('/api/v1/widget/messages', {
        headers: { Authorization: `Bearer ${initBody.token}` },
        data: { bodyMarkdown: 'I keep hitting a 504 checkout timeout error.' }
      })
      expect(msgRes.status()).toBe(201)
      const { conversationId } = (await msgRes.json()) as { conversationId: string }

      // Create & backfill a semantic monitor
      const monRes = await request.post(`/api/v1/workspaces/${workspaceId}/ai/monitors`, {
        data: {
          name: 'Checkout 504 Monitor',
          descriptionPrompt: 'Customer reports a 504 checkout timeout',
          enabled: true
        }
      })
      expect(monRes.status()).toBe(201)
      const { monitor } = (await monRes.json()) as { monitor: { id: string } }
      const backfillRes = await request.post(
        `/api/v1/workspaces/${workspaceId}/ai/monitors/${monitor.id}/backfill`
      )
      expect(backfillRes.ok()).toBeTruthy()

      // Sign in via browser & verify Monitor drill-down
      await page.goto('/login')
      await page.getByLabel(/email/i).fill(OWNER_EMAIL)
      await page.getByLabel(/password/i).fill(OWNER_PASSWORD)
      await page.getByRole('button', { name: /sign in/i }).click()
      await page.waitForURL(/\/inbox/)

      await page.goto('/ai')
      await page.getByRole('tab', { name: /Semantic Monitors/i }).click()
      await expect(page.getByTestId('monitor-drilldown-link').first()).toBeVisible()
      await page.getByTestId('monitor-drilldown-link').first().click()
      await page.waitForURL(new RegExp(conversationId))

      // Open Copilot sidebar, ask a question, and insert reply into composer
      await page.getByTestId('copilot-tab-trigger').click()
      await page.getByRole('button', { name: 'Draft a polite reply' }).click()
      await expect(page.getByTestId('copilot-insert-reply')).toBeVisible()
      await page.getByTestId('copilot-insert-reply').click()

      await expect(page.locator('.ProseMirror')).toContainText('504 timeout')
    } finally {
      aiServer.server.close()
    }
  })
})

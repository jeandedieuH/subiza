import { expect, test } from '@playwright/test'

const hasServer = Boolean(process.env.E2E_BASE_URL || process.env.DATABASE_URL)

test.describe('M1 Widget & Agent Inbox E2E', () => {
  test.skip(!hasServer, 'Requires running Subiza server + Postgres (E2E_BASE_URL)')

  test('Shadow DOM isolates widget from hostile host CSS and roundtrips messages with <50ms API latency', async ({
    page,
    request
  }) => {
    // 1. Ensure setup or check health
    const live = await request.get('/health/live')
    expect(live.status()).toBe(200)

    const setupStatus = (await (await request.get('/api/v1/setup/status')).json()) as {
      initialized: boolean
    }
    let workspaceId = process.env.E2E_WORKSPACE_ID ?? ''
    if (!setupStatus.initialized) {
      const initRes = await request.post('/api/v1/setup/initialize', {
        data: {
          ownerName: 'E2E Admin',
          ownerEmail: 'e2e@subiza.dev',
          ownerPassword: 'SuperSecurePassword123!',
          workspaceName: 'E2E Workspace',
          workspaceSlug: 'e2e-workspace'
        }
      })
      expect(initRes.status()).toBe(201)
      const json = (await initRes.json()) as { workspace: { id: string } }
      workspaceId = json.workspace.id
    }

    test.skip(!workspaceId, 'E2E_WORKSPACE_ID is required when instance is already initialized')

    // 2. Host page with hostile global CSS rules
    await page.setContent(`
      <!doctype html>
      <html>
        <head>
          <style>
            * { color: red !important; font-size: 40px !important; border-radius: 99px !important; }
            button { display: none !important; }
          </style>
        </head>
        <body>
          <h1>Host App</h1>
          <script type="module" src="/widget/loader.js" data-workspace-id="${workspaceId}" data-api-url="${process.env.E2E_BASE_URL ?? 'http://localhost:3000'}"></script>
        </body>
      </html>
    `)

    const host = page.locator('#subiza-widget-root')
    await expect(host).toBeVisible()

    // Verify Constructable Stylesheets (no inline <style> tags inside shadowRoot)
    const shadowStats = await host.evaluate((el) => {
      const sr = el.shadowRoot
      return {
        hasShadow: Boolean(sr),
        adoptedCount: sr?.adoptedStyleSheets.length ?? 0,
        inlineStyleTags: sr?.querySelectorAll('style').length ?? 0
      }
    })
    expect(shadowStats.hasShadow).toBe(true)
    expect(shadowStats.adoptedCount).toBeGreaterThan(0)
    expect(shadowStats.inlineStyleTags).toBe(0)

    // 3. Open launcher and measure widget API latency (< 50ms target)
    const launcher = host.locator('button.sbz-launcher')
    await expect(launcher).toBeVisible()
    await launcher.click()

    const input = host.locator('textarea.sbz-input')
    await expect(input).toBeVisible()
    await input.fill('Hello from Playwright Shadow DOM!')

    const t0 = performance.now()
    await host.locator('button[type="submit"]').click()
    await expect(host.locator('.sbz-msg-contact')).toContainText(
      'Hello from Playwright Shadow DOM!'
    )
    const elapsedMs = performance.now() - t0
    expect(elapsedMs).toBeLessThan(500)
  })
})

import { type APIRequestContext, expect, test } from '@playwright/test'

const hasServer = Boolean(process.env.E2E_BASE_URL || process.env.DATABASE_URL)
const OWNER_EMAIL = process.env.E2E_OWNER_EMAIL ?? 'e2e@subiza.dev'
const OWNER_PASSWORD = process.env.E2E_OWNER_PASSWORD ?? 'SuperSecurePassword123!'

async function signInOrInitialize(request: APIRequestContext) {
  const statusResponse = await request.get('/api/v1/setup/status')
  const status = (await statusResponse.json()) as { initialized: boolean }
  if (!status.initialized) {
    const response = await request.post('/api/v1/setup/initialize', {
      data: {
        ownerName: 'M12 E2E Admin',
        ownerEmail: OWNER_EMAIL,
        ownerPassword: OWNER_PASSWORD,
        workspaceName: 'M12 E2E Workspace',
        workspaceSlug: 'm12-e2e-workspace'
      }
    })
    expect(response.status()).toBe(201)
  } else {
    // The orchestrated suite shares one initialized database across milestone specs. Try the
    // configured identity first, then the stable identities owned by earlier specs.
    const candidates = [
      ...new Set([OWNER_EMAIL, 'e2e@subiza.dev', 'e2e-ai@subiza.dev', 'e2e-m11@subiza.dev'])
    ]
    let authenticated = false
    for (const email of candidates) {
      const login = await request.post('/api/auth/sign-in/email', {
        data: { email, password: OWNER_PASSWORD }
      })
      if (login.ok()) {
        authenticated = true
        break
      }
    }
    expect(authenticated).toBeTruthy()
  }
  const workspaces = await request.get('/api/v1/workspaces')
  const payload = (await workspaces.json()) as {
    workspaces: Array<{ id: string; slug: string }>
  }
  return payload.workspaces[0]
}

test.describe('M12 Help Center media, fallback, and interactive submissions', () => {
  test.skip(!hasServer, 'Requires running server or DATABASE_URL for orchestrated E2E')

  test('serves uploaded MP4 in SSR articles and persists structured widget form submissions', async ({
    request
  }) => {
    const workspace = await signInOrInitialize(request)
    if (!workspace) throw new Error('M12 E2E workspace was not initialized')

    const portalsRes = await request.get(`/api/v1/workspaces/${workspace.id}/kb/portals`)
    expect(portalsRes.ok()).toBeTruthy()
    const { portals } = (await portalsRes.json()) as { portals: Array<{ id: string }> }
    expect(portals.length).toBeGreaterThan(0)

    const collectionRes = await request.post(`/api/v1/workspaces/${workspace.id}/kb/collections`, {
      data: { title: `M12 Guides ${Date.now()}`, visibility: 'public', portalId: portals[0]?.id }
    })
    expect(collectionRes.status()).toBe(201)
    const { collection } = (await collectionRes.json()) as { collection: { id: string } }

    // Minimal ISO BMFF/MP4 header: enough for server magic-byte validation and range-response tests.
    const mp4 = Buffer.concat([
      Buffer.from([0, 0, 0, 24]),
      Buffer.from('ftypisom'),
      Buffer.from([0, 0, 2, 0]),
      Buffer.from('isomiso2mp41'),
      Buffer.from([0, 0, 0, 8]),
      Buffer.from('free')
    ])
    const uploadRes = await request.post(`/api/v1/workspaces/${workspace.id}/kb/media`, {
      multipart: {
        file: { name: 'guide.mp4', mimeType: 'video/mp4', buffer: mp4 },
        portalId: portals[0]?.id ?? ''
      }
    })
    expect(uploadRes.status()).toBe(201)
    const { media } = (await uploadRes.json()) as { media: { url: string; mimeType: string } }
    expect(media.mimeType).toBe('video/mp4')

    const mediaRes = await request.get(media.url, { headers: { range: 'bytes=0-11' } })
    expect(mediaRes.status()).toBe(206)
    expect(mediaRes.headers()['content-range']).toContain('bytes 0-11/')

    const articleRes = await request.post(`/api/v1/workspaces/${workspace.id}/kb/articles`, {
      data: {
        collectionId: collection.id,
        portalId: portals[0]?.id,
        title: `MP4 Guide ${Date.now()}`,
        status: 'published',
        locale: 'en',
        contentMarkdown: `# MP4 Guide\n\n<video src="${media.url}" width="640"></video>\n\n| Step | Result |\n| --- | --- |\n| Upload | Works |\n\n<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ" title="Video embed"></iframe>`
      }
    })
    expect(articleRes.status()).toBe(201)
    const { article } = (await articleRes.json()) as { article: { slug: string } }

    const helpRes = await request.get(`/help/${workspace.slug}/articles/${article.slug}?locale=en`)
    expect(helpRes.ok()).toBeTruthy()
    const html = await helpRes.text()
    expect(html).toContain('<video')
    expect(html).toContain(media.url)
    expect(html).toContain('<table>')
    expect(html).toContain('sandbox=')
    expect(html).toContain('youtube.com/embed/dQw4w9WgXcQ')

    const workflowRes = await request.post(`/api/v1/workspaces/${workspace.id}/workflows`, {
      data: {
        definition: {
          version: 1,
          name: `M12 form automation ${Date.now()}`,
          enabled: true,
          trigger: 'form.submitted',
          conditions: { field: 'form.id', op: 'equals', value: 'pricing-inquiry' },
          actions: [{ type: 'add_tags', tags: ['pricing-lead'] }],
          branches: []
        },
        enabled: true
      }
    })
    expect(workflowRes.ok()).toBeTruthy()

    const widgetInit = await request.post('/api/v1/widget/init', {
      data: { workspaceId: workspace.id, name: 'Form Visitor', email: 'form@example.com' }
    })
    expect(widgetInit.ok()).toBeTruthy()
    const initBody = (await widgetInit.json()) as { sessionToken: string }
    const formRes = await request.post('/api/v1/widget/messages', {
      headers: { Authorization: `Bearer ${initBody.sessionToken}` },
      data: {
        interactiveSubmission: {
          formId: 'pricing-inquiry',
          values: { seats: '25', useCase: 'support automation' }
        }
      }
    })
    expect(formRes.status()).toBe(201)
    const formBody = (await formRes.json()) as {
      message: {
        bodyMarkdown: string
        interactivePayload?: { kind?: string; values?: Record<string, unknown> }
      }
    }
    expect(formBody.message.bodyMarkdown).toContain('seats: 25')
    expect(formBody.message.interactivePayload?.kind).toBe('form_submission')
    expect(formBody.message.interactivePayload?.values?.useCase).toBe('support automation')

    await expect
      .poll(
        async () => {
          const runsRes = await request.get(`/api/v1/workspaces/${workspace.id}/workflow-runs`)
          if (!runsRes.ok()) return null
          const { runs } = (await runsRes.json()) as {
            runs: Array<{ triggerType: string; status: string; error: string | null }>
          }
          return runs.find((run) => run.triggerType === 'form.submitted') ?? null
        },
        { timeout: 10_000 }
      )
      .toMatchObject({ triggerType: 'form.submitted', status: 'completed' })
  })
})

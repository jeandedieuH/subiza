import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { createHash, randomBytes } from 'node:crypto'
import { apiKeys, createDbClients, type DbClients, eq, withWorkspace, workspaces } from '@subiza/db'
import { generateUuidV7 } from '@subiza/shared'
import { createMemoryJobQueue } from '../libs/job-queue'
import { createDeveloperExpandedPublicApiModule } from '../modules/developer/public-expanded-api'

const appUrl = process.env.DATABASE_URL
const adminUrl = process.env.DATABASE_ADMIN_URL
const hasDbEnv = Boolean(appUrl && adminUrl)

const keyConfig = {
  currentKeyHex: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  previousKeysRaw: ''
}

function keyParts(scopes: string[]) {
  const plaintext = `szk_${randomBytes(16).toString('base64url')}`
  return {
    plaintext,
    row: {
      name: `scope test ${scopes.join(',')}`,
      keyPrefix: plaintext.slice(0, 14),
      keyHash: createHash('sha256').update(plaintext).digest('hex'),
      scopesJson: scopes
    }
  }
}

describe.skipIf(!hasDbEnv)('M10 public API scope enforcement (PostgreSQL)', () => {
  let clients: DbClients
  let app: ReturnType<typeof createDeveloperExpandedPublicApiModule>
  const workspaceId = generateUuidV7()
  const teamsKey = keyParts(['teams:read'])
  const knowledgeKey = keyParts(['knowledge:read'])
  const wildcardKey = keyParts(['*'])

  beforeAll(async () => {
    clients = createDbClients({ appUrl: appUrl as string, adminUrl: adminUrl as string })
    await withWorkspace({ db: clients.appDb, workspaceId }, async (tx) => {
      await tx.insert(workspaces).values({
        id: workspaceId,
        slug: `m10-api-${crypto.randomUUID().slice(0, 8)}`,
        name: 'M10 public API test',
        hmacSecretEncrypted: 'v1:test:test:test'
      })
      await tx.insert(apiKeys).values([
        { workspaceId, ...teamsKey.row },
        { workspaceId, ...knowledgeKey.row },
        { workspaceId, ...wildcardKey.row }
      ])
    })
    app = createDeveloperExpandedPublicApiModule({
      dbClients: clients,
      keyConfig,
      jobQueue: createMemoryJobQueue(),
      env: { SUBIZA_DEPLOYMENT_MODE: 'self-hosted', ADMIN_ALLOWLIST_EMAILS: '' }
    })
  })

  afterAll(async () => {
    if (!clients) return
    await clients.adminDb.delete(workspaces).where(eq(workspaces.id, workspaceId))
    await clients.close()
  })

  async function request(path: string, plaintext?: string, init?: RequestInit) {
    const headers = new Headers(init?.headers)
    if (plaintext) headers.set('authorization', `Bearer ${plaintext}`)
    return app.handle(
      new Request(`http://localhost/api/v1/public/workspaces/${workspaceId}${path}`, {
        ...init,
        headers
      })
    )
  }

  test('rejects missing and mismatched scopes before reaching tenant data', async () => {
    expect((await request('/teams')).status).toBe(401)
    expect((await request('/teams', knowledgeKey.plaintext)).status).toBe(401)
    expect((await request('/knowledge/articles', teamsKey.plaintext)).status).toBe(401)

    const createLabel = await request('/labels', knowledgeKey.plaintext, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'VIP', colorHex: '#6366f1' })
    })
    expect(createLabel.status).toBe(401)
  })

  test('accepts exact and wildcard scopes independently', async () => {
    const teams = await request('/teams', teamsKey.plaintext)
    expect(teams.status).toBe(200)
    expect(await teams.json()).toEqual({ teams: [] })

    const articles = await request('/knowledge/articles', knowledgeKey.plaintext)
    expect(articles.status).toBe(200)
    expect(await articles.json()).toEqual({ articles: [] })

    const wildcardTeams = await request('/teams', wildcardKey.plaintext)
    expect(wildcardTeams.status).toBe(200)
    const wildcardGdpr = await request('/gdpr/requests', wildcardKey.plaintext)
    expect(wildcardGdpr.status).toBe(200)
  })

  test('does not implicitly grant write access through a read scope', async () => {
    const writeArticle = await request('/knowledge/articles', knowledgeKey.plaintext, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        collectionId: crypto.randomUUID(),
        title: 'Read scope must not write',
        contentMarkdown: '# nope'
      })
    })
    expect(writeArticle.status).toBe(401)
  })
})

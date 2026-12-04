import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import {
  createDbClients,
  type DbClients,
  eq,
  kbArticles,
  kbCollections,
  workflowDefinitions,
  workspaces
} from '@subiza/db'
import { generateUuidV7 } from '@subiza/shared'
import { syncDocsToKnowledge, syncWorkflowDefinitions } from '../modules/gitops/service'

const appUrl = process.env.DATABASE_URL
const adminUrl = process.env.DATABASE_ADMIN_URL
const hasDbEnv = Boolean(appUrl && adminUrl)

const keyConfig = {
  currentKeyHex: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  previousKeysRaw: ''
}

const WORKFLOW_YAML = `version: 1
name: gitops-test-router
enabled: true
trigger: conversation.created
actions:
  - type: add_tags
    tags: [gitops]
`

describe.skipIf(!hasDbEnv)('M7 gitops sync (PostgreSQL)', () => {
  let clients: DbClients
  const workspaceId = generateUuidV7()

  beforeAll(async () => {
    clients = createDbClients({ appUrl: appUrl as string, adminUrl: adminUrl as string })
    await clients.adminDb.insert(workspaces).values({
      id: workspaceId,
      slug: `m7-gitops-${crypto.randomUUID().slice(0, 8)}`,
      name: 'M7 gitops test',
      hmacSecretEncrypted: 'v1:test:test:test'
    })
  })

  afterAll(async () => {
    if (!clients) return
    await clients.adminDb.delete(workspaces).where(eq(workspaces.id, workspaceId))
    await clients.close()
  })

  test('docs sync creates, updates and dedupes articles by file path', async () => {
    const input = {
      collection: {
        slug: 'guides',
        title: 'Guides',
        visibility: 'public' as const,
        locale: 'en',
        sortOrder: 0
      },
      documents: [
        {
          path: 'intro.md',
          title: 'Intro',
          contentMarkdown: '# Intro\nfirst',
          status: 'published' as const,
          locale: 'en'
        },
        {
          path: 'advanced.md',
          title: 'Advanced',
          contentMarkdown: '# Advanced\nfirst',
          status: 'draft' as const,
          locale: 'en'
        }
      ]
    }

    const first = await syncDocsToKnowledge({
      dbClients: clients,
      keyConfig,
      jobQueue: null,
      workspaceId,
      input
    })
    expect(first.created).toBe(2)
    expect(first.updated).toBe(0)

    // Re-run unchanged: everything dedupes by content hash.
    const second = await syncDocsToKnowledge({
      dbClients: clients,
      keyConfig,
      jobQueue: null,
      workspaceId,
      input
    })
    expect(second.created).toBe(0)
    expect(second.unchanged).toBe(2)

    // Change one document: exactly one update, no duplicates.
    const [introDoc, advancedDoc] = input.documents
    if (!introDoc || !advancedDoc) throw new Error('test fixture malformed')
    const third = await syncDocsToKnowledge({
      dbClients: clients,
      keyConfig,
      jobQueue: null,
      workspaceId,
      input: {
        ...input,
        documents: [{ ...introDoc, contentMarkdown: '# Intro\nsecond revision' }, advancedDoc]
      }
    })
    expect(third.updated).toBe(1)

    const articles = await clients.adminDb
      .select()
      .from(kbArticles)
      .where(eq(kbArticles.workspaceId, workspaceId))
    expect(articles).toHaveLength(2)
    const collections = await clients.adminDb
      .select()
      .from(kbCollections)
      .where(eq(kbCollections.workspaceId, workspaceId))
    expect(collections).toHaveLength(1)
  })

  test('workflow sync upserts by name, bumps versions and prunes missing definitions', async () => {
    const input = { prune: false, workflows: [{ yamlSource: WORKFLOW_YAML }] }
    const first = await syncWorkflowDefinitions({ dbClients: clients, workspaceId, input })
    expect(first.created).toBe(1)

    const second = await syncWorkflowDefinitions({ dbClients: clients, workspaceId, input })
    expect(second.unchanged).toBe(1)

    const updatedYaml = WORKFLOW_YAML.replace('tags: [gitops]', 'tags: [gitops-v2]')
    const third = await syncWorkflowDefinitions({
      dbClients: clients,
      workspaceId,
      input: { prune: false, workflows: [{ yamlSource: updatedYaml }] }
    })
    expect(third.updated).toBe(1)

    const rows = await clients.adminDb
      .select()
      .from(workflowDefinitions)
      .where(eq(workflowDefinitions.workspaceId, workspaceId))
    expect(rows).toHaveLength(1)
    expect(rows[0]?.version).toBe(2)
    expect(rows[0]?.enabled).toBe(true)

    // Prune disables definitions no longer present locally instead of deleting history.
    const pruned = await syncWorkflowDefinitions({
      dbClients: clients,
      workspaceId,
      input: {
        prune: true,
        workflows: [
          {
            yamlSource: WORKFLOW_YAML.replace('gitops-test-router', 'gitops-other')
          }
        ]
      }
    })
    expect(pruned.created).toBe(1)
    expect(pruned.disabled).toBe(1)
    const finalRows = await clients.adminDb
      .select()
      .from(workflowDefinitions)
      .where(eq(workflowDefinitions.workspaceId, workspaceId))
    expect(finalRows).toHaveLength(2)
    expect(finalRows.find((row) => row.name === 'gitops-test-router')?.enabled).toBe(false)
  })

  test('invalid workflow YAML fails validation before any write', async () => {
    await expect(
      syncWorkflowDefinitions({
        dbClients: clients,
        workspaceId,
        input: {
          prune: false,
          workflows: [{ yamlSource: 'name: valid\nversion: 1\ntrigger: bad-trigger\n' }]
        }
      })
    ).rejects.toThrow()
  })
})

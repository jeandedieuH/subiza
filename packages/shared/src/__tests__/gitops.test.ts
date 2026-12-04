import { describe, expect, test } from 'bun:test'
import {
  createMigrationImportInputSchema,
  docsSyncInputSchema,
  workflowSyncInputSchema
} from '../index'

describe('M7 gitops/importer contracts', () => {
  test('docs sync input accepts a collection with documents', () => {
    const parsed = docsSyncInputSchema.safeParse({
      collection: { slug: 'guides', title: 'Guides' },
      documents: [{ path: 'intro.md', title: 'Intro', contentMarkdown: '# Intro' }]
    })
    expect(parsed.success).toBe(true)
    if (parsed.success) {
      expect(parsed.data.collection.visibility).toBe('public')
      expect(parsed.data.documents[0]?.status).toBe('published')
    }
  })

  test('workflow sync requires yamlSource or definition', () => {
    expect(workflowSyncInputSchema.safeParse({ workflows: [{}] }).success).toBe(false)
    expect(
      workflowSyncInputSchema.safeParse({ workflows: [{ yamlSource: 'name: x' }] }).success
    ).toBe(true)
  })

  test('migration import input enforces source-specific requirements', () => {
    expect(
      createMigrationImportInputSchema.safeParse({ provider: 'intercom', sourceType: 'json' })
        .success
    ).toBe(false)
    expect(
      createMigrationImportInputSchema.safeParse({
        provider: 'chatwoot',
        sourceType: 'api',
        api: { accessToken: 'tok' }
      }).success
    ).toBe(false) // chatwoot requires accountId
    expect(
      createMigrationImportInputSchema.safeParse({
        provider: 'chatwoot',
        sourceType: 'api',
        api: { accessToken: 'tok', accountId: '1' }
      }).success
    ).toBe(true)
    expect(
      createMigrationImportInputSchema.safeParse({
        provider: 'intercom',
        sourceType: 'json',
        payload: { contacts: [] }
      }).success
    ).toBe(true)
  })
})

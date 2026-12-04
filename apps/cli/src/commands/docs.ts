import { apiRequest, resolveApiConfig } from '../lib/api'
import { scanDocsDirectory } from '../lib/docs-scan'

interface DocsSyncResult {
  created: number
  updated: number
  unchanged: number
  documents: Array<{ path: string; action: string }>
}

/** `subiza docs push <dir>` — syncs markdown docs-as-code into the Help Center KB. */
export async function docsPushCommand(
  positional: string[],
  flags: Record<string, string | boolean>
): Promise<number> {
  const dir = positional[0] ?? './docs'
  const { collection, documents } = scanDocsDirectory(dir)
  console.log(`Scanning ${dir}: ${documents.length} document(s) → collection "${collection.slug}"`)

  if (flags['dry-run'] === true) {
    for (const document of documents) {
      console.log(`  ${document.path} → ${document.slug ?? document.title} [${document.status}]`)
    }
    console.log('Dry run — nothing was pushed.')
    return 0
  }

  const config = resolveApiConfig(flags)
  const result = await apiRequest<DocsSyncResult>({
    config,
    method: 'POST',
    path: '/docs/sync',
    body: { collection, documents }
  })
  console.log(
    `Synced: ${result.created} created, ${result.updated} updated, ${result.unchanged} unchanged`
  )
  return 0
}

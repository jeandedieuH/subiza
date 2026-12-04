import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { apiRequest, resolveApiConfig } from '../lib/api'

interface ImportCreated {
  id: string
  status: string
}

interface ImportStatus {
  id: string
  status: string
  error: string | null
  stats: {
    contacts: number
    conversations: number
    messages: number
    kbArticles: number
    skipped: number
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms))
}

/**
 * `subiza import <intercom|chatwoot> (--file export.json | --api-token tok [--account-id id])`
 * Queues the migration server-side and optionally watches it to completion.
 */
export async function importCommand(
  positional: string[],
  flags: Record<string, string | boolean>
): Promise<number> {
  const provider = positional[0]
  if (provider !== 'intercom' && provider !== 'chatwoot') {
    throw new Error(
      'Usage: subiza import <intercom|chatwoot> [--file export.json | --api-token ...]'
    )
  }
  const config = resolveApiConfig(flags)

  let body: Record<string, unknown>
  const file = typeof flags.file === 'string' ? flags.file : undefined
  if (file) {
    body = {
      provider,
      sourceType: 'json',
      payload: JSON.parse(readFileSync(resolve(file), 'utf8'))
    }
  } else {
    const accessToken =
      (typeof flags['api-token'] === 'string' ? flags['api-token'] : undefined) ??
      process.env.INTERCOM_ACCESS_TOKEN ??
      process.env.CHATWOOT_ACCESS_TOKEN
    if (!accessToken) throw new Error('Provide --file <export.json> or --api-token <token>')
    body = {
      provider,
      sourceType: 'api',
      api: {
        accessToken,
        baseUrl: typeof flags['base-url'] === 'string' ? flags['base-url'] : undefined,
        accountId: typeof flags['account-id'] === 'string' ? flags['account-id'] : undefined
      }
    }
  }

  const created = await apiRequest<ImportCreated>({
    config,
    method: 'POST',
    path: '/imports',
    body
  })
  console.log(`Import ${created.id} queued (${provider})`)

  if (flags.wait !== true) {
    console.log('Re-run with --wait to block until completion, or poll GET /imports/:id.')
    return 0
  }

  // Poll with a generous cap — large migrations legitimately take minutes.
  const deadline = Date.now() + 30 * 60 * 1000
  for (;;) {
    await sleep(3000)
    const status = await apiRequest<ImportStatus>({
      config,
      path: `/imports/${encodeURIComponent(created.id)}`
    })
    if (status.status === 'completed') {
      console.log(
        `Completed: ${status.stats.contacts} contacts, ${status.stats.conversations} conversations, ` +
          `${status.stats.messages} messages, ${status.stats.kbArticles} KB articles (${status.stats.skipped} skipped)`
      )
      return 0
    }
    if (status.status === 'failed') {
      console.error(`Import failed: ${status.error ?? 'unknown error'}`)
      return 1
    }
    if (Date.now() > deadline) {
      console.error('Timed out waiting for import — it is still running server-side.')
      return 1
    }
  }
}

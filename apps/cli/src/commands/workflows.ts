import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { apiRequest, resolveApiConfig } from '../lib/api'

function collectYamlFiles(dir: string): string[] {
  const files: string[] = []
  for (const entry of readdirSync(dir)) {
    const fullPath = join(dir, entry)
    if (statSync(fullPath).isDirectory()) {
      if (!entry.startsWith('.')) files.push(...collectYamlFiles(fullPath))
    } else if (/\.ya?ml$/i.test(entry)) {
      files.push(fullPath)
    }
  }
  return files.sort()
}

interface WorkflowSyncResult {
  created: number
  updated: number
  unchanged: number
  disabled: number
  workflows: Array<{ name: string; action: string }>
}

/** `subiza workflows sync <dir>` — pushes workflow YAML definitions with optional pruning. */
export async function workflowsSyncCommand(
  positional: string[],
  flags: Record<string, string | boolean>
): Promise<number> {
  const dir = resolve(positional[0] ?? './workflows')
  const files = collectYamlFiles(dir)
  if (!files.length) throw new Error(`No workflow YAML files found in ${dir}`)
  const config = resolveApiConfig(flags)

  const result = await apiRequest<WorkflowSyncResult>({
    config,
    method: 'POST',
    path: '/workflows/sync',
    body: {
      prune: flags.prune === true,
      workflows: files.map((file) => ({ yamlSource: readFileSync(file, 'utf8') }))
    }
  })
  for (const workflow of result.workflows) {
    console.log(`  ${workflow.action.padEnd(9)} ${workflow.name}`)
  }
  console.log(
    `Synced: ${result.created} created, ${result.updated} updated, ${result.unchanged} unchanged, ${result.disabled} disabled`
  )
  return 0
}

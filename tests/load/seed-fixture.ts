/**
 * Seeds the minimal fixture the k6 soak needs: an initialized instance/workspace and a
 * widget session token. Prints `widget_token=<token>` to stdout (or GITHUB_OUTPUT in CI).
 * Idempotent — skips initialization when the instance is already set up.
 */
const baseUrl = (process.env.BENCH_BASE_URL ?? 'http://localhost:3000').replace(/\/+$/, '')

async function main() {
  const statusResponse = await fetch(`${baseUrl}/api/v1/setup/status`)
  const status = (await statusResponse.json()) as { initialized: boolean }

  let workspaceId = process.env.BENCH_WORKSPACE_ID ?? ''
  if (!status.initialized) {
    const initResponse = await fetch(`${baseUrl}/api/v1/setup/initialize`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        ownerName: 'Benchmark Admin',
        ownerEmail: 'bench@subiza.dev',
        ownerPassword: 'BenchmarkPassword123!',
        workspaceName: 'Benchmark Workspace',
        workspaceSlug: 'benchmark-workspace'
      })
    })
    if (initResponse.status !== 201) {
      throw new Error(`setup/initialize failed with ${initResponse.status}`)
    }
    const body = (await initResponse.json()) as { workspace: { id: string } }
    workspaceId = body.workspace.id
  }
  if (!workspaceId) throw new Error('No workspace id available for benchmark seeding')

  const widgetResponse = await fetch(`${baseUrl}/api/v1/widget/init`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      workspaceId,
      name: 'k6 benchmark visitor',
      anonymousToken: `k6-bench-${Date.now()}`
    })
  })
  if (!widgetResponse.ok) {
    throw new Error(`widget/init failed with ${widgetResponse.status}`)
  }
  const widget = (await widgetResponse.json()) as { sessionToken?: string; token?: string }
  const token = widget.sessionToken ?? widget.token
  if (!token) throw new Error('widget/init response did not include a session token')

  const outputLine = `widget_token=${token}`
  const githubOutput = process.env.GITHUB_OUTPUT
  if (githubOutput) {
    const { appendFileSync } = await import('node:fs')
    appendFileSync(githubOutput, `${outputLine}\n`)
  }
  console.log(outputLine)
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
})

import type { GithubKbSourceConfig } from '@subiza/shared'

export interface GithubDocument {
  path: string
  title: string
  markdown: string
  sha: string
  sourceUrl: string
}

interface GithubTreeEntry {
  path: string
  type: string
  sha: string
  size?: number
  url?: string
}

const MAX_GITHUB_JSON_BYTES = 5 * 1024 * 1024
const MAX_GITHUB_DOC_BYTES = 2 * 1024 * 1024

interface GithubTreeResponse {
  tree: GithubTreeEntry[]
  truncated: boolean
}

function titleFromPath(path: string): string {
  const file = path.split('/').pop() ?? path
  return file
    .replace(/\.(md|mdx)$/i, '')
    .split(/[-_]/)
    .filter(Boolean)
    .map((part) => part[0]?.toUpperCase() + part.slice(1))
    .join(' ')
}

async function githubFetch<T>({
  config,
  path
}: {
  config: GithubKbSourceConfig
  path: string
}): Promise<T> {
  const headers: Record<string, string> = {
    accept: 'application/vnd.github+json',
    'user-agent': 'SubizaKnowledgeBot/1.0'
  }
  if (config.token) headers.authorization = `Bearer ${config.token}`

  const response = await fetch(`https://api.github.com${path}`, {
    headers,
    signal: AbortSignal.timeout(15_000)
  })
  if (!response.ok) throw new Error(`GitHub API request failed (${response.status})`)
  const contentLength = Number(response.headers.get('content-length') ?? '0')
  if (Number.isFinite(contentLength) && contentLength > MAX_GITHUB_JSON_BYTES) {
    throw new Error('GitHub API response exceeded maximum allowed size')
  }
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (bytes.byteLength > MAX_GITHUB_JSON_BYTES) {
    throw new Error('GitHub API response exceeded maximum allowed size')
  }
  return JSON.parse(new TextDecoder().decode(bytes)) as T
}

/** Reads a bounded docs folder from the public GitHub API using the configured branch. */
export async function fetchGithubMarkdownDocuments({
  config,
  maxFiles = 200
}: {
  config: GithubKbSourceConfig
  maxFiles?: number
}): Promise<GithubDocument[]> {
  const ref = encodeURIComponent(config.branch)
  const tree = await githubFetch<GithubTreeResponse>({
    config,
    path: `/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/git/trees/${ref}?recursive=1`
  })

  const docsPrefix = config.docsPath.replace(/^\/+|\/+$/g, '')
  const candidates = tree.tree
    .filter((entry) => entry.type === 'blob' && /\.(md|mdx)$/i.test(entry.path))
    .filter((entry) => entry.size === undefined || entry.size <= MAX_GITHUB_DOC_BYTES)
    .filter((entry) => !docsPrefix || entry.path.startsWith(`${docsPrefix}/`))
    .slice(0, maxFiles)

  const documents: GithubDocument[] = []
  for (const entry of candidates) {
    const blob = await githubFetch<{ content: string; encoding: string }>({
      config,
      path: `/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/git/blobs/${entry.sha}`
    })
    if (blob.encoding !== 'base64') continue
    const markdown = Buffer.from(blob.content.replace(/\n/g, ''), 'base64').toString('utf8')
    if (Buffer.byteLength(markdown, 'utf8') > MAX_GITHUB_DOC_BYTES) continue
    documents.push({
      path: entry.path,
      title: titleFromPath(entry.path),
      markdown,
      sha: entry.sha,
      sourceUrl: `https://github.com/${config.owner}/${config.repo}/blob/${config.branch}/${entry.path}`
    })
  }

  return documents
}

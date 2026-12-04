import { readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, join, relative, resolve } from 'node:path'
import { parseDocument } from 'yaml'

export interface ScannedDoc {
  path: string
  title: string
  slug?: string | undefined
  contentMarkdown: string
  status: 'draft' | 'published'
  locale: string
  sourceUrl?: string | undefined
}

export interface DocsCollectionConfig {
  slug: string
  title: string
  description?: string | undefined
  visibility: 'public' | 'private'
  locale: string
  sortOrder: number
}

function slugify(value: string): string {
  return (
    value
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 110) || 'untitled'
  )
}

/** Parses optional YAML frontmatter; body before the first heading becomes content. */
export function parseMarkdownDocument(filePath: string, raw: string): ScannedDoc {
  let frontmatter: Record<string, unknown> = {}
  let body = raw
  if (raw.startsWith('---')) {
    const end = raw.indexOf('\n---', 3)
    if (end > 0) {
      const parsed = parseDocument(raw.slice(3, end)).toJS()
      if (parsed && typeof parsed === 'object') frontmatter = parsed as Record<string, unknown>
      body = raw.slice(end + 4).replace(/^\r?\n/, '')
    }
  }
  const headingMatch = body.match(/^#\s+(.+)$/m)
  const title =
    typeof frontmatter.title === 'string' && frontmatter.title.trim()
      ? frontmatter.title.trim()
      : headingMatch?.[1]?.trim() || slugify(basename(filePath).replace(/\.mdx?$/, ''))
  const status = frontmatter.status === 'draft' ? 'draft' : 'published'
  return {
    path: filePath.replace(/\\/g, '/'),
    title,
    slug:
      typeof frontmatter.slug === 'string' && frontmatter.slug.trim()
        ? slugify(frontmatter.slug)
        : undefined,
    contentMarkdown: body.trim(),
    status,
    locale: typeof frontmatter.locale === 'string' ? frontmatter.locale : 'en',
    sourceUrl: typeof frontmatter.sourceUrl === 'string' ? frontmatter.sourceUrl : undefined
  }
}

function collectMarkdownFiles(dir: string): string[] {
  const files: string[] = []
  for (const entry of readdirSync(dir)) {
    const fullPath = join(dir, entry)
    const stat = statSync(fullPath)
    if (stat.isDirectory()) {
      if (!entry.startsWith('.') && entry !== 'node_modules')
        files.push(...collectMarkdownFiles(fullPath))
    } else if (/\.mdx?$/i.test(entry)) {
      files.push(fullPath)
    }
  }
  return files.sort()
}

/** Scans a docs-as-code folder. `subiza.docs.yml` configures the target collection. */
export function scanDocsDirectory(dir: string): {
  collection: DocsCollectionConfig
  documents: ScannedDoc[]
} {
  const absoluteDir = resolve(dir)
  const files = collectMarkdownFiles(absoluteDir).filter(
    (file) => !file.endsWith('subiza.docs.yml')
  )
  if (!files.length) throw new Error(`No markdown documents found in ${absoluteDir}`)

  let configOverrides: Record<string, unknown> = {}
  const configPath = join(absoluteDir, 'subiza.docs.yml')
  try {
    configOverrides = (parseDocument(readFileSync(configPath, 'utf8')).toJS() ?? {}) as Record<
      string,
      unknown
    >
  } catch {
    // Config file is optional — a missing or invalid file falls back to folder-derived defaults.
  }

  const folderSlug = slugify(basename(absoluteDir))
  const collection: DocsCollectionConfig = {
    slug: typeof configOverrides.slug === 'string' ? slugify(configOverrides.slug) : folderSlug,
    title:
      typeof configOverrides.title === 'string'
        ? configOverrides.title
        : folderSlug.replace(/-/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase()),
    description:
      typeof configOverrides.description === 'string' ? configOverrides.description : undefined,
    visibility: configOverrides.visibility === 'private' ? 'private' : 'public',
    locale: typeof configOverrides.locale === 'string' ? configOverrides.locale : 'en',
    sortOrder: typeof configOverrides.sortOrder === 'number' ? configOverrides.sortOrder : 0
  }

  const documents = files.map((file) => {
    const doc = parseMarkdownDocument(file, readFileSync(file, 'utf8'))
    return { ...doc, path: relative(absoluteDir, file).replace(/\\/g, '/') }
  })
  return { collection, documents }
}

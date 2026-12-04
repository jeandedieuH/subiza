import { describe, expect, test } from 'bun:test'
import { parseArgs } from '../lib/args'
import { parseMarkdownDocument } from '../lib/docs-scan'

describe('@subiza/cli argument parsing', () => {
  test('parses positional args, value flags, equals flags and boolean flags', () => {
    const parsed = parseArgs(
      ['push', './docs', '--url', 'https://x.test', '--workspace=wsp_1', '--dry-run'],
      ['dry-run']
    )
    expect(parsed.positional).toEqual(['push', './docs'])
    expect(parsed.flags.url).toBe('https://x.test')
    expect(parsed.flags.workspace).toBe('wsp_1')
    expect(parsed.flags['dry-run']).toBe(true)
  })
})

describe('@subiza/cli docs scanning', () => {
  test('parses frontmatter metadata and strips it from the markdown body', () => {
    const doc = parseMarkdownDocument(
      'guide.md',
      '---\ntitle: Getting Started\nslug: start\nstatus: draft\n---\n# Ignored Heading\n\nBody text\n'
    )
    expect(doc.title).toBe('Getting Started')
    expect(doc.slug).toBe('start')
    expect(doc.status).toBe('draft')
    expect(doc.contentMarkdown).toContain('Body text')
    expect(doc.contentMarkdown).not.toContain('title: Getting Started')
  })

  test('falls back to the first heading and published defaults without frontmatter', () => {
    const doc = parseMarkdownDocument('plain.md', '# Hello World\n\nContent\n')
    expect(doc.title).toBe('Hello World')
    expect(doc.status).toBe('published')
    expect(doc.locale).toBe('en')
  })
})

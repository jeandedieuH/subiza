import { describe, expect, it } from 'bun:test'
import { chunkMarkdown } from '../src/chunking'
import { renderMarkdownToSafeHtml } from '../src/markdown'

describe('chunkMarkdown', () => {
  it('splits on markdown structure and preserves heading paths', () => {
    const chunks = chunkMarkdown({
      markdown:
        '# Guide\n\nIntro text.\n\n## Install\n\nFirst paragraph with enough words to index.\n\n```ts\nconst untouched = true\n```\n\n## Use\n\nSecond section text.',
      maxTokens: 24,
      overlapTokens: 0
    })
    expect(chunks.length).toBeGreaterThan(2)
    expect(chunks.some((chunk) => chunk.headingPath?.includes('Install'))).toBe(true)
    expect(chunks.some((chunk) => chunk.contentText.includes('const untouched'))).toBe(true)
  })
})

describe('renderMarkdownToSafeHtml', () => {
  it('removes active html while keeping safe markdown markup', async () => {
    const html = await renderMarkdownToSafeHtml(
      '# Title\n\n<script>alert(1)</script>\n\n[safe](https://example.com)'
    )
    expect(html).toContain('<h1>')
    expect(html).not.toContain('<script>')
    expect(html).toContain('https://example.com')
  })

  it('highlights fenced code without allowing raw javascript execution', async () => {
    const html = await renderMarkdownToSafeHtml('```ts\nconst answer = 42\n```')
    expect(html).toContain('shiki')
    expect(html).not.toContain('<script>')
  })
})

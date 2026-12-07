import { describe, expect, test } from 'bun:test'
import { renderMarkdownToSafeHtml } from './markdown'

describe('renderMarkdownToSafeHtml rich media', () => {
  test('renders direct MP4 HTML with safe playback attributes', async () => {
    const html = await renderMarkdownToSafeHtml(
      '<video src="/api/v1/public/kb-media/kbm_example" width="640"></video>'
    )
    expect(html).toContain('<video')
    expect(html).toContain('controls')
    expect(html).toContain('src="/api/v1/public/kb-media/kbm_example"')
  })

  test('keeps GFM tables and resized image dimensions', async () => {
    const html = await renderMarkdownToSafeHtml(
      '| A | B |\n| --- | --- |\n| 1 | 2 |\n\n<img src="https://example.com/a.png" alt="A" width="320">'
    )
    expect(html).toContain('<table>')
    expect(html).toContain('<td>1</td>')
    expect(html).toContain('width="320"')
  })

  test('sandboxes supported embeds and strips unsupported iframe hosts', async () => {
    const good = await renderMarkdownToSafeHtml(
      '<iframe src="https://www.youtube.com/embed/abc" title="Video"></iframe>'
    )
    expect(good).toContain('sandbox=')
    expect(good).toContain('youtube.com/embed/abc')

    const bad = await renderMarkdownToSafeHtml('<iframe src="https://evil.example/x"></iframe>')
    expect(bad).not.toContain('evil.example')
  })
})

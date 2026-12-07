import { describe, expect, test } from 'bun:test'
import { editorJsonToMarkdown } from './markdown'

describe('editorJsonToMarkdown', () => {
  test('serializes GFM tables, resized images, MP4 videos, embeds, and callouts', () => {
    const markdown = editorJsonToMarkdown({
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Guide' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Use *stars* and `ticks`' }] },
        {
          type: 'table',
          content: [
            {
              type: 'tableRow',
              content: [
                {
                  type: 'tableHeader',
                  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'A' }] }]
                },
                {
                  type: 'tableHeader',
                  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'B' }] }]
                }
              ]
            },
            {
              type: 'tableRow',
              content: [
                {
                  type: 'tableCell',
                  content: [{ type: 'paragraph', content: [{ type: 'text', text: '1' }] }]
                },
                {
                  type: 'tableCell',
                  content: [{ type: 'paragraph', content: [{ type: 'text', text: '2 | lunch' }] }]
                }
              ]
            }
          ]
        },
        {
          type: 'image',
          attrs: { src: '/api/v1/public/kb-media/kbm_img', alt: 'Shot', width: 320 }
        },
        { type: 'kbVideo', attrs: { src: '/api/v1/public/kb-media/kbm_video', width: 640 } },
        {
          type: 'kbEmbed',
          attrs: { src: 'https://www.youtube.com/embed/abc', provider: 'youtube' }
        },
        {
          type: 'callout',
          attrs: { kind: 'NOTE' },
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Remember this' }] }]
        }
      ]
    })

    expect(markdown).toContain('## Guide')
    expect(markdown).toContain('Use \\*stars\\* and \\`ticks\\`')
    expect(markdown).toContain('| A | B |')
    expect(markdown).toContain('| --- | --- |')
    expect(markdown).toContain('2 \\| lunch')
    expect(markdown).toContain('<img src="/api/v1/public/kb-media/kbm_img" alt="Shot" width="320">')
    expect(markdown).toContain(
      '<video src="/api/v1/public/kb-media/kbm_video" width="640" controls playsinline></video>'
    )
    expect(markdown).toContain('<iframe src="https://www.youtube.com/embed/abc"')
    expect(markdown).toContain('> [!NOTE]')
  })
})

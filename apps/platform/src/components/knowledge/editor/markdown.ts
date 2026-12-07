import type { JSONContent } from '@tiptap/core'
import { marked } from 'marked'

function escapeText(value: string): string {
  return value.replace(/([`*_[\]<>])/g, '\\$1')
}

function escapeUrl(value: string): string {
  return value.replace(/\)/g, '%29').replace(/\s/g, '%20')
}

function serializeInline(node: JSONContent): string {
  if (node.type === 'hardBreak') return '\n'
  if (node.type === 'text') {
    let value = escapeText(node.text ?? '')
    const marks = node.marks ?? []
    const link = marks.find((mark) => mark.type === 'link')
    if (marks.some((mark) => mark.type === 'code')) value = `\`${node.text ?? ''}\``
    if (marks.some((mark) => mark.type === 'bold')) value = `**${value}**`
    if (marks.some((mark) => mark.type === 'italic')) value = `*${value}*`
    if (marks.some((mark) => mark.type === 'strike')) value = `~~${value}~~`
    if (link?.attrs?.href && !marks.some((mark) => mark.type === 'code')) {
      value = `[${value}](${escapeUrl(String(link.attrs.href))})`
    }
    return value
  }
  return (node.content ?? []).map(serializeInline).join('')
}

function serializeInlineContent(node: JSONContent): string {
  return (node.content ?? []).map(serializeInline).join('').trim()
}

function htmlAttrs(attrs: Record<string, unknown>, names: string[]): string {
  return names
    .map((name) => {
      const value = attrs[name]
      if (value === undefined || value === null || value === false || value === '') return ''
      const escaped = String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;')
      return ` ${name.toLowerCase()}="${escaped}"`
    })
    .join('')
}

function listItems(node: JSONContent, ordered: boolean, depth: number): string {
  const indent = '  '.repeat(depth)
  return (node.content ?? [])
    .map((item, index) => {
      const parts: string[] = []
      const nested: string[] = []
      for (const child of item.content ?? []) {
        if (child.type === 'bulletList') nested.push(listItems(child, false, depth + 1))
        else if (child.type === 'orderedList') nested.push(listItems(child, true, depth + 1))
        else
          parts.push(
            child.type === 'paragraph'
              ? serializeInlineContent(child)
              : serializeBlock(child).trim()
          )
      }
      const marker = ordered ? `${index + 1}.` : '-'
      const body = parts.filter(Boolean).join(' ')
      const nestedText = nested.length > 0 ? `\n${nested.filter(Boolean).join('\n')}` : ''
      return `${indent}${marker} ${body}${nestedText}`
    })
    .join('\n')
}

function serializeTable(node: JSONContent): string {
  const rows = (node.content ?? []).map((row) =>
    (row.content ?? []).map((cell) =>
      (cell.content ?? [])
        .map((block) => serializeInlineContent(block))
        .join('<br>')
        .replace(/\|/g, '\\|')
    )
  )
  if (rows.length === 0) return ''
  const columns = Math.max(...rows.map((row) => row.length))
  const normalize = (row: string[]) => Array.from({ length: columns }, (_, i) => row[i] ?? '')
  const lines = rows.map((row) => `| ${normalize(row).join(' | ')} |`)
  lines.splice(1, 0, `| ${Array.from({ length: columns }, () => '---').join(' | ')} |`)
  return lines.join('\n')
}

function serializeBlock(node: JSONContent): string {
  const inline = serializeInlineContent(node)
  switch (node.type) {
    case 'paragraph':
      return inline
    case 'heading':
      return `${'#'.repeat(Math.min(6, Number(node.attrs?.level ?? 1)))} ${inline}`
    case 'codeBlock': {
      const language = String(node.attrs?.language ?? '').trim()
      const code = (node.content ?? [])
        .map((child) => child.text ?? '')
        .join('')
        .replace(/\n$/, '')
      return `\`\`\`${language}\n${code}\n\`\`\``
    }
    case 'blockquote': {
      const body = serializeBlocks(node.content ?? [])
      return body
        .split('\n')
        .map((line) => `> ${line}`.trimEnd())
        .join('\n')
    }
    case 'bulletList':
      return listItems(node, false, 0)
    case 'orderedList':
      return listItems(node, true, 0)
    case 'horizontalRule':
      return '---'
    case 'image': {
      const src = String(node.attrs?.src ?? '')
      if (!src) return ''
      const alt = String(node.attrs?.alt ?? '')
      const width = Number(node.attrs?.width ?? 0)
      const height = Number(node.attrs?.height ?? 0)
      if (!width && !height) return `![${alt}](${escapeUrl(src)})`
      return `<img src="${src.replace(/"/g, '&quot;')}" alt="${alt.replace(/"/g, '&quot;')}"${width ? ` width="${width}"` : ''}${height ? ` height="${height}"` : ''}>`
    }
    case 'kbVideo': {
      const attrs = htmlAttrs((node.attrs ?? {}) as Record<string, unknown>, [
        'src',
        'poster',
        'width',
        'height'
      ])
      return attrs.includes('src=') ? `<video${attrs} controls playsinline></video>` : ''
    }
    case 'youtube':
    case 'kbEmbed': {
      const src = String(node.attrs?.src ?? '')
      if (!src) return ''
      return `<iframe src="${src.replace(/"/g, '&quot;')}" width="640" height="360" title="Video embed" allowfullscreen></iframe>`
    }
    case 'table':
      return serializeTable(node)
    case 'callout': {
      const kind = String(node.attrs?.kind ?? 'NOTE').toUpperCase()
      const body = serializeBlocks(node.content ?? [])
      return [`> [!${kind}]`, ...body.split('\n').map((line) => `> ${line}`.trimEnd())].join('\n')
    }
    default:
      return inline || serializeBlocks(node.content ?? [])
  }
}

function serializeBlocks(nodes: JSONContent[]): string {
  return nodes.map(serializeBlock).filter(Boolean).join('\n\n')
}

/** Canonical Markdown for the controlled block schema, including GFM tables and raw media HTML. */
export function editorJsonToMarkdown(doc: JSONContent): string {
  return `${serializeBlocks(doc.content ?? [])
    .replace(/\n{3,}/g, '\n\n')
    .trim()}\n`
}

/** Parses canonical Markdown, preserving raw media HTML for the controlled editor schema. */
export function markdownToEditorHtml(markdown: string): string {
  return marked.parse(markdown, { async: false, gfm: true, breaks: false }) as string
}

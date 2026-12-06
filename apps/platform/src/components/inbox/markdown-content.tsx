import { safeHref } from '@subiza/shared'
import { Fragment, type ReactNode } from 'react'

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const tokens: ReactNode[] = []
  // Match inline code, markdown links, bold (**...**), or italic (*...* / _..._).
  const pattern = /(`[^`]+`|\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*|\*([^*\n]+)\*|_([^_\n]+)_)/g
  let lastIndex = 0
  let match: RegExpExecArray | null
  let idx = 0

  while (true) {
    match = pattern.exec(text)
    if (!match) break

    if (match.index > lastIndex) {
      tokens.push(text.slice(lastIndex, match.index))
    }

    const full = match[0]
    const key = `${keyPrefix}-${idx++}`
    if (full.startsWith('`')) {
      tokens.push(
        <code
          key={key}
          className="rounded border border-border/70 bg-background/80 px-1 py-0.5 font-mono text-[11px]"
        >
          {full.slice(1, -1)}
        </code>
      )
    } else if (match[2] !== undefined && match[3] !== undefined) {
      const safe = safeHref(match[3])
      if (safe) {
        tokens.push(
          <a
            key={key}
            href={safe}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary-text underline underline-offset-2 hover:opacity-80"
          >
            {match[2]}
          </a>
        )
      } else {
        tokens.push(match[2])
      }
    } else if (match[4] !== undefined) {
      tokens.push(
        <strong key={key} className="font-semibold">
          {match[4]}
        </strong>
      )
    } else if (match[5] !== undefined || match[6] !== undefined) {
      tokens.push(<em key={key}>{match[5] ?? match[6]}</em>)
    }

    lastIndex = match.index + full.length
  }

  if (lastIndex < text.length) {
    tokens.push(text.slice(lastIndex))
  }

  return tokens
}

function keyItemsWithOffsets(
  items: string[],
  prefix: string
): Array<{ key: string; text: string }> {
  let offset = 0
  return items.map((text) => {
    const key = `${prefix}-${offset}:${text.slice(0, 16)}`
    offset += text.length + 1
    return { key, text }
  })
}

function renderLinesWithBreaks(lines: string[], keyPrefix: string): ReactNode {
  const keyed = keyItemsWithOffsets(lines, `${keyPrefix}-l`)
  return keyed.map((entry, idx) => (
    <Fragment key={entry.key}>
      {idx > 0 ? <br /> : null}
      {renderInline(entry.text, entry.key)}
    </Fragment>
  ))
}

/** Safe React Markdown renderer (no HTML injection) for inbox timeline messages. */
export function MarkdownContent({ markdown }: { markdown: string }) {
  const normalized = markdown.replace(/\r\n?/g, '\n')
  const segments = keyItemsWithOffsets(normalized.split(/(```[\s\S]*?```)/g), 'seg')

  return (
    <div className="space-y-1.5 wrap-break-word text-[13px] leading-relaxed">
      {segments.map((seg) => {
        if (!seg.text) return null
        if (seg.text.startsWith('```') && seg.text.endsWith('```') && seg.text.length >= 6) {
          const inner = seg.text.slice(3, -3).replace(/^[^\n]*\n/, '')
          return (
            <pre
              key={seg.key}
              className="overflow-x-auto rounded-lg border border-border/70 bg-background/80 p-2.5 font-mono text-[11px]"
            >
              <code>{inner}</code>
            </pre>
          )
        }

        const blocks = keyItemsWithOffsets(seg.text.split(/\n{2,}/), seg.key)
        return blocks.map((block) => {
          const trimmed = block.text.trim()
          if (!trimmed) return null
          const lines = trimmed.split('\n')

          if (lines.every((l) => /^[-*]\s+/.test(l))) {
            const listItems = keyItemsWithOffsets(lines, `${block.key}-ul`)
            return (
              <ul key={block.key} className="list-disc space-y-0.5 pl-4">
                {listItems.map((entry) => (
                  <li key={entry.key}>
                    {renderInline(entry.text.replace(/^[-*]\s+/, ''), entry.key)}
                  </li>
                ))}
              </ul>
            )
          }

          if (lines.every((l) => /^\d+\.\s+/.test(l))) {
            const listItems = keyItemsWithOffsets(lines, `${block.key}-ol`)
            return (
              <ol key={block.key} className="list-decimal space-y-0.5 pl-4">
                {listItems.map((entry) => (
                  <li key={entry.key}>
                    {renderInline(entry.text.replace(/^\d+\.\s+/, ''), entry.key)}
                  </li>
                ))}
              </ol>
            )
          }

          if (lines.every((l) => l.startsWith('>'))) {
            return (
              <blockquote
                key={block.key}
                className="border-l-2 border-primary/50 pl-2.5 text-muted-foreground italic"
              >
                {renderLinesWithBreaks(
                  lines.map((l) => l.replace(/^>\s?/, '')),
                  block.key
                )}
              </blockquote>
            )
          }

          return <p key={block.key}>{renderLinesWithBreaks(lines, block.key)}</p>
        })
      })}
    </div>
  )
}

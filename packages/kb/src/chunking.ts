import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import { unified } from 'unified'

export interface MarkdownChunk {
  chunkIndex: number
  headingPath: string | null
  contentText: string
  tokenCount: number
}

interface MarkdownUnit {
  headingPath: string | null
  text: string
  atomic: boolean
}

interface MdastNode {
  type: string
  value?: string
  depth?: number
  children?: MdastNode[]
}

const parser = unified().use(remarkParse).use(remarkGfm)

export function estimateTokenCount(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length
  return Math.max(1, Math.ceil(words * 1.33))
}

function normalizeText(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

function extractText(node: MdastNode): string {
  if (node.type === 'code') return node.value ?? ''
  if (node.type === 'inlineCode' || node.type === 'text') return node.value ?? ''
  return (node.children ?? []).map(extractText).join(' ')
}

function splitSentences(text: string, maxTokens: number): string[] {
  const maxChars = Math.max(240, maxTokens * 5)
  if (text.length <= maxChars) return [text]

  const pieces = text.match(/[^.!?]+[.!?]+(?:\s+|$)|[^.!?]+$/g) ?? [text]
  const output: string[] = []
  let current = ''

  for (const piece of pieces.map((part) => part.trim()).filter(Boolean)) {
    if (piece.length > maxChars) {
      if (current) {
        output.push(current)
        current = ''
      }
      for (let index = 0; index < piece.length; index += maxChars) {
        output.push(piece.slice(index, index + maxChars))
      }
      continue
    }

    if (`${current} ${piece}`.trim().length > maxChars && current) {
      output.push(current)
      current = piece
    } else {
      current = `${current} ${piece}`.trim()
    }
  }

  if (current) output.push(current)
  return output
}

function overlapTail(text: string, overlapTokens: number): string {
  if (overlapTokens <= 0) return ''
  const words = text.split(/\s+/).filter(Boolean)
  const overlapWords = Math.floor(overlapTokens / 1.33)
  return words.slice(Math.max(0, words.length - overlapWords)).join(' ')
}

function collectUnits(markdown: string): MarkdownUnit[] {
  const tree = parser.parse(markdown) as MdastNode
  const units: MarkdownUnit[] = []
  const headings: string[] = []

  for (const node of tree.children ?? []) {
    if (node.type === 'heading') {
      const depth = Math.max(1, Math.min(6, node.depth ?? 1))
      headings.length = Math.max(0, depth - 1)
      const heading = normalizeText(extractText(node))
      headings[depth - 1] = heading
      units.push({
        headingPath: headings.filter(Boolean).join(' > '),
        text: `# ${heading}`,
        atomic: true
      })
      continue
    }

    const text = normalizeText(extractText(node))
    if (!text) continue

    units.push({
      headingPath: headings.filter(Boolean).join(' > ') || null,
      text,
      atomic: node.type === 'code' || node.type === 'table'
    })
  }

  return units
}

/**
 * Splits Markdown at heading/paragraph/list boundaries and never divides a fenced
 * code block or table unless the block itself exceeds the hard token budget.
 */
export function chunkMarkdown({
  markdown,
  maxTokens = 512,
  overlapTokens = 80
}: {
  markdown: string
  maxTokens?: number
  overlapTokens?: number
}): MarkdownChunk[] {
  const units = collectUnits(markdown)
  const chunks: MarkdownChunk[] = []
  let currentText = ''
  let currentHeading: string | null = null

  function pushCurrent(): void {
    const text = currentText.trim()
    if (!text) return
    chunks.push({
      chunkIndex: chunks.length,
      headingPath: currentHeading,
      contentText: text,
      tokenCount: estimateTokenCount(text)
    })
    currentText = ''
  }

  for (const unit of units) {
    if (unit.text.startsWith('# ')) {
      pushCurrent()
      currentHeading = unit.headingPath
      currentText = unit.text
      continue
    }

    const parts = unit.atomic ? [unit.text] : splitSentences(unit.text, maxTokens)
    for (const part of parts) {
      const combined = `${currentText}\n\n${part}`.trim()
      if (currentText && estimateTokenCount(combined) > maxTokens) {
        const previous = currentText
        pushCurrent()
        const overlap = overlapTail(previous, overlapTokens)
        currentText = overlap ? `${overlap}\n\n${part}` : part
        currentHeading = unit.headingPath
      } else {
        currentText = combined
        currentHeading = unit.headingPath
      }
    }
  }

  pushCurrent()

  if (chunks.length > 0) return chunks
  const fallback = normalizeText(markdown)
  return fallback
    ? [
        {
          chunkIndex: 0,
          headingPath: null,
          contentText: fallback,
          tokenCount: estimateTokenCount(fallback)
        }
      ]
    : []
}

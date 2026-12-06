export interface ComposerTriggerMatch {
  kind: 'macro' | 'mention'
  query: string
  startIndex: number
  endIndex: number
}

/**
 * Detects an active `#macro` or `@mention` token ending at `cursorIndex` in the composer input.
 * Requires the trigger character (`#` or `@`) to appear at the start of text or after whitespace.
 */
export function detectComposerTrigger(
  text: string,
  cursorIndex: number
): ComposerTriggerMatch | null {
  const clampedCursor = Math.max(0, Math.min(cursorIndex, text.length))
  const beforeCursor = text.slice(0, clampedCursor)

  let start = clampedCursor - 1
  while (start >= 0) {
    const ch = beforeCursor[start]
    if (!ch || /\s/.test(ch)) {
      return null
    }
    if (ch === '#' || ch === '@') {
      const prevChar = start > 0 ? beforeCursor[start - 1] : null
      if (prevChar && !/\s/.test(prevChar)) {
        return null
      }
      return {
        kind: ch === '#' ? 'macro' : 'mention',
        query: beforeCursor.slice(start + 1),
        startIndex: start,
        endIndex: clampedCursor
      }
    }
    start -= 1
  }

  return null
}

/** Replaces the detected trigger slice in `text` with `replacement` and returns the new text + cursor. */
export function replaceComposerTrigger(
  text: string,
  trigger: ComposerTriggerMatch,
  replacement: string
): { text: string; cursorIndex: number } {
  const before = text.slice(0, trigger.startIndex)
  const after = text.slice(trigger.endIndex)
  const needsTrailingSpace = replacement.length > 0 && !after.startsWith(' ')
  const inserted = needsTrailingSpace ? `${replacement} ` : replacement
  return {
    text: `${before}${inserted}${after}`,
    cursorIndex: before.length + inserted.length
  }
}

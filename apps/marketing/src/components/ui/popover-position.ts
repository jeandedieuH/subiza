export type PopoverSide = 'top' | 'bottom' | 'left' | 'right'
export type PopoverAlign = 'start' | 'end'

export interface ComputePopoverPositionInput {
  triggerRect: DOMRect
  menuSize: { width: number; height: number }
  side?: PopoverSide
  align?: PopoverAlign
  offset?: number
  padding?: number
}

export interface ComputedPopoverPosition {
  top: number
  left: number
  transformOrigin: string
  resolvedSide: PopoverSide
}

/**
 * Computes fixed viewport coordinates for a portaled popover, flipping sides when
 * space is constrained and clamping inside the viewport bounds.
 */
export function computePopoverPosition({
  triggerRect,
  menuSize,
  side = 'bottom',
  align = 'start',
  offset = 6,
  padding = 8
}: ComputePopoverPositionInput): ComputedPopoverPosition {
  const vw = window.innerWidth
  const vh = window.innerHeight

  let resolvedSide: PopoverSide = side
  if (side === 'bottom') {
    const spaceBelow = vh - triggerRect.bottom - offset - padding
    const spaceAbove = triggerRect.top - offset - padding
    if (spaceBelow < menuSize.height && spaceAbove > spaceBelow) {
      resolvedSide = 'top'
    }
  } else if (side === 'top') {
    const spaceAbove = triggerRect.top - offset - padding
    const spaceBelow = vh - triggerRect.bottom - offset - padding
    if (spaceAbove < menuSize.height && spaceBelow > spaceAbove) {
      resolvedSide = 'bottom'
    }
  } else if (side === 'right') {
    const spaceRight = vw - triggerRect.right - offset - padding
    const spaceLeft = triggerRect.left - offset - padding
    if (spaceRight < menuSize.width && spaceLeft > spaceRight) {
      resolvedSide = 'left'
    }
  } else if (side === 'left') {
    const spaceLeft = triggerRect.left - offset - padding
    const spaceRight = vw - triggerRect.right - offset - padding
    if (spaceLeft < menuSize.width && spaceRight > spaceLeft) {
      resolvedSide = 'right'
    }
  }

  let top = 0
  let left = 0

  if (resolvedSide === 'bottom') {
    top = triggerRect.bottom + offset
    left = align === 'end' ? triggerRect.right - menuSize.width : triggerRect.left
  } else if (resolvedSide === 'top') {
    top = triggerRect.top - menuSize.height - offset
    left = align === 'end' ? triggerRect.right - menuSize.width : triggerRect.left
  } else if (resolvedSide === 'right') {
    left = triggerRect.right + offset
    top = align === 'end' ? triggerRect.bottom - menuSize.height : triggerRect.top
  } else {
    left = triggerRect.left - menuSize.width - offset
    top = align === 'end' ? triggerRect.bottom - menuSize.height : triggerRect.top
  }

  const maxLeft = Math.max(padding, vw - menuSize.width - padding)
  const maxTop = Math.max(padding, vh - menuSize.height - padding)

  const clampedLeft = Math.min(Math.max(padding, left), maxLeft)
  const clampedTop = Math.min(Math.max(padding, top), maxTop)

  const originY =
    resolvedSide === 'bottom'
      ? 'top'
      : resolvedSide === 'top'
        ? 'bottom'
        : align === 'end'
          ? 'bottom'
          : 'top'
  const originX =
    resolvedSide === 'right'
      ? 'left'
      : resolvedSide === 'left'
        ? 'right'
        : align === 'end'
          ? 'right'
          : 'left'

  return {
    top: clampedTop,
    left: clampedLeft,
    transformOrigin: `${originY} ${originX}`,
    resolvedSide
  }
}

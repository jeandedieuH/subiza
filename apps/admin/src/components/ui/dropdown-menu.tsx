import {
  cloneElement,
  type ReactElement,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type Ref,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState
} from 'react'
import { createPortal } from 'react-dom'
import {
  type ComputedPopoverPosition,
  computePopoverPosition,
  type PopoverAlign,
  type PopoverSide
} from '@/components/ui/popover-position'
import { cn } from '@/lib/utils'

interface TriggerElementProps {
  ref?: Ref<HTMLElement>
  onClick?: (event: ReactMouseEvent<HTMLElement>) => void
  onKeyDown?: (event: ReactKeyboardEvent<HTMLElement>) => void
  'aria-expanded'?: boolean
  'aria-haspopup'?: 'menu'
}

export interface PopoverMenuProps {
  trigger: ReactElement<TriggerElementProps>
  children: ReactNode
  open?: boolean
  onOpenChange?: (open: boolean) => void
  align?: PopoverAlign | 'left' | 'right'
  side?: PopoverSide
  offset?: number
  menuClassName?: string
}

function normalizeAlign(align: PopoverMenuProps['align']): PopoverAlign {
  if (align === 'left' || align === 'start') return 'start'
  return 'end'
}

export function PopoverMenu({
  trigger,
  children,
  open: controlledOpen,
  onOpenChange,
  align = 'end',
  side = 'bottom',
  offset = 6,
  menuClassName
}: PopoverMenuProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false)
  const triggerRef = useRef<HTMLElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const [position, setPosition] = useState<ComputedPopoverPosition | null>(null)

  const isControlled = controlledOpen !== undefined
  const isOpen = isControlled ? controlledOpen : uncontrolledOpen
  const normalizedAlign = normalizeAlign(align)

  const setOpen = useCallback(
    (next: boolean) => {
      if (!isControlled) setUncontrolledOpen(next)
      onOpenChange?.(next)
    },
    [isControlled, onOpenChange]
  )

  const updatePosition = useCallback(() => {
    const triggerEl = triggerRef.current
    const menuEl = menuRef.current
    if (!triggerEl || !menuEl) return

    const triggerRect = triggerEl.getBoundingClientRect()
    const menuRect = menuEl.getBoundingClientRect()
    const next = computePopoverPosition({
      triggerRect,
      menuSize: { width: menuRect.width, height: menuRect.height },
      side,
      align: normalizedAlign,
      offset
    })
    setPosition(next)
  }, [side, normalizedAlign, offset])

  useLayoutEffect(() => {
    if (!isOpen) {
      setPosition(null)
      return
    }
    updatePosition()
  }, [isOpen, updatePosition])

  useEffect(() => {
    if (!isOpen) return

    function handlePointerDown(event: MouseEvent) {
      const target = event.target as Node
      if (target instanceof Element && target.closest('[data-select-listbox="true"]')) {
        return
      }
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return
      }
      setOpen(false)
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        if (document.querySelector('[data-select-listbox="true"]')) {
          return
        }
        event.stopPropagation()
        setOpen(false)
        triggerRef.current?.focus()
        return
      }

      const menuEl = menuRef.current
      if (!menuEl) return

      const items = Array.from(
        menuEl.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not([disabled])')
      )
      if (items.length === 0) return

      const activeIndex = items.indexOf(document.activeElement as HTMLButtonElement)
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        const nextIndex = activeIndex < items.length - 1 ? activeIndex + 1 : 0
        items[nextIndex]?.focus()
      } else if (event.key === 'ArrowUp') {
        event.preventDefault()
        const prevIndex = activeIndex > 0 ? activeIndex - 1 : items.length - 1
        items[prevIndex]?.focus()
      } else if (event.key === 'Home') {
        event.preventDefault()
        items[0]?.focus()
      } else if (event.key === 'End') {
        event.preventDefault()
        items[items.length - 1]?.focus()
      }
    }

    function handleViewportChange(event: Event) {
      if (event.type === 'scroll' && menuRef.current?.contains(event.target as Node)) {
        return
      }
      updatePosition()
    }

    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    window.addEventListener('resize', handleViewportChange)
    window.addEventListener('scroll', handleViewportChange, true)

    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('resize', handleViewportChange)
      window.removeEventListener('scroll', handleViewportChange, true)
    }
  }, [isOpen, setOpen, updatePosition])

  const enhancedTrigger = cloneElement(trigger, {
    ref: (node: HTMLElement | null) => {
      triggerRef.current = node
    },
    'aria-expanded': isOpen,
    'aria-haspopup': 'menu',
    onClick: (event: ReactMouseEvent<HTMLElement>) => {
      trigger.props.onClick?.(event)
      setOpen(!isOpen)
    },
    onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => {
      trigger.props.onKeyDown?.(event)
      if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && !isOpen) {
        event.preventDefault()
        setOpen(true)
      }
    }
  })

  return (
    <>
      {enhancedTrigger}
      {isOpen && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={menuRef}
              role="menu"
              style={{
                position: 'fixed',
                top: position ? `${position.top}px` : '-9999px',
                left: position ? `${position.left}px` : '-9999px',
                transformOrigin: position?.transformOrigin ?? 'top left',
                visibility: position ? 'visible' : 'hidden'
              }}
              className={cn(
                'popover-enter z-50 min-w-[10rem] overflow-hidden rounded-xl border border-border/90 bg-popover/98 p-1.5 text-popover-foreground backdrop-blur-xl shadow-[0_14px_38px_-10px_rgb(0_0_0/0.5),0_4px_14px_-4px_rgb(0_0_0/0.25)] ring-1 ring-black/5 dark:ring-white/[0.06]',
                menuClassName
              )}
            >
              <div
                aria-hidden="true"
                className="gold-hairline pointer-events-none absolute inset-x-0 top-0 h-px opacity-75"
              />
              {children}
            </div>,
            document.body
          )
        : null}
    </>
  )
}

export interface MenuItemProps {
  children: ReactNode
  onSelect?: () => void
  icon?: ReactNode
  rightSlot?: ReactNode
  tone?: 'default' | 'destructive'
  selected?: boolean
  disabled?: boolean
  className?: string
}

export function MenuItem({
  children,
  onSelect,
  icon,
  rightSlot,
  tone = 'default',
  selected = false,
  disabled = false,
  className
}: MenuItemProps) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onSelect}
      className={cn(
        'flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs transition-colors focus-visible:bg-accent focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50',
        tone === 'destructive'
          ? 'text-destructive hover:bg-destructive-subtle focus-visible:bg-destructive-subtle'
          : selected
            ? 'bg-primary-subtle/75 font-medium text-foreground hover:bg-primary-subtle'
            : 'text-foreground/90 hover:bg-accent hover:text-foreground',
        className
      )}
    >
      <span className="flex min-w-0 items-center gap-2">
        {icon ? <span className="shrink-0 text-subtle-foreground">{icon}</span> : null}
        <span className="truncate">{children}</span>
      </span>
      {rightSlot ? <span className="shrink-0">{rightSlot}</span> : null}
    </button>
  )
}

export function MenuLabel({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        'px-2.5 py-1.5 type-micro font-semibold uppercase tracking-wider text-subtle-foreground',
        className
      )}
    >
      {children}
    </div>
  )
}

export function MenuSeparator() {
  return <div className="my-1.5 h-px bg-border/80" />
}

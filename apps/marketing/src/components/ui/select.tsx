import { Check, ChevronDown } from 'lucide-react'
import {
  Children,
  type ComponentPropsWithRef,
  isValidElement,
  type ReactElement,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from 'react'
import { createPortal } from 'react-dom'
import {
  type ComputedPopoverPosition,
  computePopoverPosition
} from '@/components/ui/popover-position'
import { cn } from '@/lib/utils'

export type SelectSize = 'sm' | 'md' | 'lg'

export interface SelectProps extends Omit<ComponentPropsWithRef<'select'>, 'size'> {
  size?: SelectSize
  leadingIcon?: ReactNode
  wrapperClassName?: string
  placeholder?: string
}

const SIZE_CLASSES: Record<SelectSize, string> = {
  sm: 'h-8 px-2.5 text-xs',
  md: 'h-9 px-3 text-xs',
  lg: 'h-10 px-3.5 text-xs'
}

interface ParsedOption {
  value: string
  label: string
  disabled: boolean
}

function nodeToText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(nodeToText).join('')
  if (isValidElement<{ children?: ReactNode }>(node)) return nodeToText(node.props.children)
  return ''
}

function extractOptions(children: ReactNode): ParsedOption[] {
  const options: ParsedOption[] = []

  function walk(nodes: ReactNode) {
    for (const child of Children.toArray(nodes)) {
      if (!isValidElement(child)) continue
      if (child.type === 'option') {
        const optEl = child as ReactElement<ComponentPropsWithRef<'option'>>
        const label = nodeToText(optEl.props.children).trim()
        const value = optEl.props.value !== undefined ? String(optEl.props.value) : label
        options.push({
          value,
          label: label || value,
          disabled: Boolean(optEl.props.disabled)
        })
      } else if (isValidElement<{ children?: ReactNode }>(child) && child.props.children) {
        walk(child.props.children)
      }
    }
  }

  walk(children)
  return options
}

function setNativeSelectValue(selectEl: HTMLSelectElement, nextValue: string) {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')
  if (descriptor?.set) {
    descriptor.set.call(selectEl, nextValue)
  } else {
    selectEl.value = nextValue
  }
  selectEl.dispatchEvent(new Event('change', { bubbles: true }))
}

export function Select({
  className,
  wrapperClassName,
  size = 'md',
  leadingIcon,
  placeholder = 'Select...',
  children,
  value,
  defaultValue,
  onChange,
  onBlur,
  disabled = false,
  id,
  name,
  required,
  ref,
  'aria-label': ariaLabel,
  'aria-invalid': ariaInvalid,
  'aria-describedby': ariaDescribedBy,
  ...restProps
}: SelectProps) {
  const options = useMemo(() => extractOptions(children), [children])
  const isControlled = value !== undefined
  const [uncontrolledValue, setUncontrolledValue] = useState<string>(() =>
    defaultValue !== undefined ? String(defaultValue) : (options[0]?.value ?? '')
  )
  const [isOpen, setIsOpen] = useState(false)
  const [highlightedIndex, setHighlightedIndex] = useState(0)
  const [position, setPosition] = useState<ComputedPopoverPosition | null>(null)
  const [triggerWidth, setTriggerWidth] = useState<number>(0)

  const listboxId = useId()
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const listboxRef = useRef<HTMLDivElement | null>(null)
  const selectRef = useRef<HTMLSelectElement | null>(null)

  const assignSelectRef = useCallback(
    (node: HTMLSelectElement | null) => {
      selectRef.current = node
      if (typeof ref === 'function') {
        ref(node)
      } else if (ref && typeof ref === 'object') {
        ref.current = node
      }
    },
    [ref]
  )

  const currentValue = isControlled ? String(value) : uncontrolledValue
  const selectedIndex = options.findIndex((opt) => opt.value === currentValue)
  const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : options[0]

  // Keep uncontrolled display synced with external DOM mutations (e.g. react-hook-form reset())
  useEffect(() => {
    const selectEl = selectRef.current
    if (!selectEl || isControlled) return

    if (selectEl.value !== uncontrolledValue) {
      setUncontrolledValue(selectEl.value)
    }

    const form = selectEl.form
    if (!form) return
    function handleReset() {
      queueMicrotask(() => {
        if (selectRef.current) setUncontrolledValue(selectRef.current.value)
      })
    }
    form.addEventListener('reset', handleReset)
    return () => form.removeEventListener('reset', handleReset)
  }, [isControlled, uncontrolledValue])

  const updatePosition = useCallback(() => {
    const triggerEl = triggerRef.current
    const listEl = listboxRef.current
    if (!triggerEl || !listEl) return

    const triggerRect = triggerEl.getBoundingClientRect()
    const listRect = listEl.getBoundingClientRect()
    setTriggerWidth(triggerRect.width)
    setPosition(
      computePopoverPosition({
        triggerRect,
        menuSize: {
          width: Math.max(triggerRect.width, listRect.width),
          height: listRect.height
        },
        side: 'bottom',
        align: 'start',
        offset: 6
      })
    )
  }, [])

  useLayoutEffect(() => {
    if (!isOpen) {
      setPosition(null)
      return
    }
    setHighlightedIndex(Math.max(selectedIndex, 0))
    updatePosition()
  }, [isOpen, selectedIndex, updatePosition])

  useEffect(() => {
    if (!isOpen || !listboxRef.current) return
    const activeOption = listboxRef.current.querySelector<HTMLElement>(
      `[data-option-index="${highlightedIndex}"]`
    )
    activeOption?.scrollIntoView({ block: 'nearest' })
  }, [isOpen, highlightedIndex])

  useEffect(() => {
    if (!isOpen) return

    function handlePointerDown(event: MouseEvent) {
      const target = event.target as Node
      if (triggerRef.current?.contains(target) || listboxRef.current?.contains(target)) {
        return
      }
      setIsOpen(false)
    }

    function handleViewportChange(event: Event) {
      if (event.type === 'scroll' && listboxRef.current?.contains(event.target as Node)) {
        return
      }
      updatePosition()
    }

    document.addEventListener('mousedown', handlePointerDown)
    window.addEventListener('resize', handleViewportChange)
    window.addEventListener('scroll', handleViewportChange, true)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      window.removeEventListener('resize', handleViewportChange)
      window.removeEventListener('scroll', handleViewportChange, true)
    }
  }, [isOpen, updatePosition])

  function selectOption(option: ParsedOption) {
    if (option.disabled) return
    if (!isControlled) setUncontrolledValue(option.value)
    // Sync hidden native <select> so form libraries and native change listeners stay aligned
    if (selectRef.current) {
      setNativeSelectValue(selectRef.current, option.value)
    }
    setIsOpen(false)
    triggerRef.current?.focus()
  }

  function moveHighlight(delta: number) {
    if (options.length === 0) return
    let next = highlightedIndex
    for (let step = 0; step < options.length; step += 1) {
      next = (next + delta + options.length) % options.length
      if (!options[next]?.disabled) {
        setHighlightedIndex(next)
        return
      }
    }
  }

  function handleTriggerKeyDown(event: React.KeyboardEvent<HTMLButtonElement>) {
    if (disabled) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (!isOpen) {
        setIsOpen(true)
      } else {
        moveHighlight(1)
      }
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      if (!isOpen) {
        setIsOpen(true)
      } else {
        moveHighlight(-1)
      }
    } else if (event.key === 'Home' && isOpen) {
      event.preventDefault()
      const firstEnabled = options.findIndex((o) => !o.disabled)
      if (firstEnabled >= 0) setHighlightedIndex(firstEnabled)
    } else if (event.key === 'End' && isOpen) {
      event.preventDefault()
      for (let i = options.length - 1; i >= 0; i -= 1) {
        if (!options[i]?.disabled) {
          setHighlightedIndex(i)
          break
        }
      }
    } else if (event.key === 'Enter' || event.key === ' ') {
      if (isOpen) {
        event.preventDefault()
        const opt = options[highlightedIndex]
        if (opt) selectOption(opt)
      }
    } else if (event.key === 'Escape' && isOpen) {
      event.preventDefault()
      event.stopPropagation()
      setIsOpen(false)
    } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const char = event.key.toLowerCase()
      const matchIdx = options.findIndex(
        (opt) => !opt.disabled && opt.label.toLowerCase().startsWith(char)
      )
      if (matchIdx >= 0) {
        if (isOpen) {
          setHighlightedIndex(matchIdx)
        } else if (options[matchIdx]) {
          selectOption(options[matchIdx])
        }
      }
    }
  }

  const activeDescendantId =
    isOpen && options[highlightedIndex] ? `${listboxId}-opt-${highlightedIndex}` : undefined

  return (
    <div className={cn('relative', wrapperClassName)}>
      {/* Hidden native select preserves react-hook-form register(), validation, and form resets */}
      <select
        ref={assignSelectRef}
        name={name}
        value={value}
        defaultValue={defaultValue}
        onChange={(event) => {
          if (!isControlled) setUncontrolledValue(event.target.value)
          onChange?.(event)
        }}
        onBlur={onBlur}
        disabled={disabled}
        required={required}
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only pointer-events-none"
        {...restProps}
      >
        {children}
      </select>

      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-invalid={ariaInvalid}
        aria-describedby={ariaDescribedBy}
        aria-expanded={isOpen}
        aria-haspopup="listbox"
        aria-controls={isOpen ? listboxId : undefined}
        aria-activedescendant={activeDescendantId}
        disabled={disabled}
        onClick={() => !disabled && setIsOpen((prev) => !prev)}
        onKeyDown={handleTriggerKeyDown}
        onBlur={() => {
          // Trigger blur validation when focus leaves both trigger and listbox
          queueMicrotask(() => {
            const active = document.activeElement
            if (!triggerRef.current?.contains(active) && !listboxRef.current?.contains(active)) {
              selectRef.current?.dispatchEvent(new Event('blur', { bubbles: true }))
            }
          })
        }}
        className={cn(
          'flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-input/90 bg-card/90 py-1.5 text-start text-foreground transition-[border-color,box-shadow,background-color] duration-150 hover:border-subtle-foreground/60 hover:bg-card focus-visible:border-primary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20 aria-invalid:border-destructive/80 disabled:cursor-not-allowed disabled:opacity-50',
          SIZE_CLASSES[size],
          isOpen && 'border-primary/60 bg-card ring-2 ring-primary/15',
          className
        )}
      >
        <span className="flex min-w-0 items-center gap-2">
          {leadingIcon ? (
            <span className="shrink-0" aria-hidden="true">
              {leadingIcon}
            </span>
          ) : null}
          <span className="truncate">{selectedOption?.label ?? placeholder}</span>
        </span>
        <ChevronDown
          aria-hidden="true"
          className={cn(
            'h-3.5 w-3.5 shrink-0 text-subtle-foreground transition-transform duration-150',
            isOpen && 'rotate-180 text-primary-text'
          )}
        />
      </button>

      {isOpen && typeof document !== 'undefined'
        ? createPortal(
            <div
              id={listboxId}
              ref={listboxRef}
              role="listbox"
              aria-label={ariaLabel ?? 'Options'}
              // Marker allows parent Dialog/PopoverMenu layers to ignore clicks and Escape while open;
              // pointer-events-auto keeps options clickable inside modal dialogs that lock body pointer events.
              data-select-listbox="true"
              style={{
                position: 'fixed',
                top: position ? `${position.top}px` : '-9999px',
                left: position ? `${position.left}px` : '-9999px',
                minWidth: triggerWidth > 0 ? `${triggerWidth}px` : undefined,
                transformOrigin: position?.transformOrigin ?? 'top left',
                visibility: position ? 'visible' : 'hidden'
              }}
              className="popover-enter pointer-events-auto z-[60] max-h-60 overflow-y-auto rounded-xl border border-border/90 bg-popover/98 p-1.5 text-popover-foreground backdrop-blur-xl shadow-[0_14px_38px_-10px_rgb(0_0_0/0.5),0_4px_14px_-4px_rgb(0_0_0/0.25)] ring-1 ring-black/5 dark:ring-white/[0.06]"
            >
              <div
                aria-hidden="true"
                className="gold-hairline pointer-events-none sticky top-0 -mt-1.5 mb-1 h-px opacity-75"
              />
              {options.map((option, index) => {
                const isSelected = option.value === selectedOption?.value
                const isHighlighted = index === highlightedIndex
                return (
                  <button
                    key={`${option.value}:${option.label}`}
                    id={`${listboxId}-opt-${index}`}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    data-option-index={index}
                    disabled={option.disabled}
                    onMouseEnter={() => setHighlightedIndex(index)}
                    onMouseDown={(event) => {
                      // Prevent trigger blur before option selection completes
                      event.preventDefault()
                    }}
                    onClick={() => selectOption(option)}
                    className={cn(
                      'flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-start text-xs transition-colors disabled:pointer-events-none disabled:opacity-45',
                      isSelected
                        ? 'bg-primary-subtle/75 font-medium text-foreground'
                        : isHighlighted
                          ? 'bg-accent text-foreground'
                          : 'text-foreground/90 hover:bg-accent'
                    )}
                  >
                    <span className="truncate">{option.label}</span>
                    {isSelected ? (
                      <Check className="h-3.5 w-3.5 shrink-0 text-primary-text" />
                    ) : null}
                  </button>
                )
              })}
            </div>,
            document.body
          )
        : null}
    </div>
  )
}

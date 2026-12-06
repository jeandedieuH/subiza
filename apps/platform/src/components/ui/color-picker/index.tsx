import {
  DEFAULT_BRAND_COLOR,
  type HsvColor,
  hexToHsv,
  hsvToHex,
  normalizeHexColor
} from '@subiza/shared'
import { ChevronDown, Pipette, X } from 'lucide-react'
import {
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from 'react'
import { createPortal } from 'react-dom'
import { Button } from '@/components/ui/button'
import { ColorArea } from '@/components/ui/color-picker/color-area'
import { ColorSwatches } from '@/components/ui/color-picker/color-swatches'
import { HueSlider } from '@/components/ui/color-picker/hue-slider'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  type ComputedPopoverPosition,
  computePopoverPosition,
  type PopoverAlign
} from '@/components/ui/popover-position'
import { cn } from '@/lib/utils'

export const DEFAULT_COLOR_SWATCHES = [
  '#D6A829',
  '#6366F1',
  '#2563EB',
  '#0891B2',
  '#059669',
  '#65A30D',
  '#F97316',
  '#DC2626',
  '#DB2777',
  '#7C3AED'
] as const

const FALLBACK_HSV: HsvColor = { h: 45, s: 77, v: 84 }

interface EyeDropperResult {
  sRGBHex: string
}

interface EyeDropperInstance {
  open(): Promise<EyeDropperResult>
}

type EyeDropperConstructor = new () => EyeDropperInstance

function getEyeDropperConstructor(): EyeDropperConstructor | null {
  if (typeof window === 'undefined') return null
  return (window as Window & { EyeDropper?: EyeDropperConstructor }).EyeDropper ?? null
}

export interface ColorPickerProps {
  id?: string
  name?: string
  value: string
  onChange: (value: string) => void
  swatches?: readonly string[]
  disabled?: boolean
  align?: PopoverAlign
  className?: string
  triggerClassName?: string
  'aria-label'?: string
  'aria-describedby'?: string
}

export function ColorPicker({
  id,
  name,
  value,
  onChange,
  swatches = DEFAULT_COLOR_SWATCHES,
  disabled = false,
  align = 'start',
  className,
  triggerClassName,
  'aria-label': ariaLabel,
  'aria-describedby': ariaDescribedBy
}: ColorPickerProps) {
  const generatedId = useId().replace(/:/g, '')
  const pickerId = id ?? `color-picker-${generatedId}`
  const panelId = `${pickerId}-panel`
  const hexInputId = `${pickerId}-hex`
  const hexErrorId = `${pickerId}-hex-error`

  const colorValue = useMemo(() => normalizeHexColor(value) ?? DEFAULT_BRAND_COLOR, [value])
  const hsv = useMemo(() => hexToHsv(colorValue) ?? FALLBACK_HSV, [colorValue])

  const [isOpen, setIsOpen] = useState(false)
  const [position, setPosition] = useState<ComputedPopoverPosition | null>(null)
  const [draftHex, setDraftHex] = useState(colorValue)
  const [showHexError, setShowHexError] = useState(false)

  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)
  const colorAreaThumbRef = useRef<HTMLDivElement | null>(null)
  const hexInputRef = useRef<HTMLInputElement | null>(null)

  const isHexInvalid = normalizeHexColor(draftHex) === null
  const shouldShowHexError = showHexError && isHexInvalid
  const eyeDropperConstructor = getEyeDropperConstructor()

  // Keep the editable hex text in sync when the color changes from the area,
  // hue slider, presets, eye dropper, or the parent form.
  useEffect(() => {
    setDraftHex((currentDraft) =>
      normalizeHexColor(currentDraft) === colorValue ? currentDraft : colorValue
    )
  }, [colorValue])

  const closePicker = useCallback(
    (restoreFocus = false) => {
      setIsOpen(false)
      setDraftHex(colorValue)
      setShowHexError(false)
      if (restoreFocus) {
        requestAnimationFrame(() => triggerRef.current?.focus())
      }
    },
    [colorValue]
  )

  const updatePosition = useCallback(() => {
    const triggerEl = triggerRef.current
    const panelEl = panelRef.current
    if (!triggerEl || !panelEl) return

    const triggerRect = triggerEl.getBoundingClientRect()
    const panelRect = panelEl.getBoundingClientRect()
    setPosition(
      computePopoverPosition({
        triggerRect,
        menuSize: { width: panelRect.width, height: panelRect.height },
        side: 'bottom',
        align,
        offset: 8
      })
    )
  }, [align])

  useLayoutEffect(() => {
    if (!isOpen) {
      setPosition(null)
      return
    }
    updatePosition()
  }, [isOpen, updatePosition])

  useEffect(() => {
    if (!isOpen) return

    const focusFrame = requestAnimationFrame(() => {
      colorAreaThumbRef.current?.focus()
    })
    return () => cancelAnimationFrame(focusFrame)
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) return

    function handlePointerDown(event: MouseEvent) {
      const target = event.target as Node
      if (triggerRef.current?.contains(target) || panelRef.current?.contains(target)) return
      closePicker(false)
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      closePicker(true)
    }

    function handleFocusIn(event: FocusEvent) {
      const target = event.target as Node | null
      if (!target) return
      if (triggerRef.current?.contains(target) || panelRef.current?.contains(target)) return
      closePicker(false)
    }

    function handleViewportChange(event: Event) {
      if (event.type === 'scroll' && panelRef.current?.contains(event.target as Node)) return
      updatePosition()
    }

    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    document.addEventListener('focusin', handleFocusIn)
    window.addEventListener('resize', handleViewportChange)
    window.addEventListener('scroll', handleViewportChange, true)

    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
      document.removeEventListener('focusin', handleFocusIn)
      window.removeEventListener('resize', handleViewportChange)
      window.removeEventListener('scroll', handleViewportChange, true)
    }
  }, [isOpen, closePicker, updatePosition])

  useEffect(() => {
    if (disabled) closePicker(false)
  }, [disabled, closePicker])

  function commitColor(nextColor: string) {
    const normalized = normalizeHexColor(nextColor)
    if (!normalized) return

    setDraftHex(normalized)
    setShowHexError(false)
    onChange(normalized)
  }

  function handleAreaChange(nextChannels: { saturation: number; brightness: number }) {
    commitColor(
      hsvToHex({
        h: hsv.h,
        s: nextChannels.saturation,
        v: nextChannels.brightness
      })
    )
  }

  function handleHueChange(nextHue: number) {
    commitColor(hsvToHex({ h: nextHue, s: hsv.s, v: hsv.v }))
  }

  function handleHexInputChange(nextValue: string) {
    setDraftHex(nextValue)
    const normalized = normalizeHexColor(nextValue)
    if (!normalized) return

    setShowHexError(false)

    // Commit full RGB values immediately, but do not mistake the first three
    // digits of an in-progress six-digit value for an intentional shorthand.
    const digitCount = nextValue.trim().replace(/^#/, '').length
    if (digitCount === 6 || digitCount === 8) onChange(normalized)
  }

  function handleHexBlur() {
    const normalized = normalizeHexColor(draftHex)
    if (normalized) {
      setDraftHex(normalized)
      setShowHexError(false)
      onChange(normalized)
    } else {
      setShowHexError(true)
    }
  }

  function handleHexKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') {
      // Prevent the surrounding settings form from submitting while the user is
      // still editing the color inside this popover.
      event.preventDefault()
      const normalized = normalizeHexColor(draftHex)
      if (normalized) {
        setDraftHex(normalized)
        setShowHexError(false)
        onChange(normalized)
      } else {
        setShowHexError(true)
      }
      return
    }

    if (event.key === 'Escape') {
      // First Escape restores the last valid value; the next one closes the popover.
      event.preventDefault()
      event.stopPropagation()
      setDraftHex(colorValue)
      setShowHexError(false)
    }
  }

  async function handlePickFromScreen() {
    const Constructor = getEyeDropperConstructor()
    if (!Constructor) return

    try {
      const result = await new Constructor().open()
      commitColor(result.sRGBHex)
    } catch {
      // EyeDropper rejects both user cancellation and permission denial; either
      // way there is no selected color to apply.
    }
  }

  function handleDone() {
    const normalized = normalizeHexColor(draftHex)
    if (!normalized) {
      setShowHexError(true)
      hexInputRef.current?.focus()
      return
    }

    commitColor(normalized)
    closePicker(true)
  }

  function handleTriggerClick() {
    if (disabled) return
    if (!isOpen) {
      setDraftHex(colorValue)
      setShowHexError(false)
    }
    setIsOpen((open) => !open)
  }

  return (
    <div className={cn('inline-flex', className)}>
      {name ? <input type="hidden" name={name} value={colorValue} /> : null}
      <button
        ref={triggerRef}
        id={pickerId}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-describedby={ariaDescribedBy}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-controls={isOpen ? panelId : undefined}
        onClick={handleTriggerClick}
        className={cn(
          'group flex h-9 w-36 cursor-pointer items-center gap-2 rounded-lg border border-input/90 bg-background/80 px-2 py-1 text-left text-xs text-foreground transition-[border-color,box-shadow,background-color] duration-150 hover:border-subtle-foreground/50 hover:bg-card focus-visible:border-primary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20 disabled:cursor-not-allowed disabled:opacity-50',
          isOpen && 'border-primary/60 bg-card ring-2 ring-primary/15',
          triggerClassName
        )}
      >
        <span
          aria-hidden="true"
          className="color-picker-color-surface size-5 shrink-0 rounded-md border border-black/15 shadow-[inset_0_1px_0_rgb(255_255_255/0.22)] dark:border-white/20"
          style={{ backgroundColor: colorValue }}
        />
        <span className="min-w-0 flex-1 truncate font-mono text-xs">{colorValue}</span>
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
              ref={panelRef}
              id={panelId}
              role="dialog"
              aria-label={ariaLabel ?? 'Color picker'}
              style={{
                position: 'fixed',
                top: position ? `${position.top}px` : '-9999px',
                left: position ? `${position.left}px` : '-9999px',
                transformOrigin: position?.transformOrigin ?? 'top left',
                visibility: position ? 'visible' : 'hidden'
              }}
              className="popover-enter z-50 flex w-[17.5rem] max-w-[calc(100vw-1rem)] flex-col gap-3 max-h-[calc(100dvh-1rem)] overflow-y-auto rounded-2xl border border-border/90 bg-popover/98 p-3 text-popover-foreground shadow-[0_18px_44px_-12px_rgb(0_0_0/0.48),0_5px_16px_-5px_rgb(0_0_0/0.22)] ring-1 ring-black/5 backdrop-blur-xl dark:ring-white/[0.06]"
            >
              <div
                aria-hidden="true"
                className="gold-hairline pointer-events-none absolute inset-x-0 top-0 h-px opacity-75"
              />

              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-foreground">Choose color</p>
                  <p className="type-caption text-muted-foreground">
                    Pick visually or enter a hex value.
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="xs"
                  aria-label="Close color picker"
                  onClick={() => closePicker(true)}
                  className="h-7 w-7 shrink-0 px-0"
                >
                  <X aria-hidden="true" className="h-3.5 w-3.5" />
                </Button>
              </div>

              <ColorArea
                hue={hsv.h}
                saturation={hsv.s}
                brightness={hsv.v}
                disabled={disabled}
                thumbRef={colorAreaThumbRef}
                onChange={handleAreaChange}
              />

              <HueSlider hue={hsv.h} disabled={disabled} onChange={handleHueChange} />

              <div className="flex items-end gap-2">
                <div className="min-w-0 flex-1">
                  <Label
                    htmlFor={hexInputId}
                    className="type-micro mb-1 font-medium uppercase tracking-wider text-subtle-foreground"
                  >
                    Hex
                  </Label>
                  <Input
                    ref={hexInputRef}
                    id={hexInputId}
                    value={draftHex}
                    disabled={disabled}
                    aria-invalid={shouldShowHexError}
                    aria-describedby={shouldShowHexError ? hexErrorId : undefined}
                    onChange={(event) => handleHexInputChange(event.target.value)}
                    onBlur={handleHexBlur}
                    onKeyDown={handleHexKeyDown}
                    placeholder="#D6A829"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    maxLength={9}
                    className="h-8 font-mono text-xs"
                  />
                </div>
                {eyeDropperConstructor ? (
                  <Button
                    variant="outline"
                    size="icon"
                    aria-label="Pick color from screen"
                    disabled={disabled}
                    onClick={handlePickFromScreen}
                    className="h-8 w-8 shrink-0"
                  >
                    <Pipette aria-hidden="true" className="h-3.5 w-3.5" />
                  </Button>
                ) : null}
              </div>
              {shouldShowHexError ? (
                <p id={hexErrorId} className="-mt-1 text-xs text-destructive">
                  Enter a valid hex color.
                </p>
              ) : null}

              <ColorSwatches
                colors={swatches}
                currentColor={colorValue}
                disabled={disabled}
                onSelect={commitColor}
              />

              <div className="flex items-center justify-between gap-2 border-t border-border/75 pt-3">
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="color-picker-color-surface size-5 shrink-0 rounded-md border border-black/15 dark:border-white/20"
                    style={{ backgroundColor: colorValue }}
                  />
                  <output className="truncate font-mono text-xs text-muted-foreground">
                    {colorValue}
                  </output>
                </div>
                <Button variant="secondary" size="xs" onClick={handleDone}>
                  Done
                </Button>
              </div>
            </div>,
            document.body
          )
        : null}
    </div>
  )
}

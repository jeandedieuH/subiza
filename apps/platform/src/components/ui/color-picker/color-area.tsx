import { hsvToHex, normalizeHue } from '@subiza/shared'
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useId,
  useRef,
  useState
} from 'react'
import { cn } from '@/lib/utils'

export interface ColorAreaProps {
  hue: number
  saturation: number
  brightness: number
  disabled?: boolean
  thumbRef?: RefObject<HTMLDivElement | null>
  onChange: (value: { saturation: number; brightness: number }) => void
}

function clampChannel(value: number): number {
  return Math.min(Math.max(value, 0), 100)
}

function roundChannel(value: number): number {
  return Math.round(value * 100) / 100
}

export function ColorArea({
  hue,
  saturation,
  brightness,
  disabled = false,
  thumbRef,
  onChange
}: ColorAreaProps) {
  const instructionsId = useId()
  const areaRef = useRef<HTMLDivElement | null>(null)
  const [isDragging, setIsDragging] = useState(false)

  const normalizedHue = normalizeHue(hue)
  const currentColor = hsvToHex({ h: normalizedHue, s: saturation, v: brightness })
  const roundedSaturation = Math.round(saturation)
  const roundedBrightness = Math.round(brightness)

  function updateFromPointer(event: ReactPointerEvent<HTMLDivElement>) {
    const area = areaRef.current
    if (!area) return

    const rect = area.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return

    const x = Math.min(Math.max((event.clientX - rect.left) / rect.width, 0), 1)
    const y = Math.min(Math.max((event.clientY - rect.top) / rect.height, 0), 1)

    onChange({
      saturation: roundChannel(x * 100),
      brightness: roundChannel((1 - y) * 100)
    })
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (disabled || event.button !== 0) return

    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    setIsDragging(true)
    updateFromPointer(event)
    thumbRef?.current?.focus()
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (disabled || !isDragging) return
    updateFromPointer(event)
  }

  function finishPointerDrag(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    setIsDragging(false)
  }

  function handleThumbKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (disabled) return

    const step = event.shiftKey ? 10 : 1
    let nextSaturation = saturation
    let nextBrightness = brightness

    switch (event.key) {
      case 'ArrowLeft':
        nextSaturation -= step
        break
      case 'ArrowRight':
        nextSaturation += step
        break
      case 'ArrowDown':
        nextBrightness -= step
        break
      case 'ArrowUp':
        nextBrightness += step
        break
      case 'PageDown':
        nextBrightness -= 10
        break
      case 'PageUp':
        nextBrightness += 10
        break
      case 'Home':
        nextSaturation = 0
        break
      case 'End':
        nextSaturation = 100
        break
      default:
        return
    }

    event.preventDefault()
    onChange({
      saturation: clampChannel(nextSaturation),
      brightness: clampChannel(nextBrightness)
    })
  }

  return (
    <div
      ref={areaRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishPointerDrag}
      onPointerCancel={finishPointerDrag}
      onLostPointerCapture={() => setIsDragging(false)}
      className={cn(
        'color-picker-color-surface relative h-40 touch-none overflow-hidden rounded-xl border border-black/15 shadow-[inset_0_1px_3px_rgb(0_0_0/0.18)] dark:border-white/15',
        disabled ? 'cursor-not-allowed opacity-55' : 'cursor-crosshair'
      )}
      style={{
        background: `linear-gradient(to top, rgb(0 0 0), transparent), linear-gradient(to right, rgb(255 255 255), transparent), hsl(${normalizedHue} 100% 50%)`
      }}
    >
      <span id={instructionsId} className="sr-only">
        Use left and right arrows to adjust saturation. Use up and down arrows to adjust brightness.
        Hold Shift for larger steps.
      </span>
      <div
        ref={thumbRef}
        data-color-area-thumb
        role="slider"
        aria-roledescription="2D slider"
        aria-label="Saturation and brightness"
        aria-describedby={instructionsId}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={roundedSaturation}
        aria-valuetext={`${roundedSaturation}% saturation, ${roundedBrightness}% brightness`}
        tabIndex={disabled ? -1 : 0}
        onKeyDown={handleThumbKeyDown}
        className={cn(
          'absolute z-10 size-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgb(0_0_0/0.42),0_2px_6px_rgb(0_0_0/0.35)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-transparent',
          isDragging && 'scale-110',
          disabled ? 'cursor-not-allowed' : 'cursor-grab active:cursor-grabbing'
        )}
        style={{
          left: `${saturation}%`,
          top: `${100 - brightness}%`,
          backgroundColor: currentColor
        }}
      />
    </div>
  )
}

import { getBrandForeground, normalizeHexColor } from '@subiza/shared'
import { Check } from 'lucide-react'
import { useMemo } from 'react'
import { cn } from '@/lib/utils'

export interface ColorSwatchesProps {
  colors: readonly string[]
  currentColor: string
  disabled?: boolean
  onSelect: (color: string) => void
}

export function ColorSwatches({
  colors,
  currentColor,
  disabled = false,
  onSelect
}: ColorSwatchesProps) {
  const swatches = useMemo(() => {
    const seen = new Set<string>()
    const normalizedColors: string[] = []

    for (const color of colors) {
      const normalized = normalizeHexColor(color)
      if (!normalized || seen.has(normalized)) continue
      seen.add(normalized)
      normalizedColors.push(normalized)
    }

    return normalizedColors
  }, [colors])

  if (swatches.length === 0) return null

  return (
    <fieldset className="min-w-0 border-0 p-0">
      <legend className="type-micro mb-1.5 font-medium uppercase tracking-wider text-subtle-foreground">
        Preset colors
      </legend>
      <div className="grid grid-cols-5 gap-1.5">
        {swatches.map((color) => {
          const isSelected = color === currentColor
          return (
            <button
              key={color}
              type="button"
              disabled={disabled}
              aria-label={`Use color ${color}`}
              aria-pressed={isSelected}
              onClick={() => onSelect(color)}
              className={cn(
                'color-picker-color-surface flex size-11 cursor-pointer items-center justify-center rounded-lg border shadow-[inset_0_1px_0_rgb(255_255_255/0.16),0_1px_2px_rgb(0_0_0/0.18)] transition-[transform,box-shadow,border-color] duration-150 hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-popover disabled:cursor-not-allowed disabled:opacity-50',
                isSelected
                  ? 'border-white/80 ring-2 ring-ring ring-offset-2 ring-offset-popover'
                  : 'border-black/15 dark:border-white/15'
              )}
              style={{ backgroundColor: color }}
            >
              {isSelected ? (
                <Check
                  aria-hidden="true"
                  className="h-4 w-4 drop-shadow-[0_1px_1px_rgb(0_0_0/0.35)]"
                  style={{ color: getBrandForeground(color) }}
                />
              ) : null}
            </button>
          )
        })}
      </div>
    </fieldset>
  )
}

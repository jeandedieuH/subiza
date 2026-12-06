import { normalizeHue } from '@subiza/shared'
import { type CSSProperties, useId } from 'react'

export interface HueSliderProps {
  hue: number
  disabled?: boolean
  onChange: (hue: number) => void
}

export function HueSlider({ hue, disabled = false, onChange }: HueSliderProps) {
  const labelId = useId()
  const normalizedHue = Math.round(normalizeHue(hue))

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span
          id={labelId}
          className="type-micro font-medium uppercase tracking-wider text-subtle-foreground"
        >
          Hue
        </span>
        <output className="font-mono type-micro text-muted-foreground">{normalizedHue}°</output>
      </div>
      <input
        type="range"
        min={0}
        max={360}
        step={1}
        value={normalizedHue}
        disabled={disabled}
        aria-labelledby={labelId}
        aria-valuetext={`${normalizedHue} degrees`}
        onChange={(event) => onChange(Number(event.target.value))}
        className="color-picker-hue-slider color-picker-color-surface"
        style={{ '--hue': normalizedHue } as CSSProperties}
      />
    </div>
  )
}

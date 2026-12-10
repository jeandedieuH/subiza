import { getBrandForeground, getContrastRatio } from '@subiza/shared/design-tokens/contrast'
import { Check, MessageSquare, Send, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import {
  WIDGET_PAYLOAD_COMPARISON,
  WIDGET_PLAYGROUND_LOCALES,
  WIDGET_PLAYGROUND_SWATCHES
} from '@/content/demos'
import { cn } from '@/lib/utils'

type RadiusMode = 'sharp' | 'rounded' | 'pill'

const RADIUS_CLASS_MAP: Record<RadiusMode, { panel: string; bubble: string; launcher: string }> = {
  sharp: { panel: 'rounded-lg', bubble: 'rounded-md', launcher: 'rounded-lg' },
  rounded: { panel: 'rounded-2xl', bubble: 'rounded-xl', launcher: 'rounded-2xl' },
  pill: { panel: 'rounded-3xl', bubble: 'rounded-2xl', launcher: 'rounded-full' }
}

export function WidgetPlayground() {
  const [brandColor, setBrandColor] = useState<string>('#D6A829')
  const [radiusMode, setRadiusMode] = useState<RadiusMode>('rounded')
  const [localeId, setLocaleId] = useState<'en' | 'fr' | 'ar'>('en')
  const [selectedChip, setSelectedChip] = useState<string | null>(null)

  const foregroundColor = getBrandForeground(brandColor)
  const contrastRatio = getContrastRatio(foregroundColor, brandColor) ?? 8.5
  const locale =
    WIDGET_PLAYGROUND_LOCALES.find((item) => item.id === localeId) ?? WIDGET_PLAYGROUND_LOCALES[0]
  const radiusStyles = RADIUS_CLASS_MAP[radiusMode]

  if (!locale) return null

  return (
    <div className="grid grid-cols-1 gap-8 rounded-2xl border border-border bg-card p-5 shadow-lg sm:p-8 lg:grid-cols-12">
      {/* Left Controls & Payload Budget */}
      <div className="space-y-6 lg:col-span-6">
        <div>
          <Badge tone="accent" className="mb-3">
            INTERACTIVE WIDGET CUSTOMIZER
          </Badge>
          <h3 className="text-xl font-semibold tracking-tight text-foreground">
            Brand-safe styling + RTL in 14.0 KB gzipped
          </h3>
          <p className="mt-1.5 text-sm text-muted-foreground">
            Customize accent color, corner radius, and RTL locale. Subiza automatically selects
            high-contrast ink via WCAG luminance math.
          </p>
        </div>

        {/* Swatches */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-foreground">Brand Accent Color</span>
            <span className="font-mono type-caption text-muted-foreground">
              WCAG Contrast {contrastRatio.toFixed(1)}:1 ({foregroundColor})
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {WIDGET_PLAYGROUND_SWATCHES.map((swatch) => {
              const active = swatch.hex === brandColor
              return (
                <button
                  key={swatch.hex}
                  type="button"
                  onClick={() => setBrandColor(swatch.hex)}
                  aria-label={`Select ${swatch.name} (${swatch.hex})`}
                  aria-pressed={active}
                  className={cn(
                    'inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer',
                    active
                      ? 'border-primary bg-primary-subtle text-foreground'
                      : 'border-border bg-background text-muted-foreground hover:text-foreground'
                  )}
                >
                  <span
                    className="h-3.5 w-3.5 rounded-full border border-black/15"
                    style={{ backgroundColor: swatch.hex }}
                  />
                  {swatch.name}
                </button>
              )
            })}
          </div>
        </div>

        {/* Radius + Locale Controls */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <span className="block text-xs font-medium text-foreground">Corner Radius</span>
            <div className="grid grid-cols-3 gap-1.5 rounded-lg border border-border bg-muted/50 p-1">
              {(['sharp', 'rounded', 'pill'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setRadiusMode(mode)}
                  className={cn(
                    'rounded-md py-1.5 text-xs font-medium capitalize transition-colors cursor-pointer',
                    radiusMode === mode
                      ? 'bg-card text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <span className="block text-xs font-medium text-foreground">
              Locale &amp; Direction
            </span>
            <div className="grid grid-cols-3 gap-1.5 rounded-lg border border-border bg-muted/50 p-1">
              {WIDGET_PLAYGROUND_LOCALES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setLocaleId(item.id)
                    setSelectedChip(null)
                  }}
                  className={cn(
                    'rounded-md py-1.5 font-mono text-xs uppercase transition-colors cursor-pointer',
                    localeId === item.id
                      ? 'bg-card text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {item.id} ({item.dir})
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Payload Comparison */}
        <div className="space-y-3 rounded-xl border border-border bg-muted/30 p-4">
          <div className="flex items-center justify-between">
            <span className="font-mono type-caption font-medium text-foreground">
              Gzipped Widget Payload Budget
            </span>
            <span className="inline-flex items-center gap-1 font-mono type-micro text-success">
              <ShieldCheck className="h-3 w-3" />
              CI Gate &lt; 16 KB
            </span>
          </div>
          <div className="space-y-2.5">
            {WIDGET_PAYLOAD_COMPARISON.map((item, index) => {
              const widthPercent = Math.max(4, Math.min(100, (item.sizeKb / 510) * 100))
              const isSubiza = index === 0
              return (
                <div key={item.name} className="space-y-1">
                  <div className="flex items-center justify-between font-mono type-micro">
                    <span
                      className={
                        isSubiza ? 'text-foreground font-semibold' : 'text-muted-foreground'
                      }
                    >
                      {item.name}
                    </span>
                    <span
                      className={
                        isSubiza ? 'text-primary-text font-semibold' : 'text-subtle-foreground'
                      }
                    >
                      {item.sizeKb.toFixed(1)} KB
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-background">
                    <div
                      className={cn(
                        'h-full rounded-full transition-all',
                        isSubiza ? 'bg-primary' : 'bg-muted-foreground/35'
                      )}
                      style={{ width: `${widthPercent}%` }}
                    />
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </div>

      {/* Right Live Widget Preview */}
      <div className="flex flex-col items-center justify-center rounded-xl border border-border bg-background/70 p-4 sm:p-6 lg:col-span-6">
        <div
          dir={locale.dir}
          className={cn(
            'w-full max-w-sm overflow-hidden border border-border bg-card shadow-overlay transition-all',
            radiusStyles.panel
          )}
        >
          {/* Widget Header */}
          <div
            className="flex items-center justify-between px-4 py-3.5 transition-colors"
            style={{ backgroundColor: brandColor, color: foregroundColor }}
          >
            <div className="flex items-center gap-2.5">
              <div
                className={cn(
                  'flex h-8 w-8 items-center justify-center bg-black/15',
                  radiusStyles.launcher
                )}
              >
                <MessageSquare className="h-4 w-4" />
              </div>
              <div>
                <p className="text-sm font-semibold leading-tight">{locale.teamTitle}</p>
                <p className="text-[11px] opacity-85">Shadow DOM · {locale.dir.toUpperCase()}</p>
              </div>
            </div>
            <span className="rounded-full bg-black/15 px-2 py-0.5 font-mono text-[10px]">
              14.0 KB
            </span>
          </div>

          {/* Widget Body */}
          <div className="space-y-3 p-4 min-h-56">
            <div
              className={cn(
                'border border-border bg-muted/50 p-3 text-xs leading-relaxed text-foreground',
                radiusStyles.bubble
              )}
            >
              {locale.greeting}
            </div>

            {selectedChip ? (
              <div className="flex justify-end">
                <div
                  className={cn('px-3 py-2 text-xs font-medium shadow-sm', radiusStyles.bubble)}
                  style={{ backgroundColor: brandColor, color: foregroundColor }}
                >
                  {selectedChip}
                </div>
              </div>
            ) : null}

            {selectedChip ? (
              <div
                className={cn(
                  'border border-primary/30 bg-primary-subtle/40 p-3 text-xs text-foreground',
                  radiusStyles.bubble
                )}
              >
                <span className="inline-flex items-center gap-1 font-mono type-micro text-primary-text">
                  <Check className="h-3 w-3" />
                  Hybrid RAG · 12 ms
                </span>
                <p className="mt-1 text-muted-foreground">
                  {locale.dir === 'rtl'
                    ? 'تم العثور على دليل الإعداد وإرفاقه مباشرة في المحادثة.'
                    : 'Found the exact setup guide and attached citations inline.'}
                </p>
              </div>
            ) : (
              <div className="flex flex-wrap gap-1.5 pt-2">
                {locale.quickReplies.map((reply) => (
                  <button
                    key={reply}
                    type="button"
                    onClick={() => setSelectedChip(reply)}
                    className={cn(
                      'border border-border bg-background px-2.5 py-1.5 text-xs text-foreground transition-colors hover:border-primary/50 cursor-pointer',
                      radiusStyles.bubble
                    )}
                  >
                    {reply}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Widget Composer */}
          <div className="flex items-center gap-2 border-t border-border bg-muted/25 px-3 py-2.5">
            <input
              type="text"
              readOnly
              value={locale.placeholder}
              aria-label="Preview widget composer"
              className="flex-1 bg-transparent text-xs text-muted-foreground focus:outline-none"
            />
            <span
              className={cn('flex h-7 w-7 items-center justify-center', radiusStyles.launcher)}
              style={{ backgroundColor: brandColor, color: foregroundColor }}
            >
              <Send className="h-3.5 w-3.5" />
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}

import { getBrandForeground } from '@subiza/shared/design-tokens/contrast'
import { MessageSquare, RotateCcw } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { WIDGET_PLAYGROUND_LOCALES, WIDGET_PLAYGROUND_SWATCHES } from '@/content/demos'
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
  const [selectedChip, setSelectedChip] = useState<{ question: string; answer: string } | null>(
    null
  )

  const foregroundColor = getBrandForeground(brandColor)
  const locale =
    WIDGET_PLAYGROUND_LOCALES.find((item) => item.id === localeId) ?? WIDGET_PLAYGROUND_LOCALES[0]
  const radiusStyles = RADIUS_CLASS_MAP[radiusMode]

  if (!locale) return null

  return (
    <div className="grid grid-cols-1 gap-8 rounded-2xl border border-border bg-card p-5 shadow-lg sm:p-8 lg:grid-cols-12">
      <div className="space-y-6 lg:col-span-6">
        <div>
          <Badge tone="accent" className="mb-3">
            Try the widget settings
          </Badge>
          <h3 className="text-xl font-semibold tracking-tight text-foreground">
            Shape the chat experience around your brand
          </h3>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
            Adjust the accent color, shape, language direction, and quick replies. Readable text
            color is selected automatically.
          </p>
        </div>

        <div className="space-y-2">
          <span className="text-sm font-medium text-foreground">Brand accent color</span>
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
                    'inline-flex min-h-11 items-center gap-2 rounded-lg border px-3 text-sm font-medium transition-colors cursor-pointer',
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

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <span className="block text-sm font-medium text-foreground">Corner shape</span>
            <div className="grid grid-cols-3 gap-1.5 rounded-lg border border-border bg-muted/50 p-1">
              {(['sharp', 'rounded', 'pill'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setRadiusMode(mode)}
                  aria-pressed={radiusMode === mode}
                  className={cn(
                    'min-h-11 rounded-md text-sm font-medium capitalize transition-colors cursor-pointer',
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
            <span className="block text-sm font-medium text-foreground">Language</span>
            <div className="grid grid-cols-3 gap-1.5 rounded-lg border border-border bg-muted/50 p-1">
              {WIDGET_PLAYGROUND_LOCALES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setLocaleId(item.id)
                    setSelectedChip(null)
                  }}
                  aria-pressed={localeId === item.id}
                  className={cn(
                    'min-h-11 rounded-md text-sm font-medium transition-colors cursor-pointer',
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
      </div>

      <div className="flex flex-col items-center justify-center rounded-xl border border-border bg-background/70 p-4 sm:p-6 lg:col-span-6">
        <div
          dir={locale.dir}
          lang={locale.id}
          className={cn(
            'w-full max-w-sm overflow-hidden border border-border bg-card shadow-overlay transition-all',
            radiusStyles.panel
          )}
        >
          <div
            className="flex items-center gap-2.5 px-4 py-3.5 transition-colors"
            style={{ backgroundColor: brandColor, color: foregroundColor }}
          >
            <div
              className={cn(
                'flex h-8 w-8 items-center justify-center bg-black/15',
                radiusStyles.launcher
              )}
            >
              <MessageSquare className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <p className="text-sm font-semibold leading-tight">{locale.teamTitle}</p>
              <p className="text-xs opacity-85">Usually replies in a few minutes</p>
            </div>
          </div>

          <div className="min-h-56 space-y-3 p-4">
            <div
              className={cn(
                'border border-border bg-muted/50 p-3 text-sm leading-relaxed text-foreground',
                radiusStyles.bubble
              )}
            >
              {locale.greeting}
            </div>

            {selectedChip ? (
              <>
                <div className="flex justify-end">
                  <div
                    className={cn('px-3 py-2 text-sm font-medium shadow-sm', radiusStyles.bubble)}
                    style={{ backgroundColor: brandColor, color: foregroundColor }}
                  >
                    {selectedChip.question}
                  </div>
                </div>
                <div
                  className={cn(
                    'border border-primary/30 bg-primary-subtle/40 p-3 text-sm leading-relaxed text-foreground',
                    radiusStyles.bubble
                  )}
                >
                  {selectedChip.answer}
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedChip(null)}
                  className="inline-flex min-h-11 items-center gap-2 rounded-full border border-border bg-background px-4 text-sm font-semibold text-foreground cursor-pointer"
                >
                  <RotateCcw className="size-4" aria-hidden="true" />
                  {locale.resetLabel}
                </button>
              </>
            ) : (
              <div className="flex flex-wrap gap-2 pt-2">
                {locale.quickReplies.map((reply) => (
                  <button
                    key={reply.question}
                    type="button"
                    onClick={() => setSelectedChip(reply)}
                    className={cn(
                      'min-h-11 border border-border bg-background px-3 text-sm text-foreground transition-colors hover:border-primary/50 cursor-pointer',
                      radiusStyles.bubble
                    )}
                  >
                    {reply.question}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

import {
  DEFAULT_BRAND_COLOR,
  getBrandForeground,
  getContrastRatio,
  normalizeHexColor,
  resolveBrandColor,
  type WorkspaceDetail
} from '@subiza/shared'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { MessageSquare, Palette, RotateCcw } from 'lucide-react'
import { type FormEvent, useEffect, useMemo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { updateWorkspace } from '@/lib/api'
import { cn } from '@/lib/utils'
import { toast } from '@/stores/toast-store'

const PRESET_SWATCHES = ['#D6A829', '#2563EB', '#059669', '#7C3AED', '#DC2626', '#0F172A']

const LOCALE_OPTIONS = [
  { value: 'en', label: 'English (en)' },
  { value: 'en-US', label: 'English — US (en-US)' },
  { value: 'en-GB', label: 'English — UK (en-GB)' },
  { value: 'fr', label: 'French (fr)' },
  { value: 'es', label: 'Spanish (es)' },
  { value: 'de', label: 'German (de)' },
  { value: 'pt', label: 'Portuguese (pt)' },
  { value: 'it', label: 'Italian (it)' },
  { value: 'nl', label: 'Dutch (nl)' },
  { value: 'ja', label: 'Japanese (ja)' },
  { value: 'ko', label: 'Korean (ko)' },
  { value: 'zh', label: 'Chinese (zh)' },
  { value: 'ar', label: 'Arabic (ar)' },
  { value: 'rw', label: 'Kinyarwanda (rw)' }
]

const FALLBACK_TIMEZONES = [
  'UTC',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Sao_Paulo',
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'Africa/Kigali',
  'Africa/Nairobi',
  'Asia/Dubai',
  'Asia/Kolkata',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Australia/Sydney'
]

function getSupportedTimezones(currentValue: string): string[] {
  const intlWithSupportedValues = Intl as unknown as {
    supportedValuesOf?: (key: string) => string[]
  }
  const base =
    typeof intlWithSupportedValues.supportedValuesOf === 'function'
      ? intlWithSupportedValues.supportedValuesOf('timeZone')
      : FALLBACK_TIMEZONES
  const set = new Set<string>(['UTC', ...base])
  if (currentValue) set.add(currentValue)
  return Array.from(set)
}

export interface WorkspaceBrandingCardProps {
  workspace: WorkspaceDetail
  isAdmin: boolean
}

export function WorkspaceBrandingCard({ workspace, isAdmin }: WorkspaceBrandingCardProps) {
  const queryClient = useQueryClient()
  const [brandColor, setBrandColor] = useState(workspace.settings.brandColor)
  const [defaultLocale, setDefaultLocale] = useState(workspace.settings.defaultLocale)
  const [timezone, setTimezone] = useState(workspace.settings.timezone)

  // Reset local form fields when workspace settings update.
  useEffect(() => {
    setBrandColor(workspace.settings.brandColor)
    setDefaultLocale(workspace.settings.defaultLocale)
    setTimezone(workspace.settings.timezone)
  }, [workspace.settings.brandColor, workspace.settings.defaultLocale, workspace.settings.timezone])

  const timezoneOptions = useMemo(() => getSupportedTimezones(timezone), [timezone])
  const localeOptions = useMemo(() => {
    if (LOCALE_OPTIONS.some((opt) => opt.value === defaultLocale)) return LOCALE_OPTIONS
    return [{ value: defaultLocale, label: defaultLocale }, ...LOCALE_OPTIONS]
  }, [defaultLocale])

  const normalizedColor = normalizeHexColor(brandColor)
  const previewColor = resolveBrandColor(brandColor)
  const foregroundColor = getBrandForeground(previewColor)
  const contrastRatio = getContrastRatio(foregroundColor, previewColor) ?? 8.5

  const saveMutation = useMutation({
    mutationFn: () => {
      const validHex = normalizeHexColor(brandColor)
      if (!validHex) {
        throw new Error('Brand color must be a valid 3- or 6-digit hex color')
      }
      return updateWorkspace({
        workspaceId: workspace.id,
        data: {
          settings: {
            brandColor: validHex,
            defaultLocale,
            timezone
          }
        }
      })
    },
    onSuccess: async () => {
      toast.success('Branding & localization saved')
      await queryClient.invalidateQueries({ queryKey: ['workspace-detail', workspace.id] })
    },
    onError: (err) => toast.error('Failed to save branding', err.message)
  })

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    saveMutation.mutate()
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Palette className="h-4 w-4 text-primary-text" />
          Branding &amp; Localization
        </CardTitle>
        <CardDescription>
          Customize widget accent colors, default visitor language, and workspace timezone.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-5">
          {/* Brand color picker + live contrast preview */}
          <div className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end">
            <div className="space-y-2">
              <Label htmlFor="ws-brand-color">Widget Brand Color</Label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="color"
                  aria-label="Pick widget brand color"
                  disabled={!isAdmin || saveMutation.isPending}
                  value={previewColor}
                  onChange={(e) => setBrandColor(e.target.value.toUpperCase())}
                  className="h-9 w-11 cursor-pointer rounded-lg border border-border bg-background p-0.5 disabled:cursor-not-allowed disabled:opacity-50"
                />
                <Input
                  id="ws-brand-color"
                  disabled={!isAdmin || saveMutation.isPending}
                  value={brandColor}
                  onChange={(e) => setBrandColor(e.target.value)}
                  placeholder="#D6A829"
                  className="w-32 font-mono text-xs"
                />
                <div className="flex items-center gap-1.5">
                  {PRESET_SWATCHES.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      disabled={!isAdmin || saveMutation.isPending}
                      aria-label={`Use swatch ${hex}`}
                      onClick={() => setBrandColor(hex)}
                      style={{ backgroundColor: hex }}
                      className={cn(
                        'h-6 w-6 cursor-pointer rounded-full border transition-transform hover:scale-110 disabled:cursor-not-allowed disabled:opacity-50',
                        previewColor === hex
                          ? 'ring-2 ring-ring ring-offset-2 ring-offset-card'
                          : 'border-border/80'
                      )}
                    />
                  ))}
                </div>
                {isAdmin ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => setBrandColor(DEFAULT_BRAND_COLOR)}
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reset
                  </Button>
                ) : null}
              </div>
              {!normalizedColor ? (
                <p className="text-xs text-destructive">
                  Enter a valid 3- or 6-digit hex value (e.g. #D6A829).
                </p>
              ) : null}
            </div>

            <div className="flex items-center gap-3 rounded-xl border border-border/80 bg-background/60 px-3.5 py-2.5">
              <div
                style={{ backgroundColor: previewColor, color: foregroundColor }}
                className="flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold shadow-sm"
              >
                <MessageSquare className="h-3.5 w-3.5" />
                Chat
              </div>
              <div className="text-right">
                <p className="type-micro text-subtle-foreground">WCAG Contrast</p>
                <Badge pill tone={contrastRatio >= 4.5 ? 'success' : 'warning'}>
                  {contrastRatio.toFixed(1)}:1
                </Badge>
              </div>
            </div>
          </div>

          {/* Locale and Timezone */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="ws-default-locale">Default Locale</Label>
              <Select
                id="ws-default-locale"
                disabled={!isAdmin || saveMutation.isPending}
                value={defaultLocale}
                onChange={(e) => setDefaultLocale(e.target.value)}
              >
                {localeOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </Select>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="ws-timezone" className="mb-1.5">
                  Timezone
                </Label>
                {isAdmin ? (
                  <button
                    type="button"
                    onClick={() => {
                      const browserTz = Intl.DateTimeFormat().resolvedOptions().timeZone
                      if (browserTz) setTimezone(browserTz)
                    }}
                    className="mb-1.5 cursor-pointer type-micro font-medium text-primary-text hover:underline"
                  >
                    Use browser timezone
                  </button>
                ) : null}
              </div>
              <Select
                id="ws-timezone"
                disabled={!isAdmin || saveMutation.isPending}
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
              >
                {timezoneOptions.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          {saveMutation.error ? (
            <p className="text-xs text-destructive">{saveMutation.error.message}</p>
          ) : null}

          {isAdmin ? (
            <div className="flex justify-end">
              <Button type="submit" size="md" disabled={saveMutation.isPending || !normalizedColor}>
                {saveMutation.isPending ? 'Saving...' : 'Save Branding'}
              </Button>
            </div>
          ) : null}
        </form>
      </CardContent>
    </Card>
  )
}

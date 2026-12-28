import type { MessageDescriptor } from '@lingui/core'
import { msg } from '@lingui/core/macro'
import { Trans, useLingui } from '@lingui/react/macro'
import {
  DEFAULT_BRAND_COLOR,
  getBrandForeground,
  getContrastRatio,
  normalizeHexColor,
  resolveBrandColor,
  type WidgetPosition,
  type WorkspaceDetail
} from '@subiza/shared'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { MessageSquare, Palette, RotateCcw } from 'lucide-react'
import { type FormEvent, useEffect, useMemo, useState } from 'react'
import { ChatIconUploader } from '@/components/settings/workspace/chat-icon-uploader'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ColorPicker } from '@/components/ui/color-picker'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { updateWorkspace } from '@/lib/api'
import { useWorkspaceEntitlements } from '@/lib/use-entitlements'
import { toast } from '@/stores/toast-store'

const PRESET_SWATCHES = ['#D6A829', '#2563EB', '#059669', '#7C3AED', '#DC2626', '#0F172A']

const LOCALE_OPTIONS: Array<{ value: string; label: MessageDescriptor }> = [
  {
    value: 'en',
    label: msg({ message: 'English (en)', comment: 'Language option in default locale select' })
  },
  {
    value: 'en-US',
    label: msg({
      message: 'English — US (en-US)',
      comment: 'Language option in default locale select'
    })
  },
  {
    value: 'en-GB',
    label: msg({
      message: 'English — UK (en-GB)',
      comment: 'Language option in default locale select'
    })
  },
  {
    value: 'fr',
    label: msg({ message: 'French (fr)', comment: 'Language option in default locale select' })
  },
  {
    value: 'es',
    label: msg({ message: 'Spanish (es)', comment: 'Language option in default locale select' })
  },
  {
    value: 'de',
    label: msg({ message: 'German (de)', comment: 'Language option in default locale select' })
  },
  {
    value: 'pt',
    label: msg({ message: 'Portuguese (pt)', comment: 'Language option in default locale select' })
  },
  {
    value: 'it',
    label: msg({ message: 'Italian (it)', comment: 'Language option in default locale select' })
  },
  {
    value: 'nl',
    label: msg({ message: 'Dutch (nl)', comment: 'Language option in default locale select' })
  },
  {
    value: 'ja',
    label: msg({ message: 'Japanese (ja)', comment: 'Language option in default locale select' })
  },
  {
    value: 'ko',
    label: msg({ message: 'Korean (ko)', comment: 'Language option in default locale select' })
  },
  {
    value: 'zh',
    label: msg({ message: 'Chinese (zh)', comment: 'Language option in default locale select' })
  },
  {
    value: 'ar',
    label: msg({ message: 'Arabic (ar)', comment: 'Language option in default locale select' })
  },
  {
    value: 'rw',
    label: msg({ message: 'Kinyarwanda (rw)', comment: 'Language option in default locale select' })
  },
  {
    value: 'sw',
    label: msg({ message: 'Swahili (sw)', comment: 'Language option in default locale select' })
  }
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
  const { t } = useLingui()
  const queryClient = useQueryClient()
  const { hasFeature } = useWorkspaceEntitlements(workspace.id)
  const canWhiteLabel = hasFeature('whiteLabel')
  const [brandColor, setBrandColor] = useState(workspace.settings.brandColor)
  const [defaultLocale, setDefaultLocale] = useState(workspace.settings.defaultLocale)
  const [timezone, setTimezone] = useState(workspace.settings.timezone)
  const [launcherText, setLauncherText] = useState(workspace.settings.launcherText ?? '')
  const [widgetPosition, setWidgetPosition] = useState<WidgetPosition>(
    workspace.settings.widgetPosition
  )
  const [logoUrl, setLogoUrl] = useState(workspace.logoUrl ?? '')
  const [hidePoweredBy, setHidePoweredBy] = useState(Boolean(workspace.whiteLabelHidePoweredBy))

  // Reset local form fields when workspace settings update.
  useEffect(() => {
    setBrandColor(workspace.settings.brandColor)
    setDefaultLocale(workspace.settings.defaultLocale)
    setTimezone(workspace.settings.timezone)
    setLauncherText(workspace.settings.launcherText ?? '')
    setWidgetPosition(workspace.settings.widgetPosition)
    setLogoUrl(workspace.logoUrl ?? '')
    setHidePoweredBy(Boolean(workspace.whiteLabelHidePoweredBy))
  }, [
    workspace.settings.brandColor,
    workspace.settings.defaultLocale,
    workspace.settings.timezone,
    workspace.settings.launcherText,
    workspace.settings.widgetPosition,
    workspace.logoUrl,
    workspace.whiteLabelHidePoweredBy
  ])

  const timezoneOptions = useMemo(() => getSupportedTimezones(timezone), [timezone])
  const localeOptions = useMemo(() => {
    const mapped = LOCALE_OPTIONS.map((opt) => ({ value: opt.value, label: t(opt.label) }))
    if (mapped.some((opt) => opt.value === defaultLocale)) return mapped
    return [{ value: defaultLocale, label: defaultLocale }, ...mapped]
  }, [defaultLocale, t])

  const normalizedColor = normalizeHexColor(brandColor)
  const previewColor = resolveBrandColor(brandColor)
  const foregroundColor = getBrandForeground(previewColor)
  const contrastRatio = getContrastRatio(foregroundColor, previewColor) ?? 8.5

  const saveMutation = useMutation({
    mutationFn: () => {
      const validHex = normalizeHexColor(brandColor)
      if (!validHex) {
        throw new Error(t`Brand color must be a valid 3- or 6-digit hex color`)
      }
      return updateWorkspace({
        workspaceId: workspace.id,
        data: {
          logoUrl: logoUrl.trim() || null,
          ...(canWhiteLabel ? { whiteLabelHidePoweredBy: hidePoweredBy } : {}),
          settings: {
            brandColor: validHex,
            defaultLocale,
            timezone,
            launcherText,
            widgetPosition
          }
        }
      })
    },
    onSuccess: async () => {
      toast.success(t`Branding & localization saved`)
      await queryClient.invalidateQueries({ queryKey: ['workspace-detail', workspace.id] })
    },
    onError: (err) => toast.error(t`Failed to save branding`, err.message)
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
          <Trans>Branding &amp; Localization</Trans>
        </CardTitle>
        <CardDescription>
          <Trans>
            Customize widget accent colors, default visitor language, and workspace timezone.
          </Trans>
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-5">
          {/* Brand color picker + live contrast preview */}
          <div className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end">
            <div className="space-y-2">
              <Label htmlFor="ws-brand-color">
                <Trans>Widget Brand Color</Trans>
              </Label>
              <div className="flex flex-wrap items-center gap-2">
                <ColorPicker
                  id="ws-brand-color"
                  disabled={!isAdmin || saveMutation.isPending}
                  value={brandColor}
                  onChange={setBrandColor}
                  swatches={PRESET_SWATCHES}
                  triggerClassName="w-40"
                />
                {isAdmin ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => setBrandColor(DEFAULT_BRAND_COLOR)}
                  >
                    <RotateCcw className="h-3 w-3" />
                    <Trans comment="Button that resets the brand color to the default value">
                      Reset
                    </Trans>
                  </Button>
                ) : null}
              </div>
              {!normalizedColor ? (
                <p className="text-xs text-destructive">
                  <Trans>Enter a valid 3- or 6-digit hex value (e.g. #D6A829).</Trans>
                </p>
              ) : null}
            </div>

            <div className="flex items-center gap-3 rounded-xl border border-border/80 bg-background/60 px-3.5 py-2.5">
              <div
                style={{ backgroundColor: previewColor, color: foregroundColor }}
                className="flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold shadow-sm"
              >
                <MessageSquare className="h-3.5 w-3.5" />
                {launcherText.trim() || t`Chat with us`}
              </div>
              <div className="text-right">
                <p className="type-micro text-subtle-foreground">
                  <Trans comment="Label for the WCAG color contrast ratio readout">
                    WCAG Contrast
                  </Trans>
                </p>
                <Badge pill tone={contrastRatio >= 4.5 ? 'success' : 'warning'}>
                  {contrastRatio.toFixed(1)}:1
                </Badge>
              </div>
            </div>
          </div>

          {/* Launcher label and corner placement */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="ws-launcher-text">
                <Trans comment="Label for the widget launcher button text input">
                  Launcher Text
                </Trans>
              </Label>
              <Input
                id="ws-launcher-text"
                disabled={!isAdmin || saveMutation.isPending}
                maxLength={48}
                placeholder={t({
                  message: 'Chat with us',
                  comment: 'Placeholder for widget launcher button text'
                })}
                value={launcherText}
                onChange={(e) => setLauncherText(e.target.value)}
              />
              <p className="text-xs text-subtle-foreground">
                <Trans>
                  Shown inside the chat bubble on your site. Leave empty to use a localized default.
                </Trans>
              </p>
            </div>

            <div className="space-y-2">
              <Label id="ws-widget-position-label">
                <Trans comment="Label for the live chat widget screen corner placement selector">
                  Widget Placement
                </Trans>
              </Label>
              <div
                role="radiogroup"
                aria-labelledby="ws-widget-position-label"
                className="grid grid-cols-2 gap-2"
              >
                {(['left', 'right'] as const).map((pos) => {
                  const selected = widgetPosition === pos
                  const disabled = !isAdmin || saveMutation.isPending
                  return (
                    <label
                      key={pos}
                      className={`flex h-9 items-center justify-center gap-2 rounded-lg border px-3 text-xs font-medium transition-colors focus-within:ring-2 focus-within:ring-primary/40 ${
                        selected
                          ? 'border-primary bg-primary/10 text-foreground'
                          : 'border-border bg-background text-subtle-foreground hover:border-border/80 hover:text-foreground'
                      } ${disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}
                    >
                      <input
                        type="radio"
                        name="ws-widget-position"
                        value={pos}
                        checked={selected}
                        disabled={disabled}
                        onChange={() => setWidgetPosition(pos)}
                        className="sr-only"
                      />
                      <span
                        aria-hidden="true"
                        className={`flex h-4 w-5 items-end rounded-[3px] border border-current/40 p-0.5 ${
                          pos === 'left' ? 'justify-start' : 'justify-end'
                        }`}
                      >
                        <span className="h-1.5 w-1.5 rounded-full bg-current" />
                      </span>
                      {pos === 'left' ? (
                        <Trans comment="Widget placement option for bottom-left corner of the screen">
                          Bottom left
                        </Trans>
                      ) : (
                        <Trans comment="Widget placement option for bottom-right corner of the screen">
                          Bottom right
                        </Trans>
                      )}
                    </label>
                  )
                })}
              </div>
              <p className="text-xs text-subtle-foreground">
                <Trans>
                  Default corner for the live chat launcher. Embeds can still override this per
                  page.
                </Trans>
              </p>
            </div>
          </div>

          <ChatIconUploader
            workspaceId={workspace.id}
            workspaceName={workspace.name}
            logoUrl={logoUrl}
            brandColor={previewColor}
            foregroundColor={foregroundColor}
            isAdmin={isAdmin}
            disabled={saveMutation.isPending}
            onLogoUrlChange={setLogoUrl}
          />

          <div className="flex items-center justify-between gap-4 rounded-xl border border-border/80 bg-background/60 px-4 py-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <p className="text-xs font-semibold text-foreground">
                  <Trans>Hide &ldquo;Powered by Subiza&rdquo; branding</Trans>
                </p>
                {!canWhiteLabel ? <Badge tone="neutral">Scale+</Badge> : null}
              </div>
              <p className="text-xs text-subtle-foreground">
                <Trans>
                  Remove Subiza attribution from the widget, Help Center, outbound emails, and AI
                  fallback names.
                </Trans>
              </p>
            </div>
            <Switch
              checked={canWhiteLabel ? hidePoweredBy : false}
              disabled={!isAdmin || !canWhiteLabel || saveMutation.isPending}
              onCheckedChange={setHidePoweredBy}
              aria-label={t`Hide Powered by Subiza branding`}
            />
          </div>

          {/* Locale and Timezone */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="ws-default-locale">
                <Trans>Default Locale</Trans>
              </Label>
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
                  <Trans comment="Label for the workspace timezone selector">Timezone</Trans>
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
                    <Trans>Use browser timezone</Trans>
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
                {saveMutation.isPending ? (
                  <Trans comment="Submit button loading state while saving branding settings">
                    Saving...
                  </Trans>
                ) : (
                  <Trans>Save Branding</Trans>
                )}
              </Button>
            </div>
          ) : null}
        </form>
      </CardContent>
    </Card>
  )
}

import { Plural, Trans, useLingui } from '@lingui/react/macro'
import { getBrandForeground, resolveBrandColor } from '@subiza/shared'
import { ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { type PrechatFieldDraft, parseSelectOptions } from './prechat-field-editor'

export interface PrechatPreviewProps {
  brandColor: string
  workspaceName: string
  enabled: boolean
  displayMode: 'always' | 'offline'
  collectName: boolean
  requireName: boolean
  collectEmail: boolean
  title: string
  introMarkdown: string
  offlineTitle: string
  offlineIntro: string
  submitLabel: string
  privacyNotice: string
  fields: PrechatFieldDraft[]
}

/** Compact live widget preview so admins see online/offline and skip behavior before saving. */
export function PrechatPreview({
  brandColor,
  workspaceName,
  enabled,
  displayMode,
  collectName,
  requireName,
  collectEmail,
  title,
  introMarkdown,
  offlineTitle,
  offlineIntro,
  submitLabel,
  privacyNotice,
  fields
}: PrechatPreviewProps) {
  const { t } = useLingui()
  const [simulateOffline, setSimulateOffline] = useState(displayMode === 'offline')
  const accent = resolveBrandColor(brandColor)
  const accentFg = getBrandForeground(accent)

  const formVisible = enabled && (displayMode === 'always' || simulateOffline)
  const activeTitle = simulateOffline
    ? offlineTitle.trim() || t`We're currently offline`
    : title.trim() || t`Before we start`
  const activeIntro = simulateOffline
    ? offlineIntro.trim() || t`Leave your details and we'll follow up by email.`
    : introMarkdown.trim()

  return (
    <div className="space-y-2.5 rounded-xl border border-border/80 bg-background/40 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-foreground">
            <Trans>Widget Preview</Trans>
          </span>
          <Badge pill tone={formVisible ? 'accent' : 'neutral'}>
            {formVisible ? (
              <Trans>Form visible</Trans>
            ) : enabled ? (
              <Trans>Hidden when online</Trans>
            ) : (
              <Trans comment="Pre-chat preview badge when the form is turned off">Disabled</Trans>
            )}
          </Badge>
        </div>
        <div className="inline-flex rounded-lg border border-border/80 bg-background p-0.5">
          <Button
            type="button"
            variant={!simulateOffline ? 'secondary' : 'ghost'}
            size="xs"
            className="h-6 px-2 text-[11px]"
            onClick={() => setSimulateOffline(false)}
          >
            <Trans comment="Preview toggle for simulated online agent status">Online</Trans>
          </Button>
          <Button
            type="button"
            variant={simulateOffline ? 'secondary' : 'ghost'}
            size="xs"
            className="h-6 px-2 text-[11px]"
            onClick={() => setSimulateOffline(true)}
          >
            <Trans comment="Preview toggle for simulated offline agent status">Offline</Trans>
          </Button>
        </div>
      </div>

      <div className="mx-auto max-w-sm overflow-hidden rounded-2xl border border-border/80 bg-card shadow-sm">
        <div
          style={{ backgroundColor: accent, color: accentFg }}
          className="flex items-center justify-between px-3.5 py-2.5 text-xs font-semibold"
        >
          <span>{workspaceName}</span>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-normal opacity-90">
            <span
              className={cn(
                'h-2 w-2 rounded-full',
                simulateOffline ? 'bg-slate-300' : 'bg-emerald-400'
              )}
            />
            {simulateOffline ? (
              <Trans comment="Simulated agent presence badge in preview header">Offline</Trans>
            ) : (
              <Trans comment="Simulated agent presence badge in preview header">Online</Trans>
            )}
          </span>
        </div>

        <div className="space-y-3 p-3.5">
          {formVisible ? (
            <div className="space-y-2.5 rounded-xl border border-border/80 bg-background/70 p-3">
              <div>
                <p className="text-xs font-semibold text-foreground">{activeTitle}</p>
                {activeIntro ? (
                  <p className="mt-0.5 text-[11px] text-subtle-foreground">{activeIntro}</p>
                ) : null}
              </div>

              {collectName ? (
                <div className="space-y-1">
                  <p className="text-[11px] font-medium text-muted-foreground">
                    <Trans comment="Visitor name field label in pre-chat preview">Name</Trans>
                    {requireName ? ' *' : ''}
                  </p>
                  <div className="h-7 rounded-md border border-input bg-background px-2 text-[11px] leading-7 text-subtle-foreground">
                    <Trans comment="Sample visitor name shown in pre-chat preview">Jane Doe</Trans>
                  </div>
                </div>
              ) : null}

              <div className="space-y-1">
                <p className="text-[11px] font-medium text-muted-foreground">
                  <Trans comment="Visitor email field label in pre-chat preview">Email</Trans>
                  {collectEmail ? ' *' : ''}
                </p>
                <div className="h-7 rounded-md border border-input bg-background px-2 text-[11px] leading-7 text-subtle-foreground">
                  you@company.com
                </div>
              </div>

              {fields.slice(0, 4).map((field) => {
                const options = field.type === 'select' ? parseSelectOptions(field.optionsText) : []
                const fieldLabel = field.label || field.type
                return (
                  <div key={field.id} className="space-y-1">
                    <p className="text-[11px] font-medium text-muted-foreground">
                      {field.label.trim() || field.key || t`Custom field`}
                      {field.required ? ' *' : ''}
                    </p>
                    <div className="h-7 truncate rounded-md border border-input bg-background px-2 text-[11px] leading-7 text-subtle-foreground">
                      {field.type === 'select'
                        ? (options[0] ?? t`Select an option…`)
                        : field.placeholder.trim() || t`Enter ${fieldLabel}…`}
                    </div>
                  </div>
                )
              })}
              {fields.length > 4 ? (
                <p className="text-[11px] text-subtle-foreground">
                  <Plural
                    value={fields.length - 4}
                    one="+# more field"
                    other="+# more fields"
                    comment="Overflow count of additional pre-chat fields not shown in preview"
                  />
                </p>
              ) : null}

              {privacyNotice.trim() ? (
                <p className="flex items-start gap-1.5 text-[10.5px] text-subtle-foreground">
                  <ShieldCheck className="mt-0.5 h-3 w-3 shrink-0" />
                  <span>{privacyNotice.trim()}</span>
                </p>
              ) : null}

              <div className="flex flex-col gap-1.5 pt-1">
                <div
                  style={{ backgroundColor: accent, color: accentFg }}
                  className="flex h-8 items-center justify-center rounded-lg text-xs font-medium"
                >
                  {submitLabel.trim() || t`Start chat`}
                </div>
                <div className="flex h-7 items-center justify-center rounded-lg text-[11px] font-medium text-muted-foreground">
                  <Trans>Skip &amp; chat anonymously</Trans>
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-border/80 bg-background/70 p-3 text-center">
              <p className="text-xs font-medium text-foreground">
                <Trans>Hi there! How can we help?</Trans>
              </p>
              <p className="mt-0.5 text-[11px] text-subtle-foreground">
                {enabled ? (
                  <Trans>Pre-chat form is skipped automatically while agents are online.</Trans>
                ) : (
                  <Trans>Visitors start chatting immediately without a form.</Trans>
                )}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

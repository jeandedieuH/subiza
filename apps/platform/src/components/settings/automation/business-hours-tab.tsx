import type { MessageDescriptor } from '@lingui/core'
import { msg } from '@lingui/core/macro'
import { Trans, useLingui } from '@lingui/react/macro'
import { type BusinessHoursConfig, isValidIanaTimezone } from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Calendar, Clock, Copy, Globe, Plus, Save, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import {
  COMMON_IANA_TIMEZONES,
  DEFAULT_WEEKDAY_SCHEDULE,
  detectBrowserTimezone,
  formatCurrentTimeInZone
} from '@/components/settings/automation/timezones'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { fetchWorkspaceDetail, updateWorkspace } from '@/lib/api'
import { toast } from '@/stores/toast-store'

const DAYS: Array<{ key: keyof BusinessHoursConfig['schedule']; label: MessageDescriptor }> = [
  {
    key: 'mon',
    label: msg({ message: 'Monday', comment: 'Day of week in business hours schedule' })
  },
  {
    key: 'tue',
    label: msg({ message: 'Tuesday', comment: 'Day of week in business hours schedule' })
  },
  {
    key: 'wed',
    label: msg({ message: 'Wednesday', comment: 'Day of week in business hours schedule' })
  },
  {
    key: 'thu',
    label: msg({ message: 'Thursday', comment: 'Day of week in business hours schedule' })
  },
  {
    key: 'fri',
    label: msg({ message: 'Friday', comment: 'Day of week in business hours schedule' })
  },
  {
    key: 'sat',
    label: msg({ message: 'Saturday', comment: 'Day of week in business hours schedule' })
  },
  {
    key: 'sun',
    label: msg({ message: 'Sunday', comment: 'Day of week in business hours schedule' })
  }
]

const AUTO_RESOLVE_PRESETS = [
  { label: 'Off', minutes: '' },
  { label: '24h', minutes: '1440' },
  { label: '48h', minutes: '2880' },
  { label: '72h', minutes: '4320' },
  { label: '7d', minutes: '10080' }
] as const

const DEFAULT_HOURS: BusinessHoursConfig = {
  timezone: 'UTC',
  schedule: DEFAULT_WEEKDAY_SCHEDULE,
  holidays: []
}

function isOpenRightNow(config: BusinessHoursConfig): boolean | null {
  if (!isValidIanaTimezone(config.timezone)) return null
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: config.timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23'
    }).formatToParts(new Date())
    let year = '1970'
    let month = '01'
    let day = '01'
    let weekday = 'Mon'
    let hour = 0
    let minute = 0
    for (const part of parts) {
      if (part.type === 'year') year = part.value
      else if (part.type === 'month') month = part.value
      else if (part.type === 'day') day = part.value
      else if (part.type === 'weekday') weekday = part.value
      else if (part.type === 'hour') hour = Number(part.value) % 24
      else if (part.type === 'minute') minute = Number(part.value)
    }
    const dateKey = `${year}-${month}-${day}`
    if (config.holidays.includes(dateKey)) return false
    const dayMap: Record<string, keyof BusinessHoursConfig['schedule']> = {
      Sun: 'sun',
      Mon: 'mon',
      Tue: 'tue',
      Wed: 'wed',
      Thu: 'thu',
      Fri: 'fri',
      Sat: 'sat'
    }
    const periods = config.schedule[dayMap[weekday.slice(0, 3)] ?? 'mon'] ?? []
    const nowMin = hour * 60 + minute
    return periods.some((p) => {
      const [sh, sm] = p.start.split(':').map(Number)
      const [eh, em] = p.end.split(':').map(Number)
      const startMin = (sh ?? 0) * 60 + (sm ?? 0)
      const endMin = (eh ?? 0) * 60 + (em ?? 0)
      return nowMin >= startMin && nowMin < endMin
    })
  } catch {
    return null
  }
}

export function BusinessHoursTab({ workspaceId }: { workspaceId: string }) {
  const { t } = useLingui()
  const queryClient = useQueryClient()
  const detailQuery = useQuery({
    queryKey: ['workspace-detail', workspaceId],
    queryFn: () => fetchWorkspaceDetail(workspaceId),
    enabled: Boolean(workspaceId)
  })

  const [hours, setHours] = useState<BusinessHoursConfig>(DEFAULT_HOURS)
  const [oooEnabled, setOooEnabled] = useState(false)
  const [oooMessage, setOooMessage] = useState(
    'Thanks for contacting us! Our team is currently offline and will respond during business hours.'
  )
  const [autoResolveMinutes, setAutoResolveMinutes] = useState('')
  const [holidayInput, setHolidayInput] = useState('')
  const [validationError, setValidationError] = useState<string | null>(null)

  useEffect(() => {
    const ws = detailQuery.data?.workspace
    if (!ws) return
    if (ws.businessHours) setHours(ws.businessHours)
    setOooEnabled(Boolean(ws.oooEnabled))
    if (ws.oooMessageMarkdown) setOooMessage(ws.oooMessageMarkdown)
    setAutoResolveMinutes(ws.autoResolveMinutes ? String(ws.autoResolveMinutes) : '')
  }, [detailQuery.data?.workspace])

  const liveClock = useMemo(() => formatCurrentTimeInZone(hours.timezone), [hours.timezone])
  const openNow = useMemo(() => isOpenRightNow(hours), [hours])

  function addHoliday() {
    const value = holidayInput.trim()
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return
    if (hours.holidays.includes(value)) {
      setHolidayInput('')
      return
    }
    setHours((prev) => ({ ...prev, holidays: [...prev.holidays, value].sort() }))
    setHolidayInput('')
  }

  function copyMondayToWeekdays() {
    const monPeriods = hours.schedule.mon
    setHours((prev) => ({
      ...prev,
      schedule: {
        ...prev.schedule,
        tue: monPeriods.map((p) => ({ ...p })),
        wed: monPeriods.map((p) => ({ ...p })),
        thu: monPeriods.map((p) => ({ ...p })),
        fri: monPeriods.map((p) => ({ ...p }))
      }
    }))
    toast.info(t`Copied Monday hours to Tuesday–Friday`)
  }

  const saveMutation = useMutation({
    mutationFn: () =>
      updateWorkspace({
        workspaceId,
        data: {
          businessHours: hours,
          oooEnabled,
          oooMessageMarkdown: oooMessage.trim() || null,
          autoResolveMinutes: autoResolveMinutes ? Number(autoResolveMinutes) : null
        }
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['workspace-detail', workspaceId] })
      toast.success(t`Business hours & OOO saved`)
    },
    onError: (err) => {
      toast.error(
        t`Failed to save settings`,
        err instanceof Error
          ? err.message
          : t({
              message: 'Error',
              comment: 'Fallback error message when saving business hours fails'
            })
      )
    }
  })

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setValidationError(null)
    if (!isValidIanaTimezone(hours.timezone)) {
      setValidationError(t`Enter a valid IANA timezone (e.g. UTC or America/New_York).`)
      return
    }
    for (const { key, label } of DAYS) {
      for (const period of hours.schedule[key]) {
        if (period.start >= period.end) {
          setValidationError(
            t({
              message: `${t(label)} closing time must be after opening time.`,
              comment: 'Validation error when business hours closing time is before opening time'
            })
          )
          return
        }
      }
    }
    saveMutation.mutate()
  }

  return (
    <Card>
      <CardHeader className="flex flex-wrap flex-row items-start justify-between gap-3">
        <div>
          <CardTitle className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-primary-text" />
            <Trans>Business Hours, Holidays &amp; Out-of-Office</Trans>
          </CardTitle>
          <CardDescription>
            <Trans>
              Define operating hours for SLA calculations, off-hours auto-replies, and idle thread
              auto-resolution.
            </Trans>
          </CardDescription>
        </div>

        {openNow !== null && liveClock ? (
          <Badge dot pill tone={openNow ? 'success' : 'warning'}>
            {openNow ? (
              <Trans comment="Live badge showing workspace is currently within business hours">
                Open now · {liveClock}
              </Trans>
            ) : (
              <Trans comment="Live badge showing workspace is currently outside business hours">
                Out of office · {liveClock}
              </Trans>
            )}
          </Badge>
        ) : (
          <Badge pill tone="destructive">
            <Trans>Invalid timezone</Trans>
          </Badge>
        )}
      </CardHeader>

      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          <datalist id="bh-iana-timezones">
            {COMMON_IANA_TIMEZONES.map((tz) => (
              <option key={tz} value={tz} />
            ))}
          </datalist>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="bh-timezone">
                  <Trans>Workspace Timezone (IANA)</Trans>
                </Label>
                <button
                  type="button"
                  onClick={() =>
                    setHours((prev) => ({ ...prev, timezone: detectBrowserTimezone() }))
                  }
                  className="inline-flex cursor-pointer items-center gap-1 text-[10px] text-primary-text hover:underline"
                >
                  <Globe className="h-2.5 w-2.5" />
                  <Trans>Use browser timezone</Trans>
                </button>
              </div>
              <Input
                id="bh-timezone"
                list="bh-iana-timezones"
                value={hours.timezone}
                onChange={(e) => setHours((prev) => ({ ...prev, timezone: e.target.value }))}
                placeholder="America/New_York"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="auto-resolve-mins">
                <Trans>Auto-Resolve Idle Open Threads (minutes)</Trans>
              </Label>
              <div className="flex items-center gap-2">
                <Input
                  id="auto-resolve-mins"
                  type="number"
                  min={5}
                  max={43200}
                  value={autoResolveMinutes}
                  onChange={(e) => setAutoResolveMinutes(e.target.value)}
                  placeholder={t`Disabled`}
                  className="flex-1"
                />
                <div className="flex items-center gap-1">
                  {AUTO_RESOLVE_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => setAutoResolveMinutes(preset.minutes)}
                      className={`cursor-pointer rounded-md border px-2 py-1 font-mono text-[10px] transition-colors ${
                        autoResolveMinutes === preset.minutes
                          ? 'border-primary bg-primary/15 text-foreground'
                          : 'border-border/80 bg-background text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-2.5 rounded-xl border border-border/80 bg-background/50 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label>
                <Trans>Weekly Schedule</Trans>
              </Label>
              <Button type="button" variant="secondary" size="xs" onClick={copyMondayToWeekdays}>
                <Copy className="h-3 w-3" />
                <Trans>Copy Mon to Tue–Fri</Trans>
              </Button>
            </div>
            <div className="grid gap-2">
              {DAYS.map(({ key, label }) => {
                const activePeriod = hours.schedule[key][0]
                const isOpen = Boolean(activePeriod)
                const isInvalidRange = Boolean(
                  activePeriod && activePeriod.start >= activePeriod.end
                )
                return (
                  <div key={key} className="flex flex-wrap items-center gap-3">
                    <div className="flex w-32 items-center gap-2">
                      <Switch
                        id={`bh-day-${key}`}
                        checked={isOpen}
                        onCheckedChange={(checked) => {
                          setHours((prev) => ({
                            ...prev,
                            schedule: {
                              ...prev.schedule,
                              [key]: checked ? [{ start: '09:00', end: '17:00' }] : []
                            }
                          }))
                        }}
                      />
                      <label
                        htmlFor={`bh-day-${key}`}
                        className="cursor-pointer font-medium text-foreground"
                      >
                        {t(label)}
                      </label>
                    </div>
                    {activePeriod ? (
                      <div className="flex items-center gap-2">
                        <Input
                          type="time"
                          value={activePeriod.start}
                          onChange={(e) =>
                            setHours((prev) => ({
                              ...prev,
                              schedule: {
                                ...prev.schedule,
                                [key]: [{ start: e.target.value, end: activePeriod.end }]
                              }
                            }))
                          }
                          className={`h-8 w-28 ${isInvalidRange ? 'border-destructive' : ''}`}
                        />
                        <span className="text-subtle-foreground">
                          <Trans comment="Range separator between opening and closing times">
                            to
                          </Trans>
                        </span>
                        <Input
                          type="time"
                          value={activePeriod.end}
                          onChange={(e) =>
                            setHours((prev) => ({
                              ...prev,
                              schedule: {
                                ...prev.schedule,
                                [key]: [{ start: activePeriod.start, end: e.target.value }]
                              }
                            }))
                          }
                          className={`h-8 w-28 ${isInvalidRange ? 'border-destructive' : ''}`}
                        />
                      </div>
                    ) : (
                      <span className="text-subtle-foreground">
                        <Trans comment="Label indicating a weekday has no business hours">
                          Closed
                        </Trans>
                      </span>
                    )}
                  </div>
                )
              })}
            </div>
          </div>

          {/* Holidays Manager */}
          <div className="space-y-2.5 rounded-xl border border-border/80 bg-background/50 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5 text-primary-text" />
                <Label htmlFor="bh-holiday-date">
                  <Trans>Public Holidays (SLA &amp; OOO Excluded Dates)</Trans>
                </Label>
              </div>
              <div className="flex items-center gap-1.5">
                <Input
                  id="bh-holiday-date"
                  type="date"
                  value={holidayInput}
                  onChange={(e) => setHolidayInput(e.target.value)}
                  className="h-8 w-40"
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  disabled={!holidayInput}
                  onClick={addHoliday}
                >
                  <Plus className="h-3 w-3" />
                  <Trans comment="Button adding a public holiday date">Add Holiday</Trans>
                </Button>
              </div>
            </div>

            {hours.holidays.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {hours.holidays.map((date) => (
                  <span
                    key={date}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1 font-mono text-[11px] text-foreground"
                  >
                    {date}
                    <button
                      type="button"
                      aria-label={t({
                        message: `Remove holiday ${date}`,
                        comment: 'Accessible label for button removing a holiday date'
                      })}
                      onClick={() =>
                        setHours((prev) => ({
                          ...prev,
                          holidays: prev.holidays.filter((d) => d !== date)
                        }))
                      }
                      className="cursor-pointer rounded p-0.5 text-subtle-foreground hover:text-destructive"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            ) : (
              <p className="type-caption text-subtle-foreground">
                <Trans>
                  No holidays scheduled. Business-hour SLA clocks pause on listed dates.
                </Trans>
              </p>
            )}
          </div>

          <div className="space-y-2 rounded-xl border border-border/80 bg-background/50 p-3.5">
            <div className="flex items-center justify-between gap-3">
              <label htmlFor="bh-ooo-enabled" className="cursor-pointer">
                <p className="font-medium text-foreground">
                  <Trans>Out-of-Office Auto-Responder</Trans>
                </p>
                <p className="type-micro text-subtle-foreground">
                  <Trans>
                    Replies automatically to new conversations outside business hours unless
                    autonomous AI handles them.
                  </Trans>
                </p>
              </label>
              <Switch id="bh-ooo-enabled" checked={oooEnabled} onCheckedChange={setOooEnabled} />
            </div>
            {oooEnabled ? (
              <Textarea
                value={oooMessage}
                onChange={(e) => setOooMessage(e.target.value)}
                rows={3}
                placeholder={t`Write your out-of-office message...`}
              />
            ) : null}
          </div>

          {validationError ? (
            <p className="rounded-lg border border-destructive/30 bg-destructive-subtle/40 px-3 py-2 text-xs text-destructive">
              {validationError}
            </p>
          ) : null}

          <Button type="submit" disabled={saveMutation.isPending}>
            <Save className="h-3.5 w-3.5" />
            {saveMutation.isPending ? (
              <Trans comment="Submit button loading state while saving business hours">
                Saving...
              </Trans>
            ) : (
              <Trans>Save Business Hours &amp; OOO</Trans>
            )}
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}

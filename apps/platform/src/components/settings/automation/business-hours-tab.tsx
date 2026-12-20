import type { MessageDescriptor } from '@lingui/core'
import { msg } from '@lingui/core/macro'
import { Trans, useLingui } from '@lingui/react/macro'
import type { BusinessHoursConfig } from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Clock, Save } from 'lucide-react'
import { useEffect, useState } from 'react'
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

const DEFAULT_HOURS: BusinessHoursConfig = {
  timezone: 'UTC',
  schedule: {
    mon: [{ start: '09:00', end: '17:00' }],
    tue: [{ start: '09:00', end: '17:00' }],
    wed: [{ start: '09:00', end: '17:00' }],
    thu: [{ start: '09:00', end: '17:00' }],
    fri: [{ start: '09:00', end: '17:00' }],
    sat: [],
    sun: []
  },
  holidays: []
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

  useEffect(() => {
    const ws = detailQuery.data?.workspace
    if (!ws) return
    if (ws.businessHours) setHours(ws.businessHours)
    setOooEnabled(Boolean(ws.oooEnabled))
    if (ws.oooMessageMarkdown) setOooMessage(ws.oooMessageMarkdown)
    setAutoResolveMinutes(ws.autoResolveMinutes ? String(ws.autoResolveMinutes) : '')
  }, [detailQuery.data?.workspace])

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

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Clock className="h-4 w-4 text-primary-text" />
          <Trans>Business Hours, Out-of-Office &amp; Auto-Resolve</Trans>
        </CardTitle>
        <CardDescription>
          <Trans>
            Control off-hours automatic replies (when autonomous AI is off) and idle conversation
            auto-resolution.
          </Trans>
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            saveMutation.mutate()
          }}
          className="space-y-4 text-xs"
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="bh-timezone">
                <Trans>Workspace Business Hours Timezone (IANA)</Trans>
              </Label>
              <Input
                id="bh-timezone"
                value={hours.timezone}
                onChange={(e) => setHours((prev) => ({ ...prev, timezone: e.target.value }))}
                placeholder="America/New_York"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="auto-resolve-mins">
                <Trans>Auto-Resolve Idle Open Threads (minutes, optional)</Trans>
              </Label>
              <Input
                id="auto-resolve-mins"
                type="number"
                min={5}
                max={43200}
                value={autoResolveMinutes}
                onChange={(e) => setAutoResolveMinutes(e.target.value)}
                placeholder={t`e.g. 2880 (48 hours)`}
              />
            </div>
          </div>

          <div className="space-y-2 rounded-xl border border-border/80 bg-background/50 p-3">
            <Label>
              <Trans>Weekly Schedule</Trans>
            </Label>
            <div className="grid gap-2">
              {DAYS.map(({ key, label }) => {
                const activePeriod = hours.schedule[key][0]
                const isOpen = Boolean(activePeriod)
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
                          className="h-8 w-28"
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
                          className="h-8 w-28"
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

          <div className="space-y-2 rounded-xl border border-border/80 bg-background/50 p-3">
            <div className="flex items-center justify-between">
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

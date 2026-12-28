import { Trans, useLingui } from '@lingui/react/macro'
import {
  type BusinessHoursConfig,
  isValidIanaTimezone,
  SLA_WARNING_THRESHOLD_VALUES,
  type SlaPolicyDto,
  type WorkflowConditionNode
} from '@subiza/shared'
import { Globe } from 'lucide-react'
import { useEffect, useState } from 'react'
import {
  COMMON_IANA_TIMEZONES,
  DEFAULT_WEEKDAY_SCHEDULE,
  detectBrowserTimezone,
  EMPTY_24_7_SCHEDULE,
  formatMinutesCompact,
  isScheduleEmpty
} from '@/components/settings/automation/timezones'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { WorkflowConditionEditor } from '@/components/workflows/workflow-condition-editor'
import { upsertSlaPolicy } from '@/lib/api'
import { toast } from '@/stores/toast-store'

type HoursMode = 'workspace' | '24_7' | 'custom'

export interface SlaPolicyModalProps {
  open: boolean
  onClose: () => void
  workspaceId: string
  workspaceBusinessHours?: BusinessHoursConfig | null | undefined
  existing?: SlaPolicyDto | null | undefined
  onSaved: () => Promise<void> | void
}

export function SlaPolicyModal({
  open,
  onClose,
  workspaceId,
  workspaceBusinessHours,
  existing,
  onSaved
}: SlaPolicyModalProps) {
  const { t } = useLingui()
  const [name, setName] = useState('Standard Support SLA')
  const [hoursMode, setHoursMode] = useState<HoursMode>('workspace')
  const [timezone, setTimezone] = useState('UTC')
  const [warningThreshold, setWarningThreshold] = useState<number>(0.8)
  const [enabled, setEnabled] = useState(true)
  const [useConditions, setUseConditions] = useState(false)
  const [conditions, setConditions] = useState<WorkflowConditionNode | undefined>(undefined)
  const [urgentFirst, setUrgentFirst] = useState(15)
  const [urgentRes, setUrgentRes] = useState(120)
  const [highFirst, setHighFirst] = useState(30)
  const [highRes, setHighRes] = useState(240)
  const [normalFirst, setNormalFirst] = useState(60)
  const [normalRes, setNormalRes] = useState(480)
  const [lowFirst, setLowFirst] = useState(240)
  const [lowRes, setLowRes] = useState(1440)
  const [validationError, setValidationError] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    setValidationError(null)
    if (existing) {
      setName(existing.name)
      setTimezone(existing.businessHours.timezone)
      setHoursMode(isScheduleEmpty(existing.businessHours.schedule) ? '24_7' : 'custom')
      setWarningThreshold(existing.warningThreshold)
      setEnabled(existing.enabled)
      setUseConditions(Boolean(existing.conditions))
      setConditions(existing.conditions ?? undefined)
      setUrgentFirst(existing.targetsByPriority.urgent.firstResponseMinutes)
      setUrgentRes(existing.targetsByPriority.urgent.resolutionMinutes)
      setHighFirst(existing.targetsByPriority.high.firstResponseMinutes)
      setHighRes(existing.targetsByPriority.high.resolutionMinutes)
      setNormalFirst(existing.targetsByPriority.normal.firstResponseMinutes)
      setNormalRes(existing.targetsByPriority.normal.resolutionMinutes)
      setLowFirst(existing.targetsByPriority.low.firstResponseMinutes)
      setLowRes(existing.targetsByPriority.low.resolutionMinutes)
    } else {
      setName('Standard Support SLA')
      setHoursMode(workspaceBusinessHours ? 'workspace' : 'custom')
      setTimezone(workspaceBusinessHours?.timezone ?? detectBrowserTimezone())
      setWarningThreshold(0.8)
      setEnabled(true)
      setUseConditions(false)
      setConditions(undefined)
      setUrgentFirst(15)
      setUrgentRes(120)
      setHighFirst(30)
      setHighRes(240)
      setNormalFirst(60)
      setNormalRes(480)
      setLowFirst(240)
      setLowRes(1440)
    }
  }, [existing, open, workspaceBusinessHours])

  function buildBusinessHours(): BusinessHoursConfig {
    const tz = timezone.trim() || 'UTC'
    if (hoursMode === '24_7') {
      return { timezone: tz, schedule: EMPTY_24_7_SCHEDULE, holidays: [] }
    }
    if (hoursMode === 'workspace' && workspaceBusinessHours) {
      return {
        ...workspaceBusinessHours,
        timezone: tz
      }
    }
    // Preserve custom schedule & holidays when editing, while ALWAYS applying the updated timezone.
    const existingHasSchedule = existing && !isScheduleEmpty(existing.businessHours.schedule)
    return {
      timezone: tz,
      schedule: existingHasSchedule ? existing.businessHours.schedule : DEFAULT_WEEKDAY_SCHEDULE,
      holidays: existing?.businessHours.holidays ?? []
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setValidationError(null)
    if (!name.trim()) return

    const tz = timezone.trim() || 'UTC'
    if (!isValidIanaTimezone(tz)) {
      setValidationError(t`Enter a valid IANA timezone (e.g. UTC or America/New_York).`)
      return
    }

    const pairs = [
      { label: 'Urgent', f: Number(urgentFirst), r: Number(urgentRes) },
      { label: 'High', f: Number(highFirst), r: Number(highRes) },
      { label: 'Normal', f: Number(normalFirst), r: Number(normalRes) },
      { label: 'Low', f: Number(lowFirst), r: Number(lowRes) }
    ]
    for (const pair of pairs) {
      if (pair.f < 1 || pair.r < 1) {
        setValidationError(t`All SLA target durations must be at least 1 minute.`)
        return
      }
      if (pair.r < pair.f) {
        setValidationError(
          t({
            message: `${pair.label} resolution time must be greater than or equal to first response time.`,
            comment: 'Validation error when SLA resolution target is shorter than first response'
          })
        )
        return
      }
    }

    setIsSaving(true)
    try {
      await upsertSlaPolicy(
        workspaceId,
        {
          name: name.trim(),
          conditions: useConditions ? (conditions ?? null) : null,
          targetsByPriority: {
            urgent: {
              firstResponseMinutes: Number(urgentFirst),
              resolutionMinutes: Number(urgentRes)
            },
            high: {
              firstResponseMinutes: Number(highFirst),
              resolutionMinutes: Number(highRes)
            },
            normal: {
              firstResponseMinutes: Number(normalFirst),
              resolutionMinutes: Number(normalRes)
            },
            low: {
              firstResponseMinutes: Number(lowFirst),
              resolutionMinutes: Number(lowRes)
            }
          },
          businessHours: buildBusinessHours(),
          warningThreshold,
          enabled
        },
        existing?.id
      )
      toast.success(existing ? t`SLA policy updated` : t`SLA policy created`, name.trim())
      await onSaved()
      onClose()
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : t({
              message: 'Failed',
              comment: 'Fallback error detail when saving an SLA policy fails'
            })
      setValidationError(msg)
      toast.error(t`Could not save SLA policy`, msg)
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={existing ? t`Edit SLA Policy` : t`New SLA Policy`}
      description={t`Configure response targets, operating hours, and optional matching rules.`}
      maxWidth="lg"
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 text-xs">
        <datalist id="sla-iana-timezones">
          {COMMON_IANA_TIMEZONES.map((tz) => (
            <option key={tz} value={tz} />
          ))}
        </datalist>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="sla-name">
              <Trans>Policy Name</Trans>
            </Label>
            <Input
              id="sla-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t`e.g. Enterprise Priority SLA`}
              required
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="sla-warning">
              <Trans>Warning Threshold</Trans>
            </Label>
            <Select
              id="sla-warning"
              value={String(warningThreshold)}
              onChange={(e) => setWarningThreshold(Number(e.target.value))}
            >
              {SLA_WARNING_THRESHOLD_VALUES.map((val) => {
                const pct = Math.round(val * 100)
                return (
                  <option key={val} value={val}>
                    {t({
                      message: `Warn at ${pct}% elapsed`,
                      comment: 'SLA warning threshold percentage option'
                    })}
                  </option>
                )
              })}
            </Select>
          </div>
        </div>

        {/* Operating Hours Mode + Timezone */}
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="sla-hours-mode">
              <Trans>Clock Calculation</Trans>
            </Label>
            <Select
              id="sla-hours-mode"
              value={hoursMode}
              onChange={(e) => {
                const next = e.target.value as HoursMode
                setHoursMode(next)
                if (next === 'workspace' && workspaceBusinessHours?.timezone) {
                  setTimezone(workspaceBusinessHours.timezone)
                }
              }}
            >
              <option value="workspace">
                {t`Workspace business hours${workspaceBusinessHours ? '' : ' (Mon–Fri 09:00–17:00)'}`}
              </option>
              <option value="24_7">{t`24/7 Calendar hours (never pauses)`}</option>
              <option value="custom">{t`Business hours (Mon–Fri 09:00–17:00)`}</option>
            </Select>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <Label htmlFor="sla-timezone">
                <Trans comment="Input label for the SLA policy timezone">Timezone (IANA)</Trans>
              </Label>
              <button
                type="button"
                onClick={() => setTimezone(detectBrowserTimezone())}
                className="inline-flex cursor-pointer items-center gap-1 text-[10px] text-primary-text hover:underline"
              >
                <Globe className="h-2.5 w-2.5" />
                <Trans>Detect</Trans>
              </button>
            </div>
            <Input
              id="sla-timezone"
              list="sla-iana-timezones"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              placeholder="America/New_York"
              required
            />
          </div>
        </div>

        {/* Scope & Active toggle */}
        <div className="space-y-2.5 rounded-xl border border-border/80 bg-background/50 p-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Switch
                id="sla-conditional-switch"
                checked={useConditions}
                onCheckedChange={(checked) => {
                  setUseConditions(checked)
                  if (checked && !conditions) {
                    setConditions({ field: 'conversation.channel', op: 'equals', value: 'email' })
                  }
                }}
              />
              <label htmlFor="sla-conditional-switch" className="cursor-pointer font-medium">
                <Trans>Only apply when conditions match</Trans>
              </label>
            </div>
            <div className="flex items-center gap-2">
              <Switch id="sla-policy-enabled" checked={enabled} onCheckedChange={setEnabled} />
              <label htmlFor="sla-policy-enabled" className="cursor-pointer">
                <Trans comment="Toggle label indicating whether the SLA policy is active">
                  Enabled
                </Trans>
              </label>
            </div>
          </div>

          {useConditions ? (
            <WorkflowConditionEditor
              compact
              required
              defaultField="conversation.channel"
              defaultValue="email"
              value={conditions}
              onChange={setConditions}
            />
          ) : (
            <p className="type-caption text-subtle-foreground">
              <Trans>
                Default policy — applies to any conversation that does not match a more specific
                conditional SLA policy.
              </Trans>
            </p>
          )}
        </div>

        {/* Priority Targets Matrix */}
        <div className="space-y-2 rounded-xl border border-border/80 bg-background/50 p-3">
          <div className="grid grid-cols-[90px_1fr_1fr] gap-2 font-mono type-micro text-subtle-foreground">
            <span>
              <Trans comment="Column header for conversation priority tier in SLA matrix">
                Priority
              </Trans>
            </span>
            <span>
              <Trans comment="Column header for SLA first-response time target in minutes">
                First Response (min)
              </Trans>
            </span>
            <span>
              <Trans comment="Column header for SLA resolution time target in minutes">
                Resolution (min)
              </Trans>
            </span>
          </div>
          {[
            {
              key: 'urgent',
              dot: 'bg-destructive',
              label: t({ message: 'Urgent', comment: 'SLA conversation priority tier' }),
              f: urgentFirst,
              setF: setUrgentFirst,
              r: urgentRes,
              setR: setUrgentRes
            },
            {
              key: 'high',
              dot: 'bg-warning',
              label: t({ message: 'High', comment: 'SLA conversation priority tier' }),
              f: highFirst,
              setF: setHighFirst,
              r: highRes,
              setR: setHighRes
            },
            {
              key: 'normal',
              dot: 'bg-info',
              label: t({ message: 'Normal', comment: 'SLA conversation priority tier' }),
              f: normalFirst,
              setF: setNormalFirst,
              r: normalRes,
              setR: setNormalRes
            },
            {
              key: 'low',
              dot: 'bg-subtle-foreground',
              label: t({ message: 'Low', comment: 'SLA conversation priority tier' }),
              f: lowFirst,
              setF: setLowFirst,
              r: lowRes,
              setR: setLowRes
            }
          ].map((row) => (
            <div key={row.key} className="grid grid-cols-[90px_1fr_1fr] items-center gap-2">
              <span className="flex items-center gap-1.5 font-medium text-foreground">
                <span className={`h-2 w-2 rounded-full ${row.dot}`} />
                {row.label}
              </span>
              <div className="relative">
                <Input
                  type="number"
                  min={1}
                  max={100000}
                  value={row.f}
                  onChange={(e) => row.setF(Number(e.target.value))}
                  className="pe-12"
                />
                <span className="pointer-events-none absolute end-2.5 top-1/2 -translate-y-1/2 font-mono text-[10px] text-subtle-foreground">
                  {formatMinutesCompact(row.f)}
                </span>
              </div>
              <div className="relative">
                <Input
                  type="number"
                  min={1}
                  max={500000}
                  value={row.r}
                  onChange={(e) => row.setR(Number(e.target.value))}
                  className="pe-12"
                />
                <span className="pointer-events-none absolute end-2.5 top-1/2 -translate-y-1/2 font-mono text-[10px] text-subtle-foreground">
                  {formatMinutesCompact(row.r)}
                </span>
              </div>
            </div>
          ))}
        </div>

        {validationError ? (
          <p className="rounded-lg border border-destructive/30 bg-destructive-subtle/40 px-3 py-2 text-xs text-destructive">
            {validationError}
          </p>
        ) : null}

        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" size="sm" onClick={onClose}>
            <Trans comment="Cancel button in SLA policy modal">Cancel</Trans>
          </Button>
          <Button type="submit" size="sm" disabled={isSaving}>
            {isSaving ? (
              <Trans comment="Submit button loading state while saving an SLA policy">
                Saving...
              </Trans>
            ) : (
              <Trans>Save SLA Policy</Trans>
            )}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}

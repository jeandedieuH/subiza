import { Trans, useLingui } from '@lingui/react/macro'
import { SLA_WARNING_THRESHOLD_VALUES, type SlaPolicyDto } from '@subiza/shared'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { upsertSlaPolicy } from '@/lib/api'
import { toast } from '@/stores/toast-store'

export function SlaPolicyModal({
  open,
  onClose,
  workspaceId,
  existing,
  onSaved
}: {
  open: boolean
  onClose: () => void
  workspaceId: string
  existing?: SlaPolicyDto | null
  onSaved: () => Promise<void> | void
}) {
  const { t } = useLingui()
  const [name, setName] = useState('Standard Support SLA')
  const [timezone, setTimezone] = useState('UTC')
  const [warningThreshold, setWarningThreshold] = useState<number>(0.8)
  const [enabled, setEnabled] = useState(true)
  const [urgentFirst, setUrgentFirst] = useState(15)
  const [urgentRes, setUrgentRes] = useState(120)
  const [highFirst, setHighFirst] = useState(30)
  const [highRes, setHighRes] = useState(240)
  const [normalFirst, setNormalFirst] = useState(60)
  const [normalRes, setNormalRes] = useState(480)
  const [lowFirst, setLowFirst] = useState(240)
  const [lowRes, setLowRes] = useState(1440)
  const [isSaving, setIsSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    if (existing) {
      setName(existing.name)
      setTimezone(existing.businessHours.timezone)
      setWarningThreshold(existing.warningThreshold)
      setEnabled(existing.enabled)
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
      setTimezone('UTC')
      setWarningThreshold(0.8)
      setEnabled(true)
    }
  }, [existing, open])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    setIsSaving(true)
    try {
      await upsertSlaPolicy(
        workspaceId,
        {
          name: name.trim(),
          conditions: existing?.conditions ?? null,
          targetsByPriority: {
            urgent: {
              firstResponseMinutes: Number(urgentFirst),
              resolutionMinutes: Number(urgentRes)
            },
            high: { firstResponseMinutes: Number(highFirst), resolutionMinutes: Number(highRes) },
            normal: {
              firstResponseMinutes: Number(normalFirst),
              resolutionMinutes: Number(normalRes)
            },
            low: { firstResponseMinutes: Number(lowFirst), resolutionMinutes: Number(lowRes) }
          },
          businessHours: existing?.businessHours ?? {
            timezone: timezone.trim() || 'UTC',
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
          },
          warningThreshold,
          enabled
        },
        existing?.id
      )
      toast.success(existing ? t`SLA policy updated` : t`SLA policy created`, name.trim())
      await onSaved()
      onClose()
    } catch (err) {
      toast.error(
        t`Could not save SLA policy`,
        err instanceof Error
          ? err.message
          : t({
              message: 'Failed',
              comment: 'Fallback error detail when saving an SLA policy fails'
            })
      )
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={existing ? t`Edit SLA Policy` : t`New SLA Policy`}
      description={t`Configure first-response and resolution targets in minutes.`}
      maxWidth="md"
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 text-xs">
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label>
              <Trans>Policy Name</Trans>
            </Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} required />
          </div>
          <div className="space-y-1">
            <Label>
              <Trans comment="Input label for the SLA policy timezone">Timezone</Trans>
            </Label>
            <Input value={timezone} onChange={(e) => setTimezone(e.target.value)} required />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label>
              <Trans>Warning Threshold</Trans>
            </Label>
            <Select
              value={String(warningThreshold)}
              onChange={(e) => setWarningThreshold(Number(e.target.value))}
            >
              {SLA_WARNING_THRESHOLD_VALUES.map((val) => {
                const pct = Math.round(val * 100)
                return (
                  <option key={val} value={val}>
                    {t({
                      message: `${pct}% elapsed`,
                      comment: 'SLA warning threshold percentage option'
                    })}
                  </option>
                )
              })}
            </Select>
          </div>
          <div className="flex items-center justify-between rounded-lg border border-border/80 bg-background/60 px-3 py-2 self-end">
            <label htmlFor="sla-policy-enabled" className="cursor-pointer">
              <Trans comment="Toggle label indicating whether the SLA policy is active">
                Enabled
              </Trans>
            </label>
            <Switch id="sla-policy-enabled" checked={enabled} onCheckedChange={setEnabled} />
          </div>
        </div>

        <div className="space-y-2 rounded-xl border border-border/80 bg-background/50 p-3">
          <div className="grid grid-cols-3 gap-2 font-mono type-micro text-subtle-foreground">
            <span>
              <Trans comment="Column header for conversation priority tier in SLA matrix">
                Priority
              </Trans>
            </span>
            <span>
              <Trans comment="Column header for SLA first-response time target in minutes">
                First Response (m)
              </Trans>
            </span>
            <span>
              <Trans comment="Column header for SLA resolution time target in minutes">
                Resolution (m)
              </Trans>
            </span>
          </div>
          {[
            {
              key: 'urgent',
              label: t({ message: 'Urgent', comment: 'SLA conversation priority tier' }),
              f: urgentFirst,
              setF: setUrgentFirst,
              r: urgentRes,
              setR: setUrgentRes
            },
            {
              key: 'high',
              label: t({ message: 'High', comment: 'SLA conversation priority tier' }),
              f: highFirst,
              setF: setHighFirst,
              r: highRes,
              setR: setHighRes
            },
            {
              key: 'normal',
              label: t({ message: 'Normal', comment: 'SLA conversation priority tier' }),
              f: normalFirst,
              setF: setNormalFirst,
              r: normalRes,
              setR: setNormalRes
            },
            {
              key: 'low',
              label: t({ message: 'Low', comment: 'SLA conversation priority tier' }),
              f: lowFirst,
              setF: setLowFirst,
              r: lowRes,
              setR: setLowRes
            }
          ].map((row) => (
            <div key={row.key} className="grid grid-cols-3 items-center gap-2">
              <span className="font-medium text-foreground">{row.label}</span>
              <Input
                type="number"
                min={1}
                value={row.f}
                onChange={(e) => row.setF(Number(e.target.value))}
              />
              <Input
                type="number"
                min={1}
                value={row.r}
                onChange={(e) => row.setR(Number(e.target.value))}
              />
            </div>
          ))}
        </div>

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

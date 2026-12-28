import { Trans, useLingui } from '@lingui/react/macro'
import type { BusinessHoursConfig, SlaPolicyDto } from '@subiza/shared'
import { Clock, Filter, Globe, Pencil, Plus, ShieldCheck, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { SlaPolicyModal } from '@/components/settings/automation/sla-policy-modal'
import { formatMinutesCompact, isScheduleEmpty } from '@/components/settings/automation/timezones'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Switch } from '@/components/ui/switch'
import { deleteSlaPolicy, upsertSlaPolicy } from '@/lib/api'
import { toast } from '@/stores/toast-store'

export interface SlaPoliciesTabProps {
  workspaceId: string
  policies: SlaPolicyDto[]
  workspaceBusinessHours?: BusinessHoursConfig | null | undefined
  onChanged: () => Promise<void> | void
}

const PRIORITY_TIERS = [
  { key: 'urgent', label: 'Urgent', dot: 'bg-destructive' },
  { key: 'high', label: 'High', dot: 'bg-warning' },
  { key: 'normal', label: 'Normal', dot: 'bg-info' },
  { key: 'low', label: 'Low', dot: 'bg-subtle-foreground' }
] as const

export function SlaPoliciesTab({
  workspaceId,
  policies,
  workspaceBusinessHours,
  onChanged
}: SlaPoliciesTabProps) {
  const { t } = useLingui()
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<SlaPolicyDto | null>(null)
  const [togglingId, setTogglingId] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  async function handleToggle(policy: SlaPolicyDto, enabled: boolean) {
    setTogglingId(policy.id)
    try {
      await upsertSlaPolicy(
        workspaceId,
        {
          name: policy.name,
          conditions: policy.conditions,
          targetsByPriority: policy.targetsByPriority,
          businessHours: policy.businessHours,
          warningThreshold: policy.warningThreshold,
          enabled
        },
        policy.id
      )
      toast.success(enabled ? t`SLA policy enabled` : t`SLA policy paused`, policy.name)
      await onChanged()
    } catch (err) {
      toast.error(
        t`Could not update SLA policy`,
        err instanceof Error ? err.message : t`Request failed`
      )
    } finally {
      setTogglingId(null)
    }
  }

  async function handleDelete(policy: SlaPolicyDto) {
    try {
      await deleteSlaPolicy(workspaceId, policy.id)
      toast.info(t`SLA policy deleted`, policy.name)
      setConfirmDeleteId(null)
      await onChanged()
    } catch (err) {
      toast.error(
        t`Could not delete SLA policy`,
        err instanceof Error ? err.message : t`Request failed`
      )
    }
  }

  return (
    <>
      <Card>
        <CardHeader className="flex flex-wrap flex-row items-center justify-between gap-3">
          <div>
            <CardTitle>
              <Trans>SLA Policies</Trans>
            </CardTitle>
            <CardDescription>
              <Trans>
                First-response and resolution targets evaluated on new conversations and priority
                changes. Conditional policies take precedence over defaults.
              </Trans>
            </CardDescription>
          </div>
          <Button
            type="button"
            size="sm"
            onClick={() => {
              setEditing(null)
              setModalOpen(true)
            }}
          >
            <Plus className="h-3.5 w-3.5" />
            <Trans>New SLA Policy</Trans>
          </Button>
        </CardHeader>

        <CardContent>
          {policies.length > 0 ? (
            <div className="space-y-3">
              {policies.map((policy) => {
                const thresholdPct = Math.round(policy.warningThreshold * 100)
                const is247 = isScheduleEmpty(policy.businessHours.schedule)
                const isConfirming = confirmDeleteId === policy.id

                return (
                  <div
                    key={policy.id}
                    className="rounded-xl border border-border/80 bg-background/60 p-4 text-xs space-y-3 transition-colors hover:border-border"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-foreground">
                            {policy.name}
                          </span>
                          <Badge dot pill tone={policy.enabled ? 'success' : 'neutral'}>
                            {policy.enabled ? (
                              <Trans comment="Badge when an SLA policy is active">Active</Trans>
                            ) : (
                              <Trans comment="Badge when an SLA policy is paused">Paused</Trans>
                            )}
                          </Badge>
                          <Badge pill tone={policy.conditions ? 'info' : 'neutral'}>
                            <Filter className="h-2.5 w-2.5" />
                            {policy.conditions ? (
                              <Trans>Conditional</Trans>
                            ) : (
                              <Trans>Default fallback</Trans>
                            )}
                          </Badge>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                          <span className="inline-flex items-center gap-1">
                            <Globe className="h-3 w-3 text-subtle-foreground" />
                            <span className="font-mono">{policy.businessHours.timezone}</span>
                          </span>
                          <span>·</span>
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3 w-3 text-subtle-foreground" />
                            {is247 ? (
                              <Trans>24/7 Calendar hours</Trans>
                            ) : (
                              <Trans>Business hours</Trans>
                            )}
                          </span>
                          <span>·</span>
                          <Badge pill tone="warning">
                            <Trans comment="SLA policy warning threshold percentage badge">
                              Warn at {thresholdPct}%
                            </Trans>
                          </Badge>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <Switch
                          aria-label={t({
                            message: `Toggle ${policy.name}`,
                            comment: 'Accessible label for SLA policy enable/disable switch'
                          })}
                          checked={policy.enabled}
                          disabled={togglingId === policy.id}
                          onCheckedChange={(checked) => void handleToggle(policy, checked)}
                        />
                        <Button
                          type="button"
                          variant="secondary"
                          size="xs"
                          onClick={() => {
                            setEditing(policy)
                            setModalOpen(true)
                          }}
                        >
                          <Pencil className="h-3 w-3" />
                          <Trans comment="Button that opens the SLA policy edit modal">Edit</Trans>
                        </Button>
                        {isConfirming ? (
                          <div className="flex items-center gap-1">
                            <Button
                              type="button"
                              variant="destructive"
                              size="xs"
                              onClick={() => void handleDelete(policy)}
                            >
                              <Trans comment="Confirmation button to delete SLA policy">
                                Confirm
                              </Trans>
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              onClick={() => setConfirmDeleteId(null)}
                            >
                              <Trans comment="Cancel deleting SLA policy">Cancel</Trans>
                            </Button>
                          </div>
                        ) : (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={t({
                              message: `Delete ${policy.name}`,
                              comment: 'Accessible label for SLA policy delete button'
                            })}
                            className="h-7 w-7 text-subtle-foreground hover:text-destructive"
                            onClick={() => setConfirmDeleteId(policy.id)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    </div>

                    {/* Priority Targets Grid */}
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {PRIORITY_TIERS.map((tier) => {
                        const target = policy.targetsByPriority[tier.key]
                        return (
                          <div
                            key={tier.key}
                            className="rounded-lg border border-border/70 bg-card/70 px-2.5 py-2"
                          >
                            <div className="flex items-center gap-1.5 text-[11px] font-medium text-foreground">
                              <span className={`h-1.5 w-1.5 rounded-full ${tier.dot}`} />
                              <span>{tier.label}</span>
                            </div>
                            <div className="mt-1 flex items-baseline justify-between gap-2 font-mono text-[11px] tabular-nums">
                              <span
                                title={t`First response target`}
                                className="text-muted-foreground"
                              >
                                FRT {formatMinutesCompact(target.firstResponseMinutes)}
                              </span>
                              <span
                                title={t`Resolution target`}
                                className="font-semibold text-foreground"
                              >
                                Res {formatMinutesCompact(target.resolutionMinutes)}
                              </span>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )
              })}
            </div>
          ) : (
            <EmptyState
              icon={<ShieldCheck className="h-4 w-4" />}
              title={t`No SLA policies configured`}
              description={t`Create an SLA policy to track first-response and resolution deadlines across your inbox and analytics.`}
            />
          )}
        </CardContent>
      </Card>

      <SlaPolicyModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        workspaceId={workspaceId}
        workspaceBusinessHours={workspaceBusinessHours}
        existing={editing}
        onSaved={onChanged}
      />
    </>
  )
}

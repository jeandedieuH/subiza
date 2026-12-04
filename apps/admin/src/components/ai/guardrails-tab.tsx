import type { AiOverBudgetAction, AiQuotaPolicy } from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Save, ShieldAlert } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ConfirmReasonDialog } from '@/components/ui/confirm-reason-dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import {
  fetchAdminModels,
  fetchAdminSettings,
  fetchRoutingProfiles,
  saveKillSwitch,
  saveRoutingProfile
} from '@/lib/admin-api'
import { toast } from '@/stores/toast-store'

const QUOTA_SCOPES = [
  { scope: 'global' as const, scopeKey: 'default', label: 'Global Default' },
  { scope: 'plan_tier' as const, scopeKey: 'free', label: 'Free' },
  { scope: 'plan_tier' as const, scopeKey: 'starter', label: 'Starter' },
  { scope: 'plan_tier' as const, scopeKey: 'pro', label: 'Pro' },
  { scope: 'plan_tier' as const, scopeKey: 'enterprise', label: 'Enterprise' }
] as const

export function GuardrailsTab() {
  const queryClient = useQueryClient()
  const [selectedIdx, setSelectedIdx] = useState(1)
  const [quota, setQuota] = useState<AiQuotaPolicy | null>(null)
  const [killSwitchTarget, setKillSwitchTarget] = useState<
    'active' | 'copilot_only' | 'paused' | null
  >(null)

  const settingsQuery = useQuery({
    queryKey: ['admin-settings'],
    queryFn: fetchAdminSettings
  })
  const profilesQuery = useQuery({
    queryKey: ['admin-routing'],
    queryFn: fetchRoutingProfiles
  })
  const modelsQuery = useQuery({
    queryKey: ['admin-models'],
    queryFn: fetchAdminModels
  })

  const currentScope = QUOTA_SCOPES[selectedIdx] ?? QUOTA_SCOPES[0]
  const activeProfile = profilesQuery.data?.profiles.find(
    (p) => p.scope === currentScope.scope && p.scopeKey === currentScope.scopeKey
  )

  useEffect(() => {
    if (activeProfile) setQuota(structuredClone(activeProfile.quota))
  }, [activeProfile])

  const killSwitchMutation = useMutation({
    mutationFn: (input: { mode: 'active' | 'copilot_only' | 'paused'; reason: string }) =>
      saveKillSwitch(input),
    onSuccess: async () => {
      toast.success('Kill switch updated')
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin-settings'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-overview'] })
      ])
    },
    onError: (err) => toast.error('Failed to update kill switch', err.message)
  })

  const saveQuotaMutation = useMutation({
    mutationFn: () => {
      if (!activeProfile || !quota) throw new Error('Profile not loaded')
      return saveRoutingProfile({
        scope: currentScope.scope,
        scopeKey: currentScope.scopeKey,
        data: { slots: activeProfile.slots, quota }
      })
    },
    onSuccess: async () => {
      toast.success(`Quota guardrails saved for ${currentScope.label}`)
      await queryClient.invalidateQueries({ queryKey: ['admin-routing'] })
    },
    onError: (err) => toast.error('Failed to save quota', err.message)
  })

  const chatModels = (modelsQuery.data?.models ?? []).filter((m) => m.kind === 'chat')
  const killMode = settingsQuery.data?.killSwitch.mode ?? 'active'

  return (
    <div className="space-y-5">
      <Card className="border-warning/35">
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <div>
              <CardTitle>Global AI Kill Switch</CardTitle>
              <CardDescription>
                Immediately overrides workspace autonomy across the entire Cloud fleet.
              </CardDescription>
            </div>
            <Badge
              dot
              pill
              tone={
                killMode === 'active'
                  ? 'success'
                  : killMode === 'copilot_only'
                    ? 'warning'
                    : 'destructive'
              }
            >
              {killMode}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2.5">
          <Button
            size="sm"
            variant={killMode === 'active' ? 'primary' : 'secondary'}
            disabled={killMode === 'active'}
            onClick={() => setKillSwitchTarget('active')}
          >
            Active (Normal)
          </Button>
          <Button
            size="sm"
            variant={killMode === 'copilot_only' ? 'primary' : 'outline'}
            disabled={killMode === 'copilot_only'}
            onClick={() => setKillSwitchTarget('copilot_only')}
          >
            <ShieldAlert className="h-3.5 w-3.5" /> Force Copilot-Only
          </Button>
          <Button
            size="sm"
            variant={killMode === 'paused' ? 'primary' : 'destructive'}
            disabled={killMode === 'paused'}
            onClick={() => setKillSwitchTarget('paused')}
          >
            <ShieldAlert className="h-3.5 w-3.5" /> Pause All AI
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle>Plan Tier Budgets &amp; Over-Budget Actions</CardTitle>
              <CardDescription>
                Define monthly USD/token caps per plan and automatic degradation rules when
                exceeded.
              </CardDescription>
            </div>
            <Select
              value={String(selectedIdx)}
              onChange={(e) => setSelectedIdx(Number(e.target.value))}
              className="w-44"
            >
              {QUOTA_SCOPES.map((item, idx) => (
                <option key={`${item.scope}:${item.scopeKey}`} value={idx}>
                  {item.label}
                </option>
              ))}
            </Select>
          </div>
        </CardHeader>
        <CardContent>
          {quota ? (
            <div className="space-y-4">
              <div className="grid gap-4 md:grid-cols-3">
                <div>
                  <Label>Monthly Budget (USD, blank = unlimited)</Label>
                  <Input
                    type="number"
                    min={0}
                    step={1}
                    value={quota.monthlyBudgetUsd ?? ''}
                    onChange={(e) =>
                      setQuota({
                        ...quota,
                        monthlyBudgetUsd: e.target.value === '' ? null : Number(e.target.value)
                      })
                    }
                    placeholder="Unlimited"
                    className="font-mono"
                  />
                </div>
                <div>
                  <Label>Monthly Token Cap (blank = unlimited)</Label>
                  <Input
                    type="number"
                    min={0}
                    step={100000}
                    value={quota.monthlyTokenLimit ?? ''}
                    onChange={(e) =>
                      setQuota({
                        ...quota,
                        monthlyTokenLimit: e.target.value === '' ? null : Number(e.target.value)
                      })
                    }
                    placeholder="Unlimited"
                    className="font-mono"
                  />
                </div>
                <div>
                  <Label>Soft Alert Threshold (%)</Label>
                  <Input
                    type="number"
                    min={10}
                    max={100}
                    value={quota.softAlertPercent}
                    onChange={(e) =>
                      setQuota({ ...quota, softAlertPercent: Number(e.target.value) })
                    }
                    className="font-mono"
                  />
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <Label>Action When Quota Exceeded</Label>
                  <Select
                    value={quota.overBudgetAction}
                    onChange={(e) =>
                      setQuota({
                        ...quota,
                        overBudgetAction: e.target.value as AiOverBudgetAction
                      })
                    }
                  >
                    <option value="warn_only">Warn only (keep full models)</option>
                    <option value="downgrade_model">Downgrade to economy model</option>
                    <option value="copilot_only">Switch to Copilot-Only</option>
                    <option value="pause_ai">Pause all AI execution</option>
                  </Select>
                </div>
                <div>
                  <Label>Economy Downgrade Model</Label>
                  <Select
                    value={quota.downgradeModelRef ?? ''}
                    onChange={(e) =>
                      setQuota({ ...quota, downgradeModelRef: e.target.value || null })
                    }
                    disabled={quota.overBudgetAction !== 'downgrade_model'}
                  >
                    <option value="">None</option>
                    {chatModels.map((m) => (
                      <option key={m.id} value={m.modelRef}>
                        {m.displayName} ({m.modelRef})
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              <Button
                size="sm"
                onClick={() => saveQuotaMutation.mutate()}
                disabled={saveQuotaMutation.isPending}
              >
                <Save className="h-3.5 w-3.5" />
                {saveQuotaMutation.isPending
                  ? 'Saving...'
                  : `Save ${currentScope.label} Guardrails`}
              </Button>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <ConfirmReasonDialog
        open={killSwitchTarget !== null}
        onClose={() => setKillSwitchTarget(null)}
        onConfirm={(reason) => {
          if (killSwitchTarget) {
            killSwitchMutation.mutate({ mode: killSwitchTarget, reason })
          }
        }}
        title={`Confirm Kill Switch: ${killSwitchTarget ?? ''}`}
        description="This change is logged to the immutable platform audit log and propagated immediately via PubSub."
        confirmLabel="Apply Kill Switch"
        tone={killSwitchTarget === 'active' ? 'primary' : 'destructive'}
        isPending={killSwitchMutation.isPending}
      />
    </div>
  )
}

import type { MessageDescriptor } from '@lingui/core'
import { msg } from '@lingui/core/macro'
import { Trans, useLingui } from '@lingui/react/macro'
import {
  ASSIGNMENT_DISTRIBUTION_MODE_VALUES,
  ASSIGNMENT_QUEUE_PRIORITY_VALUES,
  ASSIGNMENT_TARGET_TYPE_VALUES,
  type AssignmentDistributionMode,
  type AssignmentPolicyDto,
  type AssignmentQueuePriority,
  type AssignmentTargetType
} from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus, RotateCcw, Save, Trash2, Users } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PlanGateCard } from '@/components/ui/plan-gate-card'
import { Select } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import {
  buildApiUrl,
  deleteAssignmentPolicy,
  fetchAssignmentPolicies,
  upsertAssignmentPolicy
} from '@/lib/api'
import { useWorkspaceEntitlements } from '@/lib/use-entitlements'
import { useWorkspace } from '@/lib/workspace-context'
import { toast } from '@/stores/toast-store'

const TARGET_TYPE_LABELS: Record<AssignmentTargetType, MessageDescriptor> = {
  workspace: msg`Workspace-wide`,
  team: msg`Specific team`,
  channel: msg`Specific channel`
}

const DISTRIBUTION_MODE_LABELS: Record<AssignmentDistributionMode, MessageDescriptor> = {
  round_robin: msg`Round Robin (strict rotation)`,
  balanced: msg`Balanced Load (fewest active chats)`
}

const QUEUE_PRIORITY_LABELS: Record<AssignmentQueuePriority, MessageDescriptor> = {
  earliest_created: msg`Oldest created first`,
  longest_waiting: msg`Longest waiting customer`
}

export function AssignmentPoliciesTab({ workspaceId }: { workspaceId: string }) {
  const { t } = useLingui()
  const queryClient = useQueryClient()
  const { teams } = useWorkspace()
  const { entitlements, hasFeature, isCloud } = useWorkspaceEntitlements(workspaceId)
  const canTeamRouting = hasFeature('teamRouting')

  const [editingId, setEditingId] = useState<string | null>(null)
  const [name, setName] = useState('Default Team Round-Robin')
  const [targetType, setTargetType] = useState<AssignmentTargetType>('workspace')
  const [targetId, setTargetId] = useState('')
  const [distributionMode, setDistributionMode] =
    useState<AssignmentDistributionMode>('round_robin')
  const [queuePriority, setQueuePriority] = useState<AssignmentQueuePriority>('earliest_created')
  const [respectPresence, setRespectPresence] = useState(true)
  const [respectCapacity, setRespectCapacity] = useState(true)
  const [fairAssignWindowMinutes, setFairAssignWindowMinutes] = useState('')
  const [fairAssignCap, setFairAssignCap] = useState('')
  const [enabled, setEnabled] = useState(true)
  const [validationError, setValidationError] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  const policiesQuery = useQuery({
    queryKey: ['assignment-policies', workspaceId],
    queryFn: () => fetchAssignmentPolicies(workspaceId),
    enabled: Boolean(workspaceId && canTeamRouting)
  })

  const channelsQuery = useQuery({
    queryKey: ['omnichannel-connections', workspaceId],
    enabled: Boolean(workspaceId && canTeamRouting),
    queryFn: async () => {
      const res = await fetch(
        buildApiUrl(`/api/v1/workspaces/${workspaceId}/channels/omnichannel`),
        { credentials: 'include' }
      )
      if (!res.ok)
        return { connections: [] as Array<{ id: string; name: string; provider: string }> }
      return (await res.json()) as {
        connections: Array<{ id: string; name: string; provider: string }>
      }
    }
  })

  function resetForm() {
    setEditingId(null)
    setName('Default Team Round-Robin')
    setTargetType('workspace')
    setTargetId('')
    setDistributionMode('round_robin')
    setQueuePriority('earliest_created')
    setRespectPresence(true)
    setRespectCapacity(true)
    setFairAssignWindowMinutes('')
    setFairAssignCap('')
    setEnabled(true)
    setValidationError(null)
  }

  function loadForEdit(policy: AssignmentPolicyDto) {
    setEditingId(policy.id)
    setName(policy.name)
    setTargetType(policy.targetType)
    setTargetId(policy.targetId ?? '')
    setDistributionMode(policy.distributionMode)
    setQueuePriority(policy.queuePriority)
    setRespectPresence(policy.respectPresence)
    setRespectCapacity(policy.respectCapacity)
    setFairAssignWindowMinutes(
      policy.fairAssignWindowMinutes ? String(policy.fairAssignWindowMinutes) : ''
    )
    setFairAssignCap(policy.fairAssignCap ? String(policy.fairAssignCap) : '')
    setEnabled(policy.enabled)
    setValidationError(null)
  }

  const saveMutation = useMutation({
    mutationFn: () =>
      upsertAssignmentPolicy(
        workspaceId,
        {
          name: name.trim(),
          targetType,
          targetId: targetType === 'team' || targetType === 'channel' ? targetId || null : null,
          distributionMode,
          queuePriority,
          respectPresence,
          respectCapacity,
          fairAssignWindowMinutes: fairAssignWindowMinutes ? Number(fairAssignWindowMinutes) : null,
          fairAssignCap: fairAssignCap ? Number(fairAssignCap) : null,
          enabled
        },
        editingId ?? undefined
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['assignment-policies', workspaceId] })
      toast.success(
        editingId ? t`Assignment policy updated` : t`Assignment policy created`,
        name.trim()
      )
      resetForm()
    },
    onError: (err) => {
      toast.error(
        t`Failed to save policy`,
        err instanceof Error
          ? err.message
          : t({
              message: 'Error',
              comment: 'Fallback error message when saving an assignment policy fails'
            })
      )
    }
  })

  const toggleMutation = useMutation({
    mutationFn: ({ policy, nextEnabled }: { policy: AssignmentPolicyDto; nextEnabled: boolean }) =>
      upsertAssignmentPolicy(
        workspaceId,
        {
          name: policy.name,
          targetType: policy.targetType,
          targetId: policy.targetId,
          distributionMode: policy.distributionMode,
          queuePriority: policy.queuePriority,
          respectPresence: policy.respectPresence,
          respectCapacity: policy.respectCapacity,
          fairAssignWindowMinutes: policy.fairAssignWindowMinutes,
          fairAssignCap: policy.fairAssignCap,
          enabled: nextEnabled
        },
        policy.id
      ),
    onSuccess: (_res, vars) => {
      void queryClient.invalidateQueries({ queryKey: ['assignment-policies', workspaceId] })
      toast.success(
        vars.nextEnabled ? t`Assignment policy enabled` : t`Assignment policy paused`,
        vars.policy.name
      )
    },
    onError: (err) => {
      toast.error(
        t`Failed to update policy`,
        err instanceof Error ? err.message : t`Request failed`
      )
    }
  })

  const deleteMutation = useMutation({
    mutationFn: (policyId: string) => deleteAssignmentPolicy(workspaceId, policyId),
    onSuccess: (_res, deletedId) => {
      if (editingId === deletedId) resetForm()
      setConfirmDeleteId(null)
      void queryClient.invalidateQueries({ queryKey: ['assignment-policies', workspaceId] })
      toast.info(t`Assignment policy deleted`)
    }
  })

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setValidationError(null)
    if (!name.trim()) return
    const hasWindow = Boolean(fairAssignWindowMinutes.trim())
    const hasCap = Boolean(fairAssignCap.trim())
    if (hasWindow !== hasCap) {
      setValidationError(
        t`Set both Fair-Assign Window and Fair-Assign Cap together, or leave both empty.`
      )
      return
    }
    saveMutation.mutate()
  }

  const policies = policiesQuery.data?.policies ?? []
  const channels = channelsQuery.data?.connections ?? []
  const teamNameById = new Map(teams.map((team) => [team.id, team.name]))
  const channelNameById = new Map(
    channels.map((conn) => [conn.id, `${conn.name} (${conn.provider})`])
  )

  if (entitlements && isCloud && !canTeamRouting) {
    return (
      <PlanGateCard
        title={t`Automated team routing requires Scale or higher`}
        description={t`Unlock round-robin, load-balanced, and fair-assignment policies respecting agent presence and concurrency caps on Scale or Enterprise.`}
        requiredPlan={t`Scale+`}
      />
    )
  }

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card className="h-fit">
        <CardHeader className="flex flex-row items-start justify-between gap-2">
          <div>
            <CardTitle>
              {editingId ? (
                <Trans>Edit Assignment Policy</Trans>
              ) : (
                <Trans>Create Assignment Policy</Trans>
              )}
            </CardTitle>
            <CardDescription>
              <Trans>
                Transactionally allocate conversations respecting online presence, max concurrent
                chats, and fair-assign caps.
              </Trans>
            </CardDescription>
          </div>
          {editingId ? (
            <Button type="button" variant="ghost" size="xs" onClick={resetForm}>
              <RotateCcw className="h-3 w-3" />
              <Trans comment="Cancel editing an assignment policy">Cancel edit</Trans>
            </Button>
          ) : null}
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
            <div className="space-y-1">
              <Label htmlFor="ap-name">
                <Trans>Policy Name</Trans>
              </Label>
              <Input id="ap-name" value={name} onChange={(e) => setName(e.target.value)} required />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="ap-scope">
                  <Trans comment="Input label for assignment policy scope (workspace, team, or channel)">
                    Scope
                  </Trans>
                </Label>
                <Select
                  id="ap-scope"
                  value={targetType}
                  onChange={(e) => {
                    setTargetType(e.target.value as AssignmentTargetType)
                    setTargetId('')
                  }}
                >
                  {ASSIGNMENT_TARGET_TYPE_VALUES.map((type) => (
                    <option key={type} value={type}>
                      {t(TARGET_TYPE_LABELS[type])}
                    </option>
                  ))}
                </Select>
              </div>
              {targetType === 'team' ? (
                <div className="space-y-1">
                  <Label htmlFor="ap-team">
                    <Trans comment="Select label for the target routing team">Team</Trans>
                  </Label>
                  <Select
                    id="ap-team"
                    value={targetId}
                    onChange={(e) => setTargetId(e.target.value)}
                  >
                    <option value="">{t`Any team`}</option>
                    {teams.map((team) => (
                      <option key={team.id} value={team.id}>
                        {team.name}
                      </option>
                    ))}
                  </Select>
                </div>
              ) : targetType === 'channel' ? (
                <div className="space-y-1">
                  <Label htmlFor="ap-channel">
                    <Trans comment="Select label for the target routing channel">Channel</Trans>
                  </Label>
                  <Select
                    id="ap-channel"
                    value={targetId}
                    onChange={(e) => setTargetId(e.target.value)}
                  >
                    <option value="">{t`Any channel`}</option>
                    {channels.map((conn) => (
                      <option key={conn.id} value={conn.id}>
                        {conn.name} ({conn.provider})
                      </option>
                    ))}
                  </Select>
                </div>
              ) : null}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="ap-distribution">
                  <Trans>Distribution Mode</Trans>
                </Label>
                <Select
                  id="ap-distribution"
                  value={distributionMode}
                  onChange={(e) =>
                    setDistributionMode(e.target.value as AssignmentDistributionMode)
                  }
                >
                  {ASSIGNMENT_DISTRIBUTION_MODE_VALUES.map((m) => (
                    <option key={m} value={m}>
                      {t(DISTRIBUTION_MODE_LABELS[m])}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="ap-queue">
                  <Trans>Queue Priority</Trans>
                </Label>
                <Select
                  id="ap-queue"
                  value={queuePriority}
                  onChange={(e) => setQueuePriority(e.target.value as AssignmentQueuePriority)}
                >
                  {ASSIGNMENT_QUEUE_PRIORITY_VALUES.map((q) => (
                    <option key={q} value={q}>
                      {t(QUEUE_PRIORITY_LABELS[q])}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="ap-window">
                  <Trans>Fair-Assign Window (min)</Trans>
                </Label>
                <Input
                  id="ap-window"
                  type="number"
                  min={1}
                  placeholder={t({
                    message: 'e.g. 60 (optional)',
                    comment: 'Placeholder for optional fair-assign window input'
                  })}
                  value={fairAssignWindowMinutes}
                  onChange={(e) => setFairAssignWindowMinutes(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="ap-cap">
                  <Trans>Fair-Assign Cap (max chats/window)</Trans>
                </Label>
                <Input
                  id="ap-cap"
                  type="number"
                  min={1}
                  placeholder={t({
                    message: 'e.g. 10 (optional)',
                    comment: 'Placeholder for optional fair-assign cap input'
                  })}
                  value={fairAssignCap}
                  onChange={(e) => setFairAssignCap(e.target.value)}
                />
              </div>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              <div className="flex items-center justify-between rounded-lg border border-border/80 bg-background/60 px-3 py-2">
                <label htmlFor="policy-respect-presence" className="cursor-pointer">
                  <Trans>Respect online presence</Trans>
                </label>
                <Switch
                  id="policy-respect-presence"
                  checked={respectPresence}
                  onCheckedChange={setRespectPresence}
                />
              </div>
              <div className="flex items-center justify-between rounded-lg border border-border/80 bg-background/60 px-3 py-2">
                <label htmlFor="policy-respect-capacity" className="cursor-pointer">
                  <Trans>Respect max concurrent</Trans>
                </label>
                <Switch
                  id="policy-respect-capacity"
                  checked={respectCapacity}
                  onCheckedChange={setRespectCapacity}
                />
              </div>
            </div>

            {validationError ? (
              <p className="rounded-lg border border-destructive/30 bg-destructive-subtle/40 px-3 py-2 text-xs text-destructive">
                {validationError}
              </p>
            ) : null}

            <Button type="submit" disabled={saveMutation.isPending}>
              {editingId ? <Save className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
              {editingId ? <Trans>Update Policy</Trans> : <Trans>Save Policy</Trans>}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <div>
            <CardTitle>
              <Trans>Active Assignment Policies</Trans>
            </CardTitle>
            <CardDescription>
              <Trans>Evaluated automatically on team, channel, or workspace routing.</Trans>
            </CardDescription>
          </div>
          <Badge pill>{policies.length}</Badge>
        </CardHeader>
        <CardContent>
          {policies.length === 0 ? (
            <EmptyState
              icon={<Users className="h-4 w-4" />}
              title={t`No assignment policies yet`}
              description={t`Create a round-robin or balanced capacity policy on the left.`}
            />
          ) : (
            <div className="space-y-2.5">
              {policies.map((p) => {
                const isEditing = editingId === p.id
                const isConfirming = confirmDeleteId === p.id
                const targetLabel =
                  p.targetType === 'team' && p.targetId
                    ? (teamNameById.get(p.targetId) ?? p.targetId)
                    : p.targetType === 'channel' && p.targetId
                      ? (channelNameById.get(p.targetId) ?? p.targetId)
                      : t(TARGET_TYPE_LABELS[p.targetType])

                return (
                  <div
                    key={p.id}
                    className={`rounded-xl border p-3.5 text-xs space-y-2 transition-colors ${
                      isEditing
                        ? 'border-primary/60 bg-primary-subtle/20'
                        : 'border-border/80 bg-background/60 hover:border-border'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-foreground">{p.name}</span>
                          <Badge dot pill tone={p.enabled ? 'success' : 'neutral'}>
                            {p.distributionMode === 'balanced' ? (
                              <Trans comment="Assignment distribution mode badge">Balanced</Trans>
                            ) : (
                              <Trans comment="Assignment distribution mode badge">
                                Round Robin
                              </Trans>
                            )}
                          </Badge>
                        </div>
                        <p className="type-micro text-subtle-foreground">
                          <Trans comment="Assignment policy target scope label">
                            Scope: {targetLabel}
                          </Trans>
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <Switch
                          aria-label={t({
                            message: `Toggle policy ${p.name}`,
                            comment: 'Accessible label for assignment policy enable switch'
                          })}
                          checked={p.enabled}
                          disabled={toggleMutation.isPending}
                          onCheckedChange={(checked) =>
                            toggleMutation.mutate({ policy: p, nextEnabled: checked })
                          }
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-subtle-foreground hover:text-foreground"
                          aria-label={t({
                            message: `Edit policy ${p.name}`,
                            comment: 'Aria label for button that edits an assignment policy'
                          })}
                          onClick={() => loadForEdit(p)}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        {isConfirming ? (
                          <div className="flex items-center gap-1">
                            <Button
                              type="button"
                              variant="destructive"
                              size="xs"
                              onClick={() => deleteMutation.mutate(p.id)}
                            >
                              <Trans comment="Confirm deleting assignment policy">Delete</Trans>
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              onClick={() => setConfirmDeleteId(null)}
                            >
                              <Trans comment="Cancel deleting assignment policy">Cancel</Trans>
                            </Button>
                          </div>
                        ) : (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-subtle-foreground hover:text-destructive"
                            aria-label={t({
                              message: `Delete policy ${p.name}`,
                              comment: 'Aria label for button that deletes an assignment policy'
                            })}
                            onClick={() => setConfirmDeleteId(p.id)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone={p.respectPresence ? 'info' : 'neutral'}>
                        {p.respectPresence ? (
                          <Trans>Online presence required</Trans>
                        ) : (
                          <Trans>Ignores presence</Trans>
                        )}
                      </Badge>
                      <Badge tone={p.respectCapacity ? 'info' : 'neutral'}>
                        {p.respectCapacity ? (
                          <Trans>Respects chat capacity</Trans>
                        ) : (
                          <Trans>Unlimited capacity</Trans>
                        )}
                      </Badge>
                      {p.fairAssignCap && p.fairAssignWindowMinutes ? (
                        <Badge tone="warning">
                          <Trans comment="Fair assign limit badge showing max chats per minute window">
                            Cap: {p.fairAssignCap} / {p.fairAssignWindowMinutes}m
                          </Trans>
                        </Badge>
                      ) : null}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

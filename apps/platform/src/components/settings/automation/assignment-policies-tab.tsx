import { Trans, useLingui } from '@lingui/react/macro'
import {
  ASSIGNMENT_DISTRIBUTION_MODE_VALUES,
  ASSIGNMENT_QUEUE_PRIORITY_VALUES,
  ASSIGNMENT_TARGET_TYPE_VALUES,
  type AssignmentDistributionMode,
  type AssignmentQueuePriority,
  type AssignmentTargetType
} from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Trash2, Users } from 'lucide-react'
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

export function AssignmentPoliciesTab({ workspaceId }: { workspaceId: string }) {
  const { t } = useLingui()
  const queryClient = useQueryClient()
  const { teams } = useWorkspace()
  const { entitlements, hasFeature, isCloud } = useWorkspaceEntitlements(workspaceId)
  const canTeamRouting = hasFeature('teamRouting')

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

  const policiesQuery = useQuery({
    queryKey: ['assignment-policies', workspaceId],
    queryFn: () => fetchAssignmentPolicies(workspaceId),
    enabled: Boolean(workspaceId && canTeamRouting)
  })

  const channelsQuery = useQuery({
    queryKey: ['omnichannel-connections', workspaceId],
    enabled: Boolean(workspaceId && canTeamRouting && targetType === 'channel'),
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

  const createMutation = useMutation({
    mutationFn: () =>
      upsertAssignmentPolicy(workspaceId, {
        name: name.trim(),
        targetType,
        targetId: targetType === 'team' || targetType === 'channel' ? targetId || null : null,
        distributionMode,
        queuePriority,
        respectPresence,
        respectCapacity,
        fairAssignWindowMinutes: fairAssignWindowMinutes ? Number(fairAssignWindowMinutes) : null,
        fairAssignCap: fairAssignCap ? Number(fairAssignCap) : null,
        enabled: true
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['assignment-policies', workspaceId] })
      toast.success(t`Assignment policy saved`, name.trim())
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

  const deleteMutation = useMutation({
    mutationFn: (policyId: string) => deleteAssignmentPolicy(workspaceId, policyId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['assignment-policies', workspaceId] })
      toast.success(t`Assignment policy deleted`)
    }
  })

  const policies = policiesQuery.data?.policies ?? []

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
      <Card>
        <CardHeader>
          <CardTitle>
            <Trans>Create Assignment Policy v2</Trans>
          </CardTitle>
          <CardDescription>
            <Trans>
              Transactionally allocate conversations respecting online presence, max concurrent
              chats, and fair-assign caps.
            </Trans>
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (!name.trim()) return
              createMutation.mutate()
            }}
            className="space-y-3 text-xs"
          >
            <div className="space-y-1">
              <Label>
                <Trans>Policy Name</Trans>
              </Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} required />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>
                  <Trans comment="Input label for assignment policy scope (workspace or team)">
                    Scope
                  </Trans>
                </Label>
                <Select
                  value={targetType}
                  onChange={(e) => setTargetType(e.target.value as AssignmentTargetType)}
                >
                  {ASSIGNMENT_TARGET_TYPE_VALUES.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </Select>
              </div>
              {targetType === 'team' ? (
                <div className="space-y-1">
                  <Label>
                    <Trans comment="Select label for the target routing team">Team</Trans>
                  </Label>
                  <Select value={targetId} onChange={(e) => setTargetId(e.target.value)}>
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
                  <Label>
                    <Trans>Channel</Trans>
                  </Label>
                  <Select value={targetId} onChange={(e) => setTargetId(e.target.value)}>
                    <option value="">{t`Any channel`}</option>
                    {(channelsQuery.data?.connections ?? []).map((conn) => (
                      <option key={conn.id} value={conn.id}>
                        {conn.name} ({conn.provider})
                      </option>
                    ))}
                  </Select>
                </div>
              ) : null}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>
                  <Trans>Distribution Mode</Trans>
                </Label>
                <Select
                  value={distributionMode}
                  onChange={(e) =>
                    setDistributionMode(e.target.value as AssignmentDistributionMode)
                  }
                >
                  {ASSIGNMENT_DISTRIBUTION_MODE_VALUES.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1">
                <Label>
                  <Trans>Queue Priority</Trans>
                </Label>
                <Select
                  value={queuePriority}
                  onChange={(e) => setQueuePriority(e.target.value as AssignmentQueuePriority)}
                >
                  {ASSIGNMENT_QUEUE_PRIORITY_VALUES.map((q) => (
                    <option key={q} value={q}>
                      {q}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>
                  <Trans>Fair-Assign Window (min)</Trans>
                </Label>
                <Input
                  type="number"
                  min={1}
                  placeholder={t({
                    message: 'Optional',
                    comment: 'Placeholder for optional fair-assign window input'
                  })}
                  value={fairAssignWindowMinutes}
                  onChange={(e) => setFairAssignWindowMinutes(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>
                  <Trans>Fair-Assign Cap</Trans>
                </Label>
                <Input
                  type="number"
                  min={1}
                  placeholder={t({
                    message: 'Optional',
                    comment: 'Placeholder for optional fair-assign cap input'
                  })}
                  value={fairAssignCap}
                  onChange={(e) => setFairAssignCap(e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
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

            <Button type="submit" disabled={createMutation.isPending}>
              <Plus className="h-3.5 w-3.5" />
              <Trans>Save Policy</Trans>
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <Trans>Active Assignment Policies</Trans>
          </CardTitle>
          <CardDescription>
            <Trans>Evaluated automatically on team or queue assignment.</Trans>
          </CardDescription>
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
                const presenceState = p.respectPresence
                  ? t({ message: 'on', comment: 'Boolean setting state label' })
                  : t({ message: 'off', comment: 'Boolean setting state label' })
                const capacityState = p.respectCapacity
                  ? t({ message: 'on', comment: 'Boolean setting state label' })
                  : t({ message: 'off', comment: 'Boolean setting state label' })
                return (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-border/80 bg-background/60 px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-foreground">{p.name}</span>
                        <Badge pill tone={p.enabled ? 'success' : 'neutral'}>
                          {p.distributionMode}
                        </Badge>
                      </div>
                      <p className="type-micro text-subtle-foreground">
                        <Trans>
                          Scope: {p.targetType} · Presence: {presenceState} · Capacity:{' '}
                          {capacityState}
                        </Trans>
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      aria-label={t({
                        message: `Delete policy ${p.name}`,
                        comment: 'Aria label for button that deletes an assignment policy'
                      })}
                      onClick={() => deleteMutation.mutate(p.id)}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-destructive" />
                    </Button>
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

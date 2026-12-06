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
import { Select } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { deleteAssignmentPolicy, fetchAssignmentPolicies, upsertAssignmentPolicy } from '@/lib/api'
import { useWorkspace } from '@/lib/workspace-context'
import { toast } from '@/stores/toast-store'

export function AssignmentPoliciesTab({ workspaceId }: { workspaceId: string }) {
  const queryClient = useQueryClient()
  const { teams } = useWorkspace()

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
    enabled: Boolean(workspaceId)
  })

  const createMutation = useMutation({
    mutationFn: () =>
      upsertAssignmentPolicy(workspaceId, {
        name: name.trim(),
        targetType,
        targetId: targetType === 'team' ? targetId || null : null,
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
      toast.success('Assignment policy saved', name.trim())
    },
    onError: (err) => {
      toast.error('Failed to save policy', err instanceof Error ? err.message : 'Error')
    }
  })

  const deleteMutation = useMutation({
    mutationFn: (policyId: string) => deleteAssignmentPolicy(workspaceId, policyId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['assignment-policies', workspaceId] })
      toast.success('Assignment policy deleted')
    }
  })

  const policies = policiesQuery.data?.policies ?? []

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Create Assignment Policy v2</CardTitle>
          <CardDescription>
            Transactionally allocate conversations respecting online presence, max concurrent chats,
            and fair-assign caps.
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
              <Label>Policy Name</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} required />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>Scope</Label>
                <Select
                  value={targetType}
                  onChange={(e) => setTargetType(e.target.value as AssignmentTargetType)}
                >
                  {ASSIGNMENT_TARGET_TYPE_VALUES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </Select>
              </div>
              {targetType === 'team' ? (
                <div className="space-y-1">
                  <Label>Team</Label>
                  <Select value={targetId} onChange={(e) => setTargetId(e.target.value)}>
                    <option value="">Any team</option>
                    {teams.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </Select>
                </div>
              ) : null}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>Distribution Mode</Label>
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
                <Label>Queue Priority</Label>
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
                <Label>Fair-Assign Window (min)</Label>
                <Input
                  type="number"
                  min={1}
                  placeholder="Optional"
                  value={fairAssignWindowMinutes}
                  onChange={(e) => setFairAssignWindowMinutes(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>Fair-Assign Cap</Label>
                <Input
                  type="number"
                  min={1}
                  placeholder="Optional"
                  value={fairAssignCap}
                  onChange={(e) => setFairAssignCap(e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="flex items-center justify-between rounded-lg border border-border/80 bg-background/60 px-3 py-2">
                <label htmlFor="policy-respect-presence" className="cursor-pointer">
                  Respect online presence
                </label>
                <Switch
                  id="policy-respect-presence"
                  checked={respectPresence}
                  onCheckedChange={setRespectPresence}
                />
              </div>
              <div className="flex items-center justify-between rounded-lg border border-border/80 bg-background/60 px-3 py-2">
                <label htmlFor="policy-respect-capacity" className="cursor-pointer">
                  Respect max concurrent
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
              Save Policy
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Active Assignment Policies</CardTitle>
          <CardDescription>Evaluated automatically on team or queue assignment.</CardDescription>
        </CardHeader>
        <CardContent>
          {policies.length === 0 ? (
            <EmptyState
              icon={<Users className="h-4 w-4" />}
              title="No assignment policies yet"
              description="Create a round-robin or balanced capacity policy on the left."
            />
          ) : (
            <div className="space-y-2.5">
              {policies.map((p) => (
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
                      Scope: {p.targetType} · Presence: {p.respectPresence ? 'on' : 'off'} ·
                      Capacity: {p.respectCapacity ? 'on' : 'off'}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => deleteMutation.mutate(p.id)}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-destructive" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

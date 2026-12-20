import { zodResolver } from '@hookform/resolvers/zod'
import { Plural, Trans, useLingui } from '@lingui/react/macro'
import {
  type CreateTeamInput,
  hasMinimumRole,
  TEAM_ROUTING_MODE_VALUES,
  type TeamSummary,
  type WorkspaceRole
} from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Users } from 'lucide-react'
import { useMemo } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { MembersInvitationsPanel } from '@/components/settings/members-invitations-panel'
import { TeamRow } from '@/components/settings/teams/team-row'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { PageContent, PageHeader, PageShell } from '@/components/ui/page-shell'
import { Select } from '@/components/ui/select'
import { createTeam, fetchWorkspaceMembers } from '@/lib/api'
import { useWorkspaceEntitlements } from '@/lib/use-entitlements'
import { toast } from '@/stores/toast-store'

const teamFormSchema = z.object({
  name: z.string().trim().min(2).max(64),
  routingMode: z.enum(TEAM_ROUTING_MODE_VALUES)
})

type TeamFormValues = z.infer<typeof teamFormSchema>

export function TeamsPanel({
  workspaceId,
  currentRole,
  teams
}: {
  workspaceId: string | null
  currentRole: WorkspaceRole | null
  teams: TeamSummary[]
}) {
  const { t } = useLingui()
  const queryClient = useQueryClient()
  const { hasFeature } = useWorkspaceEntitlements(workspaceId)
  const canTeamRouting = hasFeature('teamRouting')
  const isAdmin = currentRole ? hasMinimumRole({ role: currentRole, required: 'admin' }) : false
  const schema = useMemo(
    () =>
      z.object({
        name: z.string().trim().min(2, t`Team name must be at least 2 characters`).max(64),
        routingMode: z.enum(TEAM_ROUTING_MODE_VALUES)
      }),
    [t]
  )
  const teamForm = useForm<TeamFormValues>({
    resolver: zodResolver(schema),
    defaultValues: { name: '', routingMode: 'manual' }
  })

  const membersQuery = useQuery({
    queryKey: ['workspace-members', workspaceId],
    queryFn: () => fetchWorkspaceMembers(workspaceId ?? ''),
    enabled: Boolean(workspaceId)
  })

  const createTeamMutation = useMutation({
    mutationFn: (data: CreateTeamInput) => createTeam({ workspaceId: workspaceId ?? '', data }),
    onSuccess: async (_data, variables) => {
      toast.success(t`Team created`, variables.name)
      teamForm.reset({ name: '', routingMode: 'manual' })
      await queryClient.invalidateQueries({ queryKey: ['teams', workspaceId] })
    },
    onError: (err) => toast.error(t`Failed to create team`, err.message)
  })

  const members = membersQuery.data?.members ?? []

  return (
    <PageShell>
      <PageHeader
        title={t`Teams & Members`}
        description={t`Organize agents into routing queues, manage workspace roles, and invite teammates.`}
        badge={
          <Badge pill>
            <Plural
              value={teams.length}
              one="# Team"
              other="# Teams"
              comment="Badge showing number of routing teams"
            />
          </Badge>
        }
      />

      <PageContent maxWidth="md">
        <Card>
          <CardHeader>
            <CardTitle>
              <Trans>Routing Teams</Trans>
            </CardTitle>
            <CardDescription>
              <Trans>Organize agents into specialized support and engineering queues.</Trans>
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {isAdmin ? (
              <form
                onSubmit={teamForm.handleSubmit((values) => createTeamMutation.mutate(values))}
                className="flex flex-wrap gap-2"
              >
                <Input
                  placeholder={t`Create team (e.g. Tier-2 Engineering)`}
                  className="min-w-52 flex-1"
                  {...teamForm.register('name')}
                />
                <div className="w-36">
                  <Select aria-label={t`Routing mode`} {...teamForm.register('routingMode')}>
                    {TEAM_ROUTING_MODE_VALUES.map((mode) => {
                      const locked = !canTeamRouting && mode !== 'manual'
                      return (
                        <option key={mode} value={mode} disabled={locked}>
                          {locked ? `${mode} (Scale+)` : mode}
                        </option>
                      )
                    })}
                  </Select>
                </div>
                <Button
                  type="submit"
                  size="md"
                  disabled={!workspaceId || createTeamMutation.isPending}
                >
                  <Plus className="h-3.5 w-3.5" />
                  <Trans>Add Team</Trans>
                </Button>
              </form>
            ) : null}

            {teamForm.formState.errors.name ? (
              <p className="text-xs text-destructive">{teamForm.formState.errors.name.message}</p>
            ) : null}
            {createTeamMutation.error ? (
              <p className="text-xs text-destructive">{createTeamMutation.error.message}</p>
            ) : null}

            {teams.length > 0 && workspaceId ? (
              <div className="divide-y divide-border/70 rounded-xl border border-border/80 bg-background/60">
                {teams.map((team) => (
                  <TeamRow
                    key={team.id}
                    workspaceId={workspaceId}
                    team={team}
                    members={members}
                    isAdmin={isAdmin}
                  />
                ))}
              </div>
            ) : (
              <EmptyState
                icon={<Users className="h-4 w-4" />}
                title={t`No routing teams yet`}
                description={
                  isAdmin
                    ? t`Create your first support or engineering team above.`
                    : t`No routing teams have been configured yet.`
                }
              />
            )}
          </CardContent>
        </Card>

        <MembersInvitationsPanel workspaceId={workspaceId} currentRole={currentRole} />
      </PageContent>
    </PageShell>
  )
}

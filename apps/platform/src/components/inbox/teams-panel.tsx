import { zodResolver } from '@hookform/resolvers/zod'
import {
  type CreateTeamInput,
  TEAM_ROUTING_MODE_VALUES,
  type TeamSummary,
  type WorkspaceRole
} from '@subiza/shared'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { MembersInvitationsPanel } from '@/components/settings/members-invitations-panel'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { createTeam } from '@/lib/api'

const teamFormSchema = z.object({
  name: z.string().trim().min(2, 'Team name must be at least 2 characters').max(64),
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
  const queryClient = useQueryClient()
  const teamForm = useForm<TeamFormValues>({
    resolver: zodResolver(teamFormSchema),
    defaultValues: { name: '', routingMode: 'manual' }
  })

  const createTeamMutation = useMutation({
    mutationFn: (data: CreateTeamInput) => createTeam({ workspaceId: workspaceId ?? '', data }),
    onSuccess: async () => {
      teamForm.reset({ name: '', routingMode: 'manual' })
      await queryClient.invalidateQueries({ queryKey: ['teams', workspaceId] })
    }
  })

  return (
    <main className="flex-1 overflow-y-auto p-6">
      <div className="mx-auto max-w-2xl space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold tracking-tight">Workspace Teams</h2>
            <p className="text-xs text-muted-foreground">
              Teams are stored in an RLS-protected table scoped by transaction-local{' '}
              <code className="font-mono">app.workspace_id</code>.
            </p>
          </div>
          <Badge tone="success">Postgres RLS Enforced</Badge>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Routing Teams</CardTitle>
            <CardDescription>Organize agents into support and engineering queues.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form
              onSubmit={teamForm.handleSubmit((values) => createTeamMutation.mutate(values))}
              className="flex gap-2"
            >
              <Input
                placeholder="Create team (e.g. Tier-2 Engineering)"
                {...teamForm.register('name')}
              />
              <Button
                type="submit"
                size="md"
                disabled={!workspaceId || createTeamMutation.isPending}
              >
                <Plus className="h-3.5 w-3.5" />
                Add Team
              </Button>
            </form>

            {createTeamMutation.error ? (
              <p className="text-xs text-destructive">{createTeamMutation.error.message}</p>
            ) : null}

            <div className="divide-y divide-border rounded-md border border-border">
              {teams.length > 0 ? (
                teams.map((team) => (
                  <div key={team.id} className="flex items-center justify-between px-3 py-2.5">
                    <div>
                      <p className="text-xs font-medium">{team.name}</p>
                      <p className="font-mono type-caption text-subtle-foreground">{team.id}</p>
                    </div>
                    <Badge>{team.routingMode}</Badge>
                  </div>
                ))
              ) : (
                <p className="px-3 py-4 text-center text-xs text-subtle-foreground">
                  No teams yet. Create your first support or engineering team above.
                </p>
              )}
            </div>
          </CardContent>
        </Card>

        <MembersInvitationsPanel workspaceId={workspaceId} currentRole={currentRole} />
      </div>
    </main>
  )
}

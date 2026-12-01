import { zodResolver } from '@hookform/resolvers/zod'
import { type CreateTeamInput, TEAM_ROUTING_MODE_VALUES } from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Inbox, LogOut, Moon, Plus, Shield, Sun, Users } from 'lucide-react'
import { useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { createTeam, fetchTeams, fetchWorkspaces } from '@/lib/api'
import { authClient } from '@/lib/auth-client'
import { useUiStore } from '@/stores/ui-store'

const teamFormSchema = z.object({
  name: z.string().trim().min(2, 'Team name must be at least 2 characters').max(64),
  routingMode: z.enum(TEAM_ROUTING_MODE_VALUES)
})

type TeamFormValues = z.infer<typeof teamFormSchema>

export function AppShell({
  userEmail,
  userName,
  onSignedOut
}: {
  userEmail: string
  userName: string
  onSignedOut: () => void
}) {
  const queryClient = useQueryClient()
  const { theme, toggleTheme, activeWorkspaceId, setActiveWorkspaceId } = useUiStore()

  const workspacesQuery = useQuery({
    queryKey: ['workspaces'],
    queryFn: fetchWorkspaces
  })

  const workspaces = workspacesQuery.data?.workspaces ?? []
  const currentWorkspace =
    workspaces.find((ws) => ws.id === activeWorkspaceId) ?? workspaces[0] ?? null

  useEffect(() => {
    if (currentWorkspace && currentWorkspace.id !== activeWorkspaceId) {
      setActiveWorkspaceId(currentWorkspace.id)
    }
  }, [currentWorkspace, activeWorkspaceId, setActiveWorkspaceId])

  const teamsQuery = useQuery({
    queryKey: ['teams', currentWorkspace?.id],
    queryFn: () => fetchTeams(currentWorkspace?.id ?? ''),
    enabled: Boolean(currentWorkspace?.id)
  })

  const teamForm = useForm<TeamFormValues>({
    resolver: zodResolver(teamFormSchema),
    defaultValues: { name: '', routingMode: 'manual' }
  })

  const createTeamMutation = useMutation({
    mutationFn: (data: CreateTeamInput) =>
      createTeam({ workspaceId: currentWorkspace?.id ?? '', data }),
    onSuccess: async () => {
      teamForm.reset({ name: '', routingMode: 'manual' })
      await queryClient.invalidateQueries({ queryKey: ['teams', currentWorkspace?.id] })
    }
  })

  async function handleSignOut() {
    await authClient.signOut()
    onSignedOut()
  }

  return (
    <div className="flex h-screen w-full overflow-hidden bg-bg-canvas text-text-primary">
      {/* Left Precision Navigation Rail */}
      <aside className="flex w-60 shrink-0 flex-col border-r border-border-hairline bg-bg-surface">
        <div className="flex h-12 items-center justify-between border-b border-border-hairline px-3">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-sm bg-accent-primary" />
            <span className="text-sm font-semibold tracking-tight">Subiza</span>
            <Badge tone="accent">M0</Badge>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={toggleTheme}
            aria-label="Toggle color theme"
            className="h-7 w-7 p-0"
          >
            {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </Button>
        </div>

        <div className="border-b border-border-hairline p-3">
          <p className="text-[11px] font-medium uppercase tracking-wider text-text-muted">
            Workspace
          </p>
          {currentWorkspace ? (
            <div className="mt-1.5 flex items-center justify-between rounded-md border border-border-hairline bg-bg-elevated px-2.5 py-1.5">
              <div className="min-w-0">
                <p className="truncate text-xs font-medium">{currentWorkspace.name}</p>
                <p className="truncate font-mono text-[10px] text-text-muted">
                  {currentWorkspace.id}
                </p>
              </div>
              <Badge>{currentWorkspace.role}</Badge>
            </div>
          ) : (
            <p className="mt-1 text-xs text-text-muted">Loading workspace...</p>
          )}
        </div>

        <nav className="flex-1 space-y-1 p-2">
          <div className="flex items-center gap-2 rounded-md bg-bg-elevated px-2.5 py-1.5 text-xs font-medium text-text-primary">
            <Inbox className="h-3.5 w-3.5 text-accent-primary" />
            <span>Inbox & Queues</span>
            <Badge className="ml-auto">M1</Badge>
          </div>
          <div className="flex items-center gap-2 rounded-md px-2.5 py-1.5 text-xs text-text-secondary">
            <Users className="h-3.5 w-3.5" />
            <span>Teams ({teamsQuery.data?.teams.length ?? 0})</span>
          </div>
          <div className="flex items-center gap-2 rounded-md px-2.5 py-1.5 text-xs text-text-secondary">
            <Shield className="h-3.5 w-3.5" />
            <span>RLS Isolation Active</span>
          </div>
        </nav>

        <div className="flex items-center justify-between border-t border-border-hairline p-3">
          <div className="min-w-0">
            <p className="truncate text-xs font-medium">{userName}</p>
            <p className="truncate text-[11px] text-text-muted">{userEmail}</p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={handleSignOut}
            aria-label="Sign out"
            className="h-7 w-7 p-0"
          >
            <LogOut className="h-3.5 w-3.5" />
          </Button>
        </div>
      </aside>

      {/* Center Conversation List Placeholder (M1 Target) */}
      <section className="hidden w-80 shrink-0 flex-col border-r border-border-hairline bg-bg-canvas md:flex">
        <header className="flex h-12 items-center justify-between border-b border-border-hairline px-4">
          <span className="text-xs font-semibold">Queue</span>
          <span className="font-mono text-[11px] text-text-muted">0 open</span>
        </header>
        <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
          <Inbox className="mb-2 h-6 w-6 text-text-muted" />
          <p className="text-xs font-medium text-text-secondary">Realtime Inbox arrives in M1</p>
          <p className="mt-1 text-[11px] text-text-muted">
            WebSockets, timeline events, and the &lt;15 KB widget connect here next.
          </p>
        </div>
      </section>

      {/* Right Workspace Foundation & Teams Verification Pane */}
      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-2xl space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold tracking-tight">Workspace Foundation</h2>
              <p className="text-xs text-text-secondary">
                Milestone M0 active — Better Auth sessions + PostgreSQL RLS + AES-256-GCM.
              </p>
            </div>
            <Badge tone="success">Postgres RLS Enforced</Badge>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Routing Teams</CardTitle>
              <CardDescription>
                Teams are stored in an RLS-protected table scoped by transaction-local{' '}
                <code className="font-mono">app.workspace_id</code>.
              </CardDescription>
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
                  disabled={!currentWorkspace || createTeamMutation.isPending}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Team
                </Button>
              </form>

              {createTeamMutation.error && (
                <p className="text-xs text-rose-400">{createTeamMutation.error.message}</p>
              )}

              <div className="divide-y divide-border-hairline rounded-md border border-border-hairline">
                {teamsQuery.data?.teams.length ? (
                  teamsQuery.data.teams.map((team) => (
                    <div key={team.id} className="flex items-center justify-between px-3 py-2.5">
                      <div>
                        <p className="text-xs font-medium">{team.name}</p>
                        <p className="font-mono text-[11px] text-text-muted">{team.id}</p>
                      </div>
                      <Badge>{team.routingMode}</Badge>
                    </div>
                  ))
                ) : (
                  <p className="px-3 py-4 text-center text-xs text-text-muted">
                    No teams yet. Create your first support or engineering team above.
                  </p>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      </main>
    </div>
  )
}

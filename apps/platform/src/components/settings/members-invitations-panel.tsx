import { zodResolver } from '@hookform/resolvers/zod'
import {
  type CreateInvitationInput,
  hasMinimumRole,
  INVITABLE_ROLE_VALUES,
  invitationFormSchema,
  type WorkspaceRole
} from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { MailPlus, Trash2 } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { Avatar } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import {
  createWorkspaceInvitation,
  fetchWorkspaceInvitations,
  fetchWorkspaceMembers,
  revokeWorkspaceInvitation
} from '@/lib/api'
import { toast } from '@/stores/toast-store'

export interface MembersInvitationsPanelProps {
  workspaceId: string | null
  currentRole: WorkspaceRole | null
}

export function MembersInvitationsPanel({
  workspaceId,
  currentRole
}: MembersInvitationsPanelProps) {
  const queryClient = useQueryClient()
  const isAdmin = currentRole ? hasMinimumRole({ role: currentRole, required: 'admin' }) : false

  const membersQuery = useQuery({
    queryKey: ['workspace-members', workspaceId],
    queryFn: () => fetchWorkspaceMembers(workspaceId ?? ''),
    enabled: Boolean(workspaceId)
  })

  const invitationsQuery = useQuery({
    queryKey: ['workspace-invitations', workspaceId],
    queryFn: () => fetchWorkspaceInvitations(workspaceId ?? ''),
    enabled: Boolean(workspaceId && isAdmin)
  })

  const inviteForm = useForm<CreateInvitationInput>({
    resolver: zodResolver(invitationFormSchema),
    defaultValues: { email: '', role: 'agent' }
  })

  const createMutation = useMutation({
    mutationFn: (data: CreateInvitationInput) =>
      createWorkspaceInvitation({ workspaceId: workspaceId ?? '', data }),
    onSuccess: async (_data, variables) => {
      toast.success('Invitation sent', variables.email)
      inviteForm.reset({ email: '', role: 'agent' })
      await queryClient.invalidateQueries({ queryKey: ['workspace-invitations', workspaceId] })
    },
    onError: (err) => toast.error('Invitation failed', err.message)
  })

  const revokeMutation = useMutation({
    mutationFn: (invitationId: string) =>
      revokeWorkspaceInvitation({ workspaceId: workspaceId ?? '', invitationId }),
    onSuccess: async () => {
      toast.info('Invitation revoked')
      await queryClient.invalidateQueries({ queryKey: ['workspace-invitations', workspaceId] })
    }
  })

  const members = membersQuery.data?.members ?? []
  const invitations = invitationsQuery.data?.invitations ?? []

  return (
    <Card>
      <CardHeader>
        <CardTitle>Members &amp; Invitations</CardTitle>
        <CardDescription>
          Manage people in this workspace and send role-scoped email invitations.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {isAdmin && (
          <form
            onSubmit={inviteForm.handleSubmit((values) => createMutation.mutate(values))}
            className="flex flex-wrap gap-2"
          >
            <Input
              type="email"
              placeholder="Invite teammate by email (e.g. grace@acme.dev)"
              className="min-w-52 flex-1"
              {...inviteForm.register('email')}
            />
            <div className="w-28">
              <Select aria-label="Invite role" {...inviteForm.register('role')}>
                {INVITABLE_ROLE_VALUES.map((role) => (
                  <option key={role} value={role}>
                    {role}
                  </option>
                ))}
              </Select>
            </div>
            <Button type="submit" size="md" disabled={!workspaceId || createMutation.isPending}>
              <MailPlus className="h-3.5 w-3.5" />
              {createMutation.isPending ? 'Sending...' : 'Invite'}
            </Button>
          </form>
        )}

        {inviteForm.formState.errors.email && (
          <p className="text-xs text-destructive">{inviteForm.formState.errors.email.message}</p>
        )}
        {createMutation.error && (
          <p className="text-xs text-destructive">{createMutation.error.message}</p>
        )}

        <div className="divide-y divide-border/70 rounded-xl border border-border/80 bg-background/60">
          {members.map((member) => (
            <div key={member.userId} className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="flex min-w-0 items-center gap-3">
                <Avatar name={member.name} size="sm" />
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-foreground">{member.name}</p>
                  <p className="truncate text-xs text-subtle-foreground">{member.email}</p>
                </div>
              </div>
              <Badge pill tone={member.role === 'owner' ? 'accent' : 'neutral'}>
                {member.role}
              </Badge>
            </div>
          ))}
        </div>

        {isAdmin && invitations.length > 0 && (
          <div className="space-y-2 pt-1">
            <p className="type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
              Invitations
            </p>
            <div className="divide-y divide-border/70 rounded-xl border border-border/80 bg-background/60">
              {invitations.map((invite) => (
                <div
                  key={invite.id}
                  className="flex items-center justify-between gap-2 px-4 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-foreground">{invite.email}</p>
                    <p className="type-micro text-subtle-foreground">
                      Expires {new Date(invite.expiresAt).toLocaleDateString()}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge pill tone={invite.status === 'pending' ? 'accent' : 'neutral'}>
                      {invite.role} · {invite.status}
                    </Badge>
                    {invite.status === 'pending' && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-subtle-foreground hover:text-destructive"
                        aria-label={`Revoke invitation for ${invite.email}`}
                        disabled={revokeMutation.isPending}
                        onClick={() => revokeMutation.mutate(invite.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

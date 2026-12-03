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
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import {
  createWorkspaceInvitation,
  fetchWorkspaceInvitations,
  fetchWorkspaceMembers,
  revokeWorkspaceInvitation
} from '@/lib/api'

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
    onSuccess: async () => {
      inviteForm.reset({ email: '', role: 'agent' })
      await queryClient.invalidateQueries({ queryKey: ['workspace-invitations', workspaceId] })
    }
  })

  const revokeMutation = useMutation({
    mutationFn: (invitationId: string) =>
      revokeWorkspaceInvitation({ workspaceId: workspaceId ?? '', invitationId }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['workspace-invitations', workspaceId] })
    }
  })

  const members = membersQuery.data?.members ?? []
  const invitations = invitationsQuery.data?.invitations ?? []

  return (
    <Card>
      <CardHeader>
        <CardTitle>Members & Invitations</CardTitle>
        <CardDescription>
          Manage people in this workspace and send email invitations.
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
            <select
              aria-label="Invite role"
              className="h-9 rounded-md border border-border bg-input px-2.5 text-xs text-foreground"
              {...inviteForm.register('role')}
            >
              {INVITABLE_ROLE_VALUES.map((role) => (
                <option key={role} value={role}>
                  {role}
                </option>
              ))}
            </select>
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

        <div className="divide-y divide-border rounded-md border border-border">
          {members.map((member) => (
            <div key={member.userId} className="flex items-center justify-between px-3 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-xs font-medium">{member.name}</p>
                <p className="truncate text-xs text-subtle-foreground">{member.email}</p>
              </div>
              <Badge>{member.role}</Badge>
            </div>
          ))}
        </div>

        {isAdmin && invitations.length > 0 && (
          <div className="space-y-2">
            <p className="type-caption font-medium uppercase tracking-wider text-subtle-foreground">
              Invitations
            </p>
            <div className="divide-y divide-border rounded-md border border-border">
              {invitations.map((invite) => (
                <div key={invite.id} className="flex items-center justify-between gap-2 px-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium">{invite.email}</p>
                    <p className="type-micro text-subtle-foreground">
                      Expires {new Date(invite.expiresAt).toLocaleDateString()}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone={invite.status === 'pending' ? 'accent' : 'neutral'}>
                      {invite.role} · {invite.status}
                    </Badge>
                    {invite.status === 'pending' && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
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

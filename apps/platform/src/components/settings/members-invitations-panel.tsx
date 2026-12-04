import { zodResolver } from '@hookform/resolvers/zod'
import {
  type CreateInvitationInput,
  hasMinimumRole,
  INVITABLE_ROLE_VALUES,
  invitationFormSchema,
  safeParsePublicId,
  WORKSPACE_ROLE_VALUES,
  type WorkspaceMemberSummaryDto,
  type WorkspaceRole
} from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { MailPlus, RefreshCw, Trash2, UserMinus } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Avatar } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ConfirmDialog } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import {
  createWorkspaceInvitation,
  fetchWorkspaceInvitations,
  fetchWorkspaceMembers,
  removeWorkspaceMember,
  resendWorkspaceInvitation,
  revokeWorkspaceInvitation,
  updateWorkspaceMember
} from '@/lib/api'
import { useAppAuth } from '@/lib/app-auth-context'
import { toast } from '@/stores/toast-store'

const CONCURRENT_CHAT_OPTIONS = [1, 3, 5, 10, 15, 25, 50]

export interface MembersInvitationsPanelProps {
  workspaceId: string | null
  currentRole: WorkspaceRole | null
}

export function MembersInvitationsPanel({
  workspaceId,
  currentRole
}: MembersInvitationsPanelProps) {
  const queryClient = useQueryClient()
  const { userId: currentUserId } = useAppAuth()
  const isAdmin = currentRole ? hasMinimumRole({ role: currentRole, required: 'admin' }) : false
  const isOwner = currentRole === 'owner'
  const [removeTarget, setRemoveTarget] = useState<{
    member: WorkspaceMemberSummaryDto
    isSelf: boolean
  } | null>(null)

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

  const resendMutation = useMutation({
    mutationFn: (invitationId: string) =>
      resendWorkspaceInvitation({ workspaceId: workspaceId ?? '', invitationId }),
    onSuccess: async (_data) => {
      toast.success('Invitation resent')
      await queryClient.invalidateQueries({ queryKey: ['workspace-invitations', workspaceId] })
    },
    onError: (err) => toast.error('Failed to resend invitation', err.message)
  })

  const revokeMutation = useMutation({
    mutationFn: (invitationId: string) =>
      revokeWorkspaceInvitation({ workspaceId: workspaceId ?? '', invitationId }),
    onSuccess: async () => {
      toast.info('Invitation revoked')
      await queryClient.invalidateQueries({ queryKey: ['workspace-invitations', workspaceId] })
    },
    onError: (err) => toast.error('Failed to revoke invitation', err.message)
  })

  const updateMemberMutation = useMutation({
    mutationFn: (input: {
      memberUserId: string
      role?: WorkspaceRole
      maxConcurrentChats?: number
    }) =>
      updateWorkspaceMember({
        workspaceId: workspaceId ?? '',
        memberUserId: input.memberUserId,
        data: {
          ...(input.role !== undefined ? { role: input.role } : {}),
          ...(input.maxConcurrentChats !== undefined
            ? { maxConcurrentChats: input.maxConcurrentChats }
            : {})
        }
      }),
    onSuccess: async () => {
      toast.success('Member updated')
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['workspace-members', workspaceId] }),
        queryClient.invalidateQueries({ queryKey: ['workspaces'] }),
        queryClient.invalidateQueries({ queryKey: ['workspace-detail', workspaceId] })
      ])
    },
    onError: (err) => toast.error('Failed to update member', err.message)
  })

  const removeMemberMutation = useMutation({
    mutationFn: (memberUserId: string) =>
      removeWorkspaceMember({ workspaceId: workspaceId ?? '', memberUserId }),
    onSuccess: async (_data, memberUserId) => {
      const normalizedTarget = safeParsePublicId('user', memberUserId) ?? memberUserId
      const isSelf = normalizedTarget === currentUserId.toLowerCase()
      toast.info(isSelf ? 'Left workspace' : 'Member removed')
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['workspace-members', workspaceId] }),
        queryClient.invalidateQueries({ queryKey: ['teams', workspaceId] }),
        queryClient.invalidateQueries({ queryKey: ['workspaces'] }),
        queryClient.invalidateQueries({ queryKey: ['workspace-detail', workspaceId] })
      ])
    },
    onError: (err) => toast.error('Failed to remove member', err.message)
  })

  const members = membersQuery.data?.members ?? []
  const invitations = invitationsQuery.data?.invitations ?? []
  const ownerCount = members.filter((m) => m.role === 'owner').length
  const normalizedCurrentUserId = currentUserId.toLowerCase()

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle>Members &amp; Invitations</CardTitle>
            <CardDescription>
              Manage people, roles, chat concurrency limits, and role-scoped email invitations.
            </CardDescription>
          </div>
          <Badge pill>{members.length} Members</Badge>
        </div>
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
          {members.map((member) => {
            // Normalize usr_<uuid> public ID against Better Auth's raw UUID session ID.
            const rawMemberId = safeParsePublicId('user', member.userId) ?? member.userId
            const isSelf = rawMemberId.toLowerCase() === normalizedCurrentUserId
            const isLastOwner = member.role === 'owner' && ownerCount <= 1
            const canEditRole = isAdmin && (isOwner || member.role !== 'owner') && !isLastOwner
            const canRemove =
              (isSelf || (isAdmin && (isOwner || member.role !== 'owner'))) && !isLastOwner
            const selectableRoles = isOwner
              ? WORKSPACE_ROLE_VALUES
              : WORKSPACE_ROLE_VALUES.filter((role) => role !== 'owner')
            const chatCapOptions = CONCURRENT_CHAT_OPTIONS.includes(member.maxConcurrentChats)
              ? CONCURRENT_CHAT_OPTIONS
              : [...CONCURRENT_CHAT_OPTIONS, member.maxConcurrentChats].sort((a, b) => a - b)

            return (
              <div
                key={member.userId}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <Avatar name={member.name} size="sm" status={member.presenceStatus} />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <p className="truncate text-xs font-semibold text-foreground">
                        {member.name}
                      </p>
                      {isSelf ? <Badge pill>You</Badge> : null}
                    </div>
                    <p className="truncate text-xs text-subtle-foreground">{member.email}</p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {isAdmin ? (
                    <div className="w-24" title="Max concurrent chats">
                      <Select
                        aria-label={`Max concurrent chats for ${member.name}`}
                        value={String(member.maxConcurrentChats)}
                        disabled={updateMemberMutation.isPending}
                        onChange={(e) =>
                          updateMemberMutation.mutate({
                            memberUserId: member.userId,
                            maxConcurrentChats: Number(e.target.value)
                          })
                        }
                      >
                        {chatCapOptions.map((cap) => (
                          <option key={cap} value={String(cap)}>
                            {cap} chats
                          </option>
                        ))}
                      </Select>
                    </div>
                  ) : (
                    <span className="type-micro text-subtle-foreground">
                      {member.maxConcurrentChats} chats
                    </span>
                  )}

                  {canEditRole ? (
                    <div className="w-26">
                      <Select
                        aria-label={`Role for ${member.name}`}
                        value={member.role}
                        disabled={updateMemberMutation.isPending}
                        onChange={(e) =>
                          updateMemberMutation.mutate({
                            memberUserId: member.userId,
                            role: e.target.value as WorkspaceRole
                          })
                        }
                      >
                        {selectableRoles.map((role) => (
                          <option key={role} value={role}>
                            {role}
                          </option>
                        ))}
                      </Select>
                    </div>
                  ) : (
                    <Badge pill tone={member.role === 'owner' ? 'accent' : 'neutral'}>
                      {member.role}
                    </Badge>
                  )}

                  {canRemove ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-subtle-foreground hover:text-destructive"
                      aria-label={isSelf ? 'Leave workspace' : `Remove ${member.name}`}
                      title={isSelf ? 'Leave workspace' : `Remove ${member.name}`}
                      disabled={removeMemberMutation.isPending}
                      onClick={() => setRemoveTarget({ member, isSelf })}
                    >
                      {isSelf ? (
                        <UserMinus className="h-3.5 w-3.5" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                    </Button>
                  ) : null}
                </div>
              </div>
            )
          })}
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
                  <div className="flex items-center gap-1.5">
                    <Badge pill tone={invite.status === 'pending' ? 'accent' : 'neutral'}>
                      {invite.role} · {invite.status}
                    </Badge>
                    {invite.status === 'pending' && (
                      <>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-subtle-foreground hover:text-foreground"
                          aria-label={`Resend invitation for ${invite.email}`}
                          title="Resend invitation"
                          disabled={resendMutation.isPending}
                          onClick={() => resendMutation.mutate(invite.id)}
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-subtle-foreground hover:text-destructive"
                          aria-label={`Revoke invitation for ${invite.email}`}
                          title="Revoke invitation"
                          disabled={revokeMutation.isPending}
                          onClick={() => revokeMutation.mutate(invite.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <ConfirmDialog
          open={Boolean(removeTarget)}
          onClose={() => setRemoveTarget(null)}
          onConfirm={() => {
            if (!removeTarget) return
            removeMemberMutation.mutate(removeTarget.member.userId)
          }}
          title={
            removeTarget?.isSelf
              ? 'Leave this workspace?'
              : `Remove ${removeTarget?.member.name ?? 'member'}?`
          }
          description={
            removeTarget?.isSelf
              ? 'You will immediately lose access to this workspace unless re-invited by an admin.'
              : `${removeTarget?.member.email ?? 'This user'} will lose access to this workspace and be removed from all routing teams.`
          }
          confirmLabel={removeTarget?.isSelf ? 'Leave workspace' : 'Remove member'}
          tone="destructive"
          isPending={removeMemberMutation.isPending}
        />
      </CardContent>
    </Card>
  )
}

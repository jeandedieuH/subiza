import { zodResolver } from '@hookform/resolvers/zod'
import {
  type CreateInvitationInput,
  INVITABLE_ROLE_VALUES,
  type InvitationSummary,
  invitationFormSchema
} from '@subiza/shared'
import { useMutation } from '@tanstack/react-query'
import { ArrowRight, MailPlus } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { createWorkspaceInvitation } from '@/lib/api'

export interface InviteTeammatesStepProps {
  workspaceId: string
  workspaceName: string
  onDone: () => void
}

export function InviteTeammatesStep({
  workspaceId,
  workspaceName,
  onDone
}: InviteTeammatesStepProps) {
  const [sentInvites, setSentInvites] = useState<InvitationSummary[]>([])

  const form = useForm<CreateInvitationInput>({
    resolver: zodResolver(invitationFormSchema),
    defaultValues: { email: '', role: 'agent' }
  })

  const mutation = useMutation({
    mutationFn: (data: CreateInvitationInput) => createWorkspaceInvitation({ workspaceId, data }),
    onSuccess: ({ invitation }) => {
      setSentInvites((prev) => [invitation, ...prev])
      form.reset({ email: '', role: 'agent' })
    }
  })

  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">
        Invite teammates to <span className="font-medium text-foreground">{workspaceName}</span> or
        skip this step and add them later from Workspace Teams.
      </p>

      <form onSubmit={form.handleSubmit((values) => mutation.mutate(values))} className="space-y-3">
        <div className="space-y-1.5">
          <Label htmlFor="onboarding-invite-email">Teammate Email</Label>
          <div className="flex gap-2">
            <Input
              id="onboarding-invite-email"
              type="email"
              placeholder="teammate@acme.dev"
              {...form.register('email')}
            />
            <select
              aria-label="Invitation role"
              className="h-9 rounded-md border border-border bg-input px-2.5 text-xs text-foreground"
              {...form.register('role')}
            >
              {INVITABLE_ROLE_VALUES.map((role) => (
                <option key={role} value={role}>
                  {role}
                </option>
              ))}
            </select>
          </div>
          {form.formState.errors.email && (
            <p className="text-xs text-destructive">{form.formState.errors.email.message}</p>
          )}
        </div>

        {mutation.error && (
          <div className="rounded-md border border-destructive/30 bg-destructive-subtle px-3 py-2 text-xs text-destructive">
            {mutation.error.message}
          </div>
        )}

        <Button type="submit" variant="secondary" className="w-full" disabled={mutation.isPending}>
          <MailPlus className="h-4 w-4" />
          {mutation.isPending ? 'Sending invite...' : 'Send Invitation'}
        </Button>
      </form>

      {sentInvites.length > 0 && (
        <div className="divide-y divide-border rounded-md border border-border">
          {sentInvites.map((invite) => (
            <div key={invite.id} className="flex items-center justify-between px-3 py-2 text-xs">
              <span className="truncate font-medium">{invite.email}</span>
              <Badge tone="accent">{invite.role}</Badge>
            </div>
          ))}
        </div>
      )}

      <Button type="button" className="w-full" onClick={onDone}>
        {sentInvites.length > 0 ? 'Continue to Inbox' : 'Skip for now'}
        <ArrowRight className="h-4 w-4" />
      </Button>
    </div>
  )
}

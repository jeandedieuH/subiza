import { zodResolver } from '@hookform/resolvers/zod'
import type { MessageDescriptor } from '@lingui/core'
import { msg } from '@lingui/core/macro'
import { Trans, useLingui } from '@lingui/react/macro'
import {
  type CreateInvitationInput,
  INVITABLE_ROLE_VALUES,
  type InvitableRole,
  type InvitationSummary,
  invitationFormSchema
} from '@subiza/shared'
import { useMutation } from '@tanstack/react-query'
import { ArrowRight, Loader2, MailPlus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { AuthAlert } from '@/components/auth/auth-alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { createWorkspaceInvitation } from '@/lib/api'
import { toast } from '@/stores/toast-store'

const ROLE_LABELS: Record<InvitableRole, MessageDescriptor> = {
  admin: msg`Admin`,
  agent: msg`Agent`,
  viewer: msg`Viewer`
}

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
  const { t } = useLingui()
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
      const roleLabel = t(ROLE_LABELS[invitation.role])
      toast.success(t`Invitation sent to ${invitation.email}`, t`Invited as ${roleLabel}.`)
    },
    onError: (err: Error) => {
      toast.error(t`Could not send invitation`, err.message)
    }
  })

  useEffect(() => {
    const subscription = form.watch(() => {
      if (mutation.isError) {
        mutation.reset()
      }
    })
    return () => subscription.unsubscribe()
  }, [form, mutation])

  return (
    <div className="space-y-4">
      <p className="text-xs leading-relaxed text-muted-foreground">
        <Trans>
          Invite teammates to <span className="font-medium text-foreground">{workspaceName}</span>{' '}
          or skip this step and add them later from Workspace Teams.
        </Trans>
      </p>

      <form onSubmit={form.handleSubmit((values) => mutation.mutate(values))} className="space-y-3">
        <div className="space-y-1.5">
          <Label htmlFor="onboarding-invite-email">
            <Trans>Teammate Email</Trans>
          </Label>
          <div className="flex gap-2">
            <Input
              id="onboarding-invite-email"
              type="email"
              placeholder="teammate@acme.dev"
              className="h-10 rounded-lg bg-card/80 px-3.5"
              {...form.register('email')}
            />
            <Select
              size="lg"
              aria-label={t`Invitation role`}
              wrapperClassName="w-32 shrink-0"
              className="bg-card/80"
              {...form.register('role')}
            >
              {INVITABLE_ROLE_VALUES.map((role) => (
                <option key={role} value={role}>
                  {t(ROLE_LABELS[role])}
                </option>
              ))}
            </Select>
          </div>
          {form.formState.errors.email && (
            <p className="text-xs text-destructive">{form.formState.errors.email.message}</p>
          )}
        </div>

        {mutation.error && <AuthAlert tone="error" message={mutation.error.message} />}

        <Button
          type="submit"
          variant="secondary"
          className="h-10 w-full rounded-lg bg-card/80"
          disabled={mutation.isPending}
        >
          {mutation.isPending ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>
                <Trans>Sending invite...</Trans>
              </span>
            </>
          ) : (
            <>
              <MailPlus className="h-4 w-4" aria-hidden="true" />
              <span>
                <Trans>Send Invitation</Trans>
              </span>
            </>
          )}
        </Button>
      </form>

      {sentInvites.length > 0 && (
        <div className="divide-y divide-border rounded-lg border border-border bg-card/60">
          {sentInvites.map((invite) => (
            <div
              key={invite.id}
              className="flex items-center justify-between px-3.5 py-2.5 text-xs"
            >
              <span className="truncate font-medium">{invite.email}</span>
              <Badge tone="accent">{t(ROLE_LABELS[invite.role])}</Badge>
            </div>
          ))}
        </div>
      )}

      <Button type="button" size="lg" className="h-10 w-full rounded-lg" onClick={onDone}>
        <span>
          {sentInvites.length > 0 ? <Trans>Continue to Inbox</Trans> : <Trans>Skip for now</Trans>}
        </span>
        <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </Button>
    </div>
  )
}

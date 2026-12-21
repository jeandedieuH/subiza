import { zodResolver } from '@hookform/resolvers/zod'
import { Trans, useLingui } from '@lingui/react/macro'
import { type InvitationSignupInput, invitationSignupSchema } from '@subiza/shared'
import { useMutation, useQuery } from '@tanstack/react-query'
import { ArrowRight, CheckCircle2, Loader2, LogOut, MailWarning, UserCheck } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { AuthAlert } from '@/components/auth/auth-alert'
import { AuthShell } from '@/components/auth/auth-shell'
import { PasswordInput } from '@/components/auth/password-input'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { acceptInvitation, fetchInvitationPreview, signupWithInvitation } from '@/lib/api'
import { authClient } from '@/lib/auth-client'
import { toast } from '@/stores/toast-store'
import { useUiStore } from '@/stores/ui-store'

export interface AcceptInvitePageProps {
  token: string
  sessionUser: { id: string; email: string; name: string } | null
  onJoined: () => void
  onSignedOut: () => void
  onNavigateToLogin: (email?: string) => void
}

export function AcceptInvitePage({
  token,
  sessionUser,
  onJoined,
  onSignedOut,
  onNavigateToLogin
}: AcceptInvitePageProps) {
  const { t } = useLingui()
  const setActiveWorkspaceId = useUiStore((state) => state.setActiveWorkspaceId)

  const previewQuery = useQuery({
    queryKey: ['invitation-preview', token],
    queryFn: () => fetchInvitationPreview(token),
    retry: false
  })

  const form = useForm<InvitationSignupInput>({
    resolver: zodResolver(invitationSignupSchema),
    defaultValues: { name: '', password: '' }
  })

  const acceptMutation = useMutation({
    mutationFn: () => acceptInvitation(token),
    onSuccess: ({ workspace }) => {
      setActiveWorkspaceId(workspace.id)
      toast.success(t`Joined ${workspace.name}`, t`Opening your workspace inbox...`)
      onJoined()
    },
    onError: (err: Error) => {
      toast.error(t`Could not join workspace`, err.message)
    }
  })

  const signupMutation = useMutation({
    mutationFn: (data: InvitationSignupInput) => signupWithInvitation({ token, data }),
    onSuccess: ({ workspace }) => {
      setActiveWorkspaceId(workspace.id)
      toast.success(
        t`Welcome to ${workspace.name}`,
        t`Your account is ready. Opening your inbox...`
      )
      onJoined()
    },
    onError: (err: Error) => {
      toast.error(t`Could not create account`, err.message)
    }
  })

  const preview = previewQuery.data
  const passwordValue = form.watch('password')

  async function handleSignOutToSwitch() {
    await authClient.signOut()
    toast.info(
      t`Signed out`,
      preview
        ? t`Now sign in with ${preview.email} to accept the invitation.`
        : t`Sign in with the invited email address.`
    )
    onSignedOut()
  }

  if (previewQuery.isLoading) {
    return (
      <AuthShell
        align="center"
        title={t`Loading invitation`}
        description={t`Verifying workspace access and invitation status.`}
      >
        <div className="flex flex-col items-center justify-center gap-3 py-6 text-xs text-muted-foreground">
          <Loader2 className="h-6 w-6 animate-spin text-primary-text" aria-hidden="true" />
          <span>
            <Trans>Fetching workspace details...</Trans>
          </span>
        </div>
      </AuthShell>
    )
  }

  if (previewQuery.error || !preview) {
    return (
      <AuthShell
        align="center"
        title={t`Invitation unavailable`}
        description={
          previewQuery.error instanceof Error
            ? previewQuery.error.message
            : t`This invitation link is invalid or has expired.`
        }
        nextStepHint={t`Ask a workspace administrator to send you a fresh invitation link, or sign in to an existing workspace.`}
        headerIcon={
          <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-destructive/30 bg-destructive-subtle text-destructive">
            <MailWarning className="h-5 w-5" aria-hidden="true" />
          </div>
        }
      >
        <Button
          type="button"
          variant="secondary"
          className="h-10 w-full rounded-lg bg-card/80"
          onClick={() => onNavigateToLogin()}
        >
          <Trans>Go to Sign In</Trans>
        </Button>
      </AuthShell>
    )
  }

  if (preview.status !== 'pending') {
    return (
      <AuthShell
        align="center"
        title={t`Invitation ${preview.status}`}
        description={
          <Trans>
            The invitation to{' '}
            <span className="font-medium text-foreground">{preview.workspaceName}</span> is{' '}
            {preview.status}.
          </Trans>
        }
        nextStepHint={t`Ask a workspace admin for a new invitation link if you still need access.`}
        headerIcon={
          <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-border bg-muted text-muted-foreground">
            <MailWarning className="h-5 w-5" aria-hidden="true" />
          </div>
        }
      >
        <Button
          type="button"
          variant="secondary"
          className="h-10 w-full rounded-lg bg-card/80"
          onClick={() => onNavigateToLogin()}
        >
          <Trans>Go to Sign In</Trans>
        </Button>
      </AuthShell>
    )
  }

  if (sessionUser) {
    if (sessionUser.email.toLowerCase() === preview.email.toLowerCase()) {
      return (
        <AuthShell
          align="center"
          title={t`Join ${preview.workspaceName}`}
          headerBadge={<Badge tone="accent">{preview.role}</Badge>}
          description={
            <Trans>
              Signed in as <span className="font-medium text-foreground">{sessionUser.email}</span>.
            </Trans>
          }
          nextStepHint={t`Next: Accepting adds you as ${preview.role} and opens the ${preview.workspaceName} inbox.`}
          headerIcon={
            <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-primary/30 bg-primary-subtle text-primary-text">
              <UserCheck className="h-5 w-5" aria-hidden="true" />
            </div>
          }
        >
          <div className="space-y-4">
            {acceptMutation.error && (
              <AuthAlert tone="error" message={acceptMutation.error.message} />
            )}
            <Button
              type="button"
              size="lg"
              className="h-10 w-full rounded-lg"
              disabled={acceptMutation.isPending}
              onClick={() => acceptMutation.mutate()}
            >
              {acceptMutation.isPending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>
                    <Trans comment="Loading state while joining a workspace">Joining...</Trans>
                  </span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  <span>{t`Join ${preview.workspaceName}`}</span>
                </>
              )}
            </Button>
          </div>
        </AuthShell>
      )
    }

    return (
      <AuthShell
        align="center"
        title={t`Wrong account signed in`}
        description={
          <Trans>
            This invitation was sent to{' '}
            <span className="font-medium text-foreground">{preview.email}</span>, but you are signed
            in as <span className="font-medium text-foreground">{sessionUser.email}</span>.
          </Trans>
        }
        nextStepHint={t`Sign out first, then sign in as ${preview.email} to join ${preview.workspaceName}.`}
        headerIcon={
          <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-warning/30 bg-warning-subtle text-warning">
            <MailWarning className="h-5 w-5" aria-hidden="true" />
          </div>
        }
      >
        <Button
          type="button"
          variant="secondary"
          className="h-10 w-full rounded-lg bg-card/80"
          onClick={() => void handleSignOutToSwitch()}
        >
          <LogOut className="h-4 w-4" aria-hidden="true" />
          <span>
            <Trans>Sign out to switch account</Trans>
          </span>
        </Button>
      </AuthShell>
    )
  }

  if (preview.accountExists) {
    return (
      <AuthShell
        align="center"
        title={t`Join ${preview.workspaceName}`}
        headerBadge={<Badge tone="accent">{preview.role}</Badge>}
        description={
          <Trans>
            An account already exists for{' '}
            <span className="font-medium text-foreground">{preview.email}</span>.
          </Trans>
        }
        nextStepHint={t`Next: Sign in with your password and we'll bring you right back here to accept.`}
      >
        <Button
          type="button"
          size="lg"
          className="h-10 w-full rounded-lg"
          onClick={() => onNavigateToLogin(preview.email)}
        >
          <span>
            <Trans>Sign In to Accept</Trans>
          </span>
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Button>
      </AuthShell>
    )
  }

  return (
    <AuthShell
      title={t`Join ${preview.workspaceName}`}
      headerBadge={<Badge tone="accent">{preview.role}</Badge>}
      steps={[
        { label: t`Create account`, status: 'current' },
        { label: t`Join ${preview.workspaceName}`, status: 'upcoming' }
      ]}
      description={
        <Trans>
          Finish setting up your account for{' '}
          <span className="font-medium text-foreground">{preview.email}</span>.
        </Trans>
      }
      nextStepHint={t`Next: You'll be signed in and taken directly to the ${preview.workspaceName} inbox.`}
    >
      <form
        onSubmit={form.handleSubmit((values) => signupMutation.mutate(values))}
        className="space-y-4"
      >
        <div className="space-y-1.5">
          <Label htmlFor="invite-name">
            <Trans>Your Name</Trans>
          </Label>
          <Input
            id="invite-name"
            autoComplete="name"
            autoFocus
            placeholder="Grace Hopper"
            className="h-10 rounded-lg bg-card/80 px-3.5"
            {...form.register('name')}
          />
          {form.formState.errors.name && (
            <p className="text-xs text-destructive">{form.formState.errors.name.message}</p>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="invite-password">
            <Trans>Password</Trans>
          </Label>
          <PasswordInput
            id="invite-password"
            autoComplete="new-password"
            placeholder="••••••••••••"
            showStrength
            strengthValue={passwordValue}
            {...form.register('password')}
          />
          {form.formState.errors.password && (
            <p className="text-xs text-destructive">{form.formState.errors.password.message}</p>
          )}
        </div>

        {signupMutation.error && <AuthAlert tone="error" message={signupMutation.error.message} />}

        <Button
          type="submit"
          size="lg"
          className="h-10 w-full rounded-lg"
          disabled={signupMutation.isPending}
        >
          {signupMutation.isPending ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>
                <Trans>Creating account...</Trans>
              </span>
            </>
          ) : (
            <>
              <span>
                <Trans>Create Account &amp; Join</Trans>
              </span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </>
          )}
        </Button>
      </form>
    </AuthShell>
  )
}

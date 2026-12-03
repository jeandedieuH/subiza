import { zodResolver } from '@hookform/resolvers/zod'
import { type InvitationSignupInput, invitationSignupSchema } from '@subiza/shared'
import { useMutation, useQuery } from '@tanstack/react-query'
import {
  ArrowRight,
  CheckCircle2,
  Loader2,
  LogOut,
  MailWarning,
  User,
  UserCheck
} from 'lucide-react'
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
import { useUiStore } from '@/stores/ui-store'

export interface AcceptInvitePageProps {
  token: string
  sessionUser: { id: string; email: string; name: string } | null
  onJoined: () => void
  onNavigateToLogin: () => void
}

export function AcceptInvitePage({
  token,
  sessionUser,
  onJoined,
  onNavigateToLogin
}: AcceptInvitePageProps) {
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
      onJoined()
    }
  })

  const signupMutation = useMutation({
    mutationFn: (data: InvitationSignupInput) => signupWithInvitation({ token, data }),
    onSuccess: ({ workspace }) => {
      setActiveWorkspaceId(workspace.id)
      onJoined()
    }
  })

  async function handleSignOutToSwitch() {
    await authClient.signOut()
    onJoined()
  }

  const preview = previewQuery.data
  const passwordValue = form.watch('password')

  if (previewQuery.isLoading) {
    return (
      <AuthShell
        variant="invite"
        title="Loading invitation"
        description="Verifying workspace access and invitation status."
      >
        <div className="flex flex-col items-center justify-center gap-3 py-8 text-xs text-muted-foreground">
          <Loader2 className="h-6 w-6 animate-spin text-primary-text" aria-hidden="true" />
          <span>Fetching workspace details...</span>
        </div>
      </AuthShell>
    )
  }

  if (previewQuery.error || !preview) {
    return (
      <AuthShell
        variant="invite"
        title="Invitation unavailable"
        description={
          previewQuery.error instanceof Error
            ? previewQuery.error.message
            : 'This invitation link is invalid or has expired.'
        }
        headerIcon={
          <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-destructive/30 bg-destructive-subtle text-destructive">
            <MailWarning className="h-5 w-5" aria-hidden="true" />
          </div>
        }
      >
        <Button
          type="button"
          variant="secondary"
          className="h-10 w-full rounded-lg"
          onClick={onNavigateToLogin}
        >
          Go to Sign In
        </Button>
      </AuthShell>
    )
  }

  if (preview.status !== 'pending') {
    return (
      <AuthShell
        variant="invite"
        title={`Invitation ${preview.status}`}
        description={
          <>
            The invitation to{' '}
            <span className="font-medium text-foreground">{preview.workspaceName}</span> is{' '}
            {preview.status}. Ask a workspace admin for a new link if needed.
          </>
        }
        headerIcon={
          <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-border bg-muted text-muted-foreground">
            <MailWarning className="h-5 w-5" aria-hidden="true" />
          </div>
        }
      >
        <Button
          type="button"
          variant="secondary"
          className="h-10 w-full rounded-lg"
          onClick={onNavigateToLogin}
        >
          Go to Sign In
        </Button>
      </AuthShell>
    )
  }

  if (sessionUser) {
    if (sessionUser.email.toLowerCase() === preview.email.toLowerCase()) {
      return (
        <AuthShell
          variant="invite"
          title={`Join ${preview.workspaceName}`}
          headerBadge={<Badge tone="accent">{preview.role}</Badge>}
          description={
            <>
              Signed in as <span className="font-medium text-foreground">{sessionUser.email}</span>.
            </>
          }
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
                  <span>Joining...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  <span>{`Join ${preview.workspaceName}`}</span>
                </>
              )}
            </Button>
          </div>
        </AuthShell>
      )
    }

    return (
      <AuthShell
        variant="invite"
        title="Wrong account signed in"
        description={
          <>
            This invitation was sent to{' '}
            <span className="font-medium text-foreground">{preview.email}</span>, but you are signed
            in as <span className="font-medium text-foreground">{sessionUser.email}</span>.
          </>
        }
        headerIcon={
          <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-warning/30 bg-warning-subtle text-warning">
            <MailWarning className="h-5 w-5" aria-hidden="true" />
          </div>
        }
      >
        <Button
          type="button"
          variant="secondary"
          className="h-10 w-full rounded-lg"
          onClick={() => void handleSignOutToSwitch()}
        >
          <LogOut className="h-4 w-4" aria-hidden="true" />
          <span>Sign out to switch account</span>
        </Button>
      </AuthShell>
    )
  }

  if (preview.accountExists) {
    return (
      <AuthShell
        variant="invite"
        title={`Join ${preview.workspaceName}`}
        headerBadge={<Badge tone="accent">{preview.role}</Badge>}
        description={
          <>
            An account already exists for{' '}
            <span className="font-medium text-foreground">{preview.email}</span>. Sign in to accept
            your invitation.
          </>
        }
      >
        <Button
          type="button"
          size="lg"
          className="h-10 w-full rounded-lg"
          onClick={onNavigateToLogin}
        >
          <span>Sign In to Accept</span>
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Button>
      </AuthShell>
    )
  }

  return (
    <AuthShell
      variant="invite"
      title={`Join ${preview.workspaceName}`}
      headerBadge={<Badge tone="accent">{preview.role}</Badge>}
      description={
        <>
          Finish setting up your account for{' '}
          <span className="font-medium text-foreground">{preview.email}</span>.
        </>
      }
    >
      <form
        onSubmit={form.handleSubmit((values) => signupMutation.mutate(values))}
        className="space-y-4"
      >
        <div className="space-y-1.5">
          <Label htmlFor="invite-name">Your Name</Label>
          <div className="relative">
            <User
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle-foreground"
              aria-hidden="true"
            />
            <Input
              id="invite-name"
              autoComplete="name"
              autoFocus
              placeholder="Grace Hopper"
              className="h-10 rounded-lg pl-9"
              {...form.register('name')}
            />
          </div>
          {form.formState.errors.name && (
            <p className="text-xs text-destructive">{form.formState.errors.name.message}</p>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="invite-password">Password</Label>
          <PasswordInput
            id="invite-password"
            autoComplete="new-password"
            placeholder="••••••••••••"
            className="h-10 rounded-lg"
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
              <span>Creating account...</span>
            </>
          ) : (
            <>
              <span>Create Account &amp; Join</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </>
          )}
        </Button>
      </form>
    </AuthShell>
  )
}

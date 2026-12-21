import { Trans, useLingui } from '@lingui/react/macro'
import type { WorkspaceSummary } from '@subiza/shared'
import { Building2, LogOut, MailWarning } from 'lucide-react'
import { useState } from 'react'
import { AuthShell } from '@/components/auth/auth-shell'
import { Button } from '@/components/ui/button'
import { router } from '@/router'
import { CreateWorkspaceForm } from './create-workspace-form'
import { InviteTeammatesStep } from './invite-teammates-step'

export interface WorkspaceOnboardingFlowProps {
  userEmail: string
  canCreate: boolean
  ineligibleReason: string | null
  createdWorkspace?: WorkspaceSummary | null | undefined
  onWorkspaceCreated?: ((workspace: WorkspaceSummary) => void) | undefined
  onComplete: () => void
  onSignOut: () => void
}

export function WorkspaceOnboardingFlow({
  userEmail,
  canCreate,
  ineligibleReason,
  createdWorkspace: controlledWorkspace,
  onWorkspaceCreated,
  onComplete,
  onSignOut
}: WorkspaceOnboardingFlowProps) {
  const { t } = useLingui()
  const [localWorkspace, setLocalWorkspace] = useState<WorkspaceSummary | null>(null)
  const createdWorkspace = controlledWorkspace !== undefined ? controlledWorkspace : localWorkspace

  function handleWorkspaceCreated(workspace: WorkspaceSummary) {
    if (onWorkspaceCreated) {
      onWorkspaceCreated(workspace)
      return
    }
    setLocalWorkspace(workspace)
  }

  const shouldShowInviteHint = !ineligibleReason || /invit|owner/i.test(ineligibleReason)

  const signOutButton = (
    <Button type="button" variant="ghost" size="sm" onClick={onSignOut}>
      <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
      <span>
        <Trans>Sign out</Trans>
      </span>
    </Button>
  )

  if (!createdWorkspace && !canCreate) {
    return (
      <AuthShell
        align="center"
        title={t`No workspace yet`}
        description={
          ineligibleReason ?? t`Ask a workspace administrator to send you an invitation link.`
        }
        nextStepHint={
          shouldShowInviteHint
            ? t`Once you open an invitation link from your email, you'll join that workspace automatically.`
            : undefined
        }
        topAction={signOutButton}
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
          onClick={onSignOut}
        >
          <LogOut className="h-4 w-4" aria-hidden="true" />
          <span>
            <Trans>Sign out</Trans>
          </span>
        </Button>
      </AuthShell>
    )
  }

  function handleOnboardingDone() {
    onComplete()
    const pendingPlan = window.sessionStorage.getItem('subiza_pending_plan')
    if (pendingPlan) {
      window.sessionStorage.removeItem('subiza_pending_plan')
      if (['starter', 'growth', 'scale'].includes(pendingPlan)) {
        void router.navigate({
          to: `/settings/billing?selectedPlan=${encodeURIComponent(pendingPlan)}` as never
        })
      }
    }
  }

  if (createdWorkspace) {
    return (
      <AuthShell
        maxWidth="md"
        title={t`Invite your team`}
        description={
          <Trans>
            Bring support agents and admins into{' '}
            <span className="font-medium text-foreground">{createdWorkspace.name}</span>.
          </Trans>
        }
        steps={[
          {
            label: t({ message: 'Account', comment: 'Onboarding progress step label' }),
            status: 'complete'
          },
          {
            label: t({ message: 'Workspace', comment: 'Onboarding progress step label' }),
            status: 'complete'
          },
          { label: t`Invite team`, status: 'current' }
        ]}
        nextStepHint={t`Invitations expire in 7 days. You can always add or manage teammates later in Teams.`}
        topAction={signOutButton}
      >
        <InviteTeammatesStep
          workspaceId={createdWorkspace.id}
          workspaceName={createdWorkspace.name}
          onDone={handleOnboardingDone}
        />
      </AuthShell>
    )
  }

  return (
    <AuthShell
      maxWidth="md"
      title={t`Create your workspace`}
      description={
        <Trans>
          Signed in as <span className="font-medium text-foreground">{userEmail}</span>. Workspaces
          isolate your inbox, knowledge base, and channels.
        </Trans>
      }
      steps={[
        {
          label: t({ message: 'Account', comment: 'Onboarding progress step label' }),
          status: 'complete'
        },
        {
          label: t({ message: 'Workspace', comment: 'Onboarding progress step label' }),
          status: 'current'
        },
        { label: t`Invite team`, status: 'upcoming' }
      ]}
      nextStepHint={t`Next: You can invite teammates or jump straight into your inbox.`}
      topAction={signOutButton}
      headerIcon={
        <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-primary/30 bg-primary-subtle text-primary-text">
          <Building2 className="h-5 w-5" aria-hidden="true" />
        </div>
      }
    >
      <CreateWorkspaceForm submitLabel={t`Create & Continue`} onCreated={handleWorkspaceCreated} />
    </AuthShell>
  )
}

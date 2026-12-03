import type { WorkspaceSummary } from '@subiza/shared'
import { useState } from 'react'
import { BrandIcon } from '@/components/brand/brand-logo'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { CreateWorkspaceForm } from './create-workspace-form'
import { InviteTeammatesStep } from './invite-teammates-step'

export interface WorkspaceOnboardingFlowProps {
  userEmail: string
  canCreate: boolean
  ineligibleReason: string | null
  onComplete: () => void
  onSignOut: () => void
}

export function WorkspaceOnboardingFlow({
  userEmail,
  canCreate,
  ineligibleReason,
  onComplete,
  onSignOut
}: WorkspaceOnboardingFlowProps) {
  const [createdWorkspace, setCreatedWorkspace] = useState<WorkspaceSummary | null>(null)

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-12">
      <div className="w-full max-w-md space-y-6">
        <div className="space-y-2 text-center">
          <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-card">
            <BrandIcon className="h-6 w-6" />
          </div>
          <h1 className="text-xl font-semibold tracking-tight">
            {createdWorkspace ? 'Invite your team' : 'Create your workspace'}
          </h1>
          <p className="text-xs text-muted-foreground">Signed in as {userEmail}</p>
        </div>

        <Card>
          {createdWorkspace ? (
            <>
              <CardHeader>
                <CardTitle>Step 2 of 2 — Teammates</CardTitle>
                <CardDescription>
                  Bring support agents and admins into your workspace.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <InviteTeammatesStep
                  workspaceId={createdWorkspace.id}
                  workspaceName={createdWorkspace.name}
                  onDone={onComplete}
                />
              </CardContent>
            </>
          ) : canCreate ? (
            <>
              <CardHeader>
                <CardTitle>Step 1 of 2 — Workspace</CardTitle>
                <CardDescription>
                  Workspaces isolate your inbox, knowledge base, and channels.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <CreateWorkspaceForm
                  submitLabel="Create & Continue"
                  onCreated={(ws) => setCreatedWorkspace(ws)}
                />
              </CardContent>
            </>
          ) : (
            <>
              <CardHeader>
                <CardTitle>No workspace yet</CardTitle>
                <CardDescription>
                  {ineligibleReason ??
                    'Ask a workspace administrator to send you an invitation link.'}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Button type="button" variant="secondary" className="w-full" onClick={onSignOut}>
                  Sign out
                </Button>
              </CardContent>
            </>
          )}
        </Card>
      </div>
    </div>
  )
}

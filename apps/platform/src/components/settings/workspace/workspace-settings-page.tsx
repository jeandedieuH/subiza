import { useLingui } from '@lingui/react/macro'
import { hasMinimumRole } from '@subiza/shared'
import { useQuery } from '@tanstack/react-query'
import { Check, Copy } from 'lucide-react'
import { useState } from 'react'
import { WorkspaceBrandingCard } from '@/components/settings/workspace/workspace-branding-card'
import { WorkspaceDangerZoneCard } from '@/components/settings/workspace/workspace-danger-zone-card'
import { WorkspaceIdentityCard } from '@/components/settings/workspace/workspace-identity-card'
import { WorkspaceLabelsCard } from '@/components/settings/workspace/workspace-labels-card'
import { WorkspacePrechatCard } from '@/components/settings/workspace/workspace-prechat-card'
import { WorkspaceProfileCard } from '@/components/settings/workspace/workspace-profile-card'
import { WorkspaceSecurityCard } from '@/components/settings/workspace/workspace-security-card'
import { WorkspaceWidgetVisibilityCard } from '@/components/settings/workspace/workspace-widget-visibility-card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { PageContent, PageHeader, PageShell } from '@/components/ui/page-shell'
import { Skeleton } from '@/components/ui/skeleton'
import { fetchWorkspaceDetail } from '@/lib/api'
import { useWorkspace } from '@/lib/workspace-context'
import { toast } from '@/stores/toast-store'

export function WorkspaceSettingsPage() {
  const { t } = useLingui()
  const { workspaceId, currentWorkspace } = useWorkspace()
  const [copiedId, setCopiedId] = useState(false)

  const detailQuery = useQuery({
    queryKey: ['workspace-detail', workspaceId],
    queryFn: () => fetchWorkspaceDetail(workspaceId ?? ''),
    enabled: Boolean(workspaceId)
  })

  const workspace = detailQuery.data?.workspace ?? null
  const effectiveRole = workspace?.role ?? currentWorkspace?.role ?? null
  const isAdmin = effectiveRole ? hasMinimumRole({ role: effectiveRole, required: 'admin' }) : false
  const isOwner = effectiveRole === 'owner'

  function copyWorkspaceId() {
    if (!workspaceId) return
    void navigator.clipboard.writeText(workspaceId)
    setCopiedId(true)
    toast.success(t`Workspace ID copied`)
    window.setTimeout(() => setCopiedId(false), 1600)
  }

  return (
    <PageShell>
      <PageHeader
        title={t`Workspace Settings`}
        description={t`View workspace identity, edit profile & branding, and manage widget security.`}
        badge={
          workspace ? (
            <Badge pill tone="accent">
              {workspace.slug}
            </Badge>
          ) : null
        }
        actions={
          workspaceId ? (
            <Button type="button" variant="secondary" size="xs" onClick={copyWorkspaceId}>
              {copiedId ? <Check className="h-3 w-3 text-success" /> : <Copy className="h-3 w-3" />}
              <span className="font-mono">{workspaceId}</span>
            </Button>
          ) : null
        }
      />

      <PageContent maxWidth="md">
        {detailQuery.isLoading ? (
          <div className="space-y-4">
            <Skeleton className="h-52 w-full rounded-xl" />
            <Skeleton className="h-64 w-full rounded-xl" />
            <Skeleton className="h-64 w-full rounded-xl" />
          </div>
        ) : detailQuery.error ? (
          <div className="rounded-xl border border-destructive/35 bg-destructive-subtle/40 p-4 text-xs text-destructive">
            {detailQuery.error.message}
          </div>
        ) : workspace ? (
          <>
            <WorkspaceIdentityCard key={`id-${workspace.id}`} workspace={workspace} />
            <WorkspaceProfileCard
              key={`profile-${workspace.id}`}
              workspace={workspace}
              isAdmin={isAdmin}
            />
            <WorkspaceBrandingCard
              key={`branding-${workspace.id}`}
              workspace={workspace}
              isAdmin={isAdmin}
            />
            <WorkspaceWidgetVisibilityCard
              key={`visibility-${workspace.id}`}
              workspace={workspace}
              isAdmin={isAdmin}
            />
            <WorkspacePrechatCard
              key={`prechat-${workspace.id}`}
              workspace={workspace}
              isAdmin={isAdmin}
            />
            <WorkspaceLabelsCard
              key={`labels-${workspace.id}`}
              workspaceId={workspace.id}
              isAdmin={isAdmin}
            />
            {isAdmin ? (
              <WorkspaceSecurityCard key={`security-${workspace.id}`} workspaceId={workspace.id} />
            ) : null}
            {isOwner ? (
              <WorkspaceDangerZoneCard key={`danger-${workspace.id}`} workspace={workspace} />
            ) : null}
          </>
        ) : null}
      </PageContent>
    </PageShell>
  )
}

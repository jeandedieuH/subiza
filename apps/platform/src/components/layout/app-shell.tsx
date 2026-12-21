import { Trans, useLingui } from '@lingui/react/macro'
import type { InboxViewCountsDto, WorkspaceSummary } from '@subiza/shared'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Outlet, useMatchRoute } from '@tanstack/react-router'
import { useEffect, useMemo, useState } from 'react'
import { BrandIcon } from '@/components/brand/brand-logo'
import { CommandPalette } from '@/components/command-palette/command-palette'
import { ShortcutsModal } from '@/components/inbox/shortcuts-modal'
import { MobileNavBar } from '@/components/layout/mobile-nav-bar'
import { type NavDomainId, PRIMARY_DOMAINS } from '@/components/layout/navigation-config'
import { PrimaryRail } from '@/components/layout/primary-rail'
import { SecondarySidebar } from '@/components/layout/secondary-sidebar'
import { CreateWorkspaceForm } from '@/components/onboarding/create-workspace-form'
import { WorkspaceOnboardingFlow } from '@/components/onboarding/workspace-onboarding-flow'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { useUpdateConversationMutation } from '@/hooks/use-conversation-mutations'
import { useConversationsQuery } from '@/hooks/use-conversations-query'
import { useGlobalShortcuts } from '@/hooks/use-global-shortcuts'
import { useRealtimeSync } from '@/hooks/use-realtime'
import {
  fetchConversationDetail,
  fetchInboxUnreadCounts,
  fetchInstanceInfo,
  fetchSavedViews,
  fetchTeams,
  fetchWorkspaceCreationEligibility,
  fetchWorkspaces
} from '@/lib/api'
import { useAppAuth } from '@/lib/app-auth-context'
import { authClient } from '@/lib/auth-client'
import { DEFAULT_INBOX_VIEW, isInboxView } from '@/lib/inbox-views'
import { RealtimeProvider } from '@/lib/realtime-context'
import { WorkspaceProvider } from '@/lib/workspace-context'
import { useInboxStore } from '@/stores/inbox-store'
import { useUiStore } from '@/stores/ui-store'

const EMPTY_COUNTS: InboxViewCountsDto = {
  my_inbox: 0,
  participating: 0,
  unassigned: 0,
  pending_ai: 0,
  snoozed: 0,
  all_open: 0,
  resolved: 0
}

export function AppShell() {
  const { t } = useLingui()
  const queryClient = useQueryClient()
  const { userName, userEmail, onSignedOut } = useAppAuth()
  const { activeWorkspaceId, setActiveWorkspaceId } = useUiStore()
  const searchQuery = useInboxStore((state) => state.searchQuery)
  const wsStatus = useInboxStore((state) => state.wsStatus)
  const [isCreateWorkspaceOpen, setIsCreateWorkspaceOpen] = useState(false)
  // Keep onboarding mounted after creating the first workspace so Invite Team & plan redirect run.
  const [onboardingWorkspace, setOnboardingWorkspace] = useState<WorkspaceSummary | null>(null)
  const [dismissedAnnouncementId, setDismissedAnnouncementId] = useState<string | null>(() => {
    try {
      return localStorage.getItem('subiza-dismissed-announcement')
    } catch {
      return null
    }
  })
  const matchRoute = useMatchRoute()
  useGlobalShortcuts()

  const instanceQuery = useQuery({
    queryKey: ['instance-info'],
    queryFn: fetchInstanceInfo
  })
  const announcement = instanceQuery.data?.announcement ?? null
  const showAnnouncement = Boolean(announcement && announcement.id !== dismissedAnnouncementId)

  const inboxMatch = matchRoute({
    to: '/inbox/$view/{-$conversationId}',
    fuzzy: true
  })
  const inboxView =
    inboxMatch && isInboxView(inboxMatch.view) ? inboxMatch.view : DEFAULT_INBOX_VIEW
  const selectedConversationId = inboxMatch ? (inboxMatch.conversationId ?? null) : null

  let activeDomain: NavDomainId = 'inbox'
  for (const domain of PRIMARY_DOMAINS) {
    if (domain.matchPaths.some((path) => Boolean(matchRoute({ to: path, fuzzy: true })))) {
      activeDomain = domain.id
      break
    }
  }
  const activeDomainConfig = PRIMARY_DOMAINS.find((d) => d.id === activeDomain)
  const hasSecondarySidebar =
    activeDomain === 'inbox' || Boolean(activeDomainConfig?.subItems?.length)

  const workspacesQuery = useQuery({
    queryKey: ['workspaces'],
    queryFn: fetchWorkspaces
  })

  const eligibilityQuery = useQuery({
    queryKey: ['workspace-creation-eligibility'],
    queryFn: fetchWorkspaceCreationEligibility
  })

  const workspaces = workspacesQuery.data?.workspaces ?? []
  const currentWorkspace =
    workspaces.find((ws) => ws.id === activeWorkspaceId) ?? workspaces[0] ?? null
  const workspaceId = currentWorkspace?.id ?? null

  useEffect(() => {
    if (currentWorkspace && currentWorkspace.id !== activeWorkspaceId) {
      setActiveWorkspaceId(currentWorkspace.id)
    }
  }, [currentWorkspace, activeWorkspaceId, setActiveWorkspaceId])

  const teamsQuery = useQuery({
    queryKey: ['teams', workspaceId],
    queryFn: () => fetchTeams(workspaceId ?? ''),
    enabled: Boolean(workspaceId)
  })

  const unreadCountsQuery = useQuery({
    queryKey: ['inbox-unread-counts', workspaceId],
    queryFn: () => fetchInboxUnreadCounts(workspaceId ?? ''),
    enabled: Boolean(workspaceId)
  })

  const savedViewsQuery = useQuery({
    queryKey: ['saved-views', workspaceId],
    queryFn: () => fetchSavedViews(workspaceId ?? ''),
    enabled: Boolean(workspaceId)
  })

  // The list endpoint also returns global inbox counts for the rail. React Query
  // shares this request with the inbox page when the route uses the same view.
  const inboxCountsQuery = useConversationsQuery({
    workspaceId,
    view: inboxView,
    searchQuery
  })

  const workspaceContextValue = useMemo(
    () => ({
      workspaces,
      currentWorkspace,
      workspaceId,
      teams: teamsQuery.data?.teams ?? []
    }),
    [currentWorkspace, teamsQuery.data?.teams, workspaceId, workspaces]
  )

  const conversations = inboxCountsQuery.data?.conversations ?? []
  const conversationDetailQuery = useQuery({
    queryKey: ['conversation', workspaceId, selectedConversationId],
    queryFn: () =>
      fetchConversationDetail({
        workspaceId: workspaceId ?? '',
        conversationId: selectedConversationId ?? ''
      }),
    enabled: Boolean(workspaceId && selectedConversationId)
  })
  const selectedConversation =
    conversationDetailQuery.data?.conversation ??
    conversations.find((conversation) => conversation.id === selectedConversationId) ??
    null
  const updateConversationMutation = useUpdateConversationMutation({
    workspaceId: workspaceId ?? ''
  })

  // Keep the workspace socket connected across inbox, teams, and channel routes.
  const realtimeContextValue = useRealtimeSync(workspaceId, selectedConversationId)

  async function handleSignOut() {
    try {
      await authClient.signOut()
    } finally {
      setOnboardingWorkspace(null)
      useInboxStore.getState().resetStore()
      queryClient.clear()
      onSignedOut()
    }
  }

  const needsOnboarding =
    Boolean(onboardingWorkspace) || (workspacesQuery.isSuccess && workspaces.length === 0)

  if (
    workspacesQuery.isLoading ||
    (!onboardingWorkspace &&
      workspacesQuery.isSuccess &&
      workspaces.length === 0 &&
      eligibilityQuery.isLoading)
  ) {
    return (
      <div className="relative flex min-h-screen flex-col items-center justify-center gap-3 overflow-hidden bg-background px-4">
        <div
          aria-hidden="true"
          className="gold-aura pointer-events-none absolute inset-x-0 top-0 h-80 opacity-65"
        />
        <BrandIcon className="relative z-10 h-9 w-9 animate-pulse" />
        <p className="relative z-10 font-mono type-caption tracking-wider text-muted-foreground">
          <Trans>Loading your workspace...</Trans>
        </p>
      </div>
    )
  }

  if (workspacesQuery.isError) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-background px-4 text-center">
        <div className="w-full max-w-md space-y-4 rounded-2xl border border-border/80 bg-card p-6 surface-elevated">
          <BrandIcon className="mx-auto h-8 w-8" />
          <div className="space-y-1">
            <p className="text-sm font-semibold text-foreground">
              <Trans>Unable to load workspaces</Trans>
            </p>
            <p className="text-xs text-muted-foreground">
              {workspacesQuery.error instanceof Error
                ? workspacesQuery.error.message
                : t`Check your connection and try again.`}
            </p>
          </div>
          <div className="flex items-center justify-center gap-2">
            <Button type="button" size="sm" onClick={() => void workspacesQuery.refetch()}>
              <Trans>Retry</Trans>
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => void handleSignOut()}>
              <Trans>Sign out</Trans>
            </Button>
          </div>
        </div>
      </div>
    )
  }

  if (
    !onboardingWorkspace &&
    workspacesQuery.isSuccess &&
    workspaces.length === 0 &&
    eligibilityQuery.isError
  ) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-background px-4 text-center">
        <div className="w-full max-w-md space-y-4 rounded-2xl border border-border/80 bg-card p-6 surface-elevated">
          <BrandIcon className="mx-auto h-8 w-8" />
          <div className="space-y-1">
            <p className="text-sm font-semibold text-foreground">
              <Trans>Unable to check workspace eligibility</Trans>
            </p>
            <p className="text-xs text-muted-foreground">
              {eligibilityQuery.error instanceof Error
                ? eligibilityQuery.error.message
                : t`Check your connection and try again.`}
            </p>
          </div>
          <div className="flex items-center justify-center gap-2">
            <Button type="button" size="sm" onClick={() => void eligibilityQuery.refetch()}>
              <Trans>Retry</Trans>
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => void handleSignOut()}>
              <Trans>Sign out</Trans>
            </Button>
          </div>
        </div>
      </div>
    )
  }

  if (needsOnboarding) {
    return (
      <WorkspaceOnboardingFlow
        userEmail={userEmail}
        canCreate={eligibilityQuery.data?.canCreate ?? false}
        ineligibleReason={eligibilityQuery.data?.reason ?? null}
        createdWorkspace={onboardingWorkspace}
        onWorkspaceCreated={setOnboardingWorkspace}
        onComplete={() => {
          setOnboardingWorkspace(null)
          void queryClient.invalidateQueries({ queryKey: ['workspaces'] })
        }}
        onSignOut={() => void handleSignOut()}
      />
    )
  }

  const counts = inboxCountsQuery.data?.counts ?? EMPTY_COUNTS

  return (
    <WorkspaceProvider value={workspaceContextValue}>
      <div className="flex h-screen w-full flex-col overflow-hidden bg-background text-foreground lg:flex-row">
        <MobileNavBar
          activeInboxView={inboxMatch ? inboxView : null}
          workspaces={workspaces}
          currentWorkspace={currentWorkspace}
          counts={counts}
          userName={userName}
          userEmail={userEmail}
          canCreateWorkspace={eligibilityQuery.data?.canCreate ?? false}
          onCreateWorkspaceClick={() => setIsCreateWorkspaceOpen(true)}
          onSignedOut={handleSignOut}
        />

        <PrimaryRail
          activeDomain={activeDomain}
          hasSecondarySidebar={hasSecondarySidebar}
          openInboxCount={counts.my_inbox + counts.unassigned}
          workspaces={workspaces}
          currentWorkspace={currentWorkspace}
          wsStatus={wsStatus}
          userName={userName}
          userEmail={userEmail}
          canCreateWorkspace={eligibilityQuery.data?.canCreate ?? false}
          onCreateWorkspaceClick={() => setIsCreateWorkspaceOpen(true)}
          onSignedOut={handleSignOut}
        />

        <SecondarySidebar
          activeDomain={activeDomain}
          activeInboxView={inboxMatch ? inboxView : null}
          currentWorkspace={currentWorkspace}
          counts={counts}
          unreadByView={unreadCountsQuery.data?.byView}
          savedViews={savedViewsQuery.data?.views ?? []}
          teamsCount={teamsQuery.data?.teams.length ?? 0}
        />

        <RealtimeProvider value={realtimeContextValue}>
          <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            {showAnnouncement && announcement ? (
              <div
                className={
                  announcement.tone === 'destructive'
                    ? 'flex items-center justify-between gap-3 border-b border-destructive/30 bg-destructive-subtle/80 px-4 py-2 text-xs text-destructive'
                    : announcement.tone === 'warning'
                      ? 'flex items-center justify-between gap-3 border-b border-warning/30 bg-warning-subtle/80 px-4 py-2 text-xs text-warning'
                      : 'flex items-center justify-between gap-3 border-b border-info/30 bg-info-subtle/80 px-4 py-2 text-xs text-info'
                }
              >
                <span className="font-medium">{announcement.message}</span>
                <button
                  type="button"
                  onClick={() => {
                    setDismissedAnnouncementId(announcement.id)
                    try {
                      localStorage.setItem('subiza-dismissed-announcement', announcement.id)
                    } catch {
                      // Ignore storage failures
                    }
                  }}
                  className="cursor-pointer rounded px-2 py-0.5 text-xs underline opacity-80 hover:opacity-100"
                >
                  <Trans>Dismiss</Trans>
                </button>
              </div>
            ) : null}
            <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
              <Outlet />
            </div>
          </div>
        </RealtimeProvider>

        <CommandPalette
          activeView={inboxView}
          conversations={conversations}
          selectedConversation={selectedConversation}
          onUpdateStatus={(conversationId, status, snoozedUntil) =>
            updateConversationMutation.mutate({
              conversationId,
              data: { status, ...(snoozedUntil !== undefined ? { snoozedUntil } : {}) }
            })
          }
        />

        <ShortcutsModal />

        <Dialog
          open={isCreateWorkspaceOpen}
          onClose={() => setIsCreateWorkspaceOpen(false)}
          title={t`New Workspace`}
          description={t`Create an isolated support workspace with its own channels, AI settings, and knowledge base.`}
          maxWidth="md"
        >
          <CreateWorkspaceForm
            onCreated={() => setIsCreateWorkspaceOpen(false)}
            onCancel={() => setIsCreateWorkspaceOpen(false)}
          />
        </Dialog>
      </div>
    </WorkspaceProvider>
  )
}

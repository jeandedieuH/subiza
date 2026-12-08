import { Trans, useLingui } from '@lingui/react/macro'
import type { InboxViewCountsDto } from '@subiza/shared'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Outlet, useMatchRoute } from '@tanstack/react-router'
import { useEffect, useMemo, useState } from 'react'
import { CommandPalette } from '@/components/command-palette/command-palette'
import { ShortcutsModal } from '@/components/inbox/shortcuts-modal'
import { MobileNavBar } from '@/components/layout/mobile-nav-bar'
import { type NavDomainId, PRIMARY_DOMAINS } from '@/components/layout/navigation-config'
import { PrimaryRail } from '@/components/layout/primary-rail'
import { SecondarySidebar } from '@/components/layout/secondary-sidebar'
import { CreateWorkspaceForm } from '@/components/onboarding/create-workspace-form'
import { WorkspaceOnboardingFlow } from '@/components/onboarding/workspace-onboarding-flow'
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
      useInboxStore.getState().resetStore()
      queryClient.clear()
      onSignedOut()
    }
  }

  if (workspacesQuery.isSuccess && workspaces.length === 0) {
    return (
      <WorkspaceOnboardingFlow
        userEmail={userEmail}
        canCreate={eligibilityQuery.data?.canCreate ?? false}
        ineligibleReason={eligibilityQuery.data?.reason ?? null}
        onComplete={() => {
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

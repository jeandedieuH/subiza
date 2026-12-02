import type { InboxViewCountsDto } from '@subiza/shared'
import { useQuery } from '@tanstack/react-query'
import { Outlet, useMatchRoute } from '@tanstack/react-router'
import { useEffect, useMemo } from 'react'
import { CommandPalette } from '@/components/command-palette/command-palette'
import { LeftRail } from '@/components/inbox/left-rail'
import { ShortcutsModal } from '@/components/inbox/shortcuts-modal'
import { useUpdateConversationMutation } from '@/hooks/use-conversation-mutations'
import { useConversationsQuery } from '@/hooks/use-conversations-query'
import { useGlobalShortcuts } from '@/hooks/use-global-shortcuts'
import { useRealtimeSync } from '@/hooks/use-realtime'
import { fetchConversationDetail, fetchTeams, fetchWorkspaces } from '@/lib/api'
import { useAppAuth } from '@/lib/app-auth-context'
import { authClient } from '@/lib/auth-client'
import { DEFAULT_INBOX_VIEW, isInboxView } from '@/lib/inbox-views'
import { RealtimeProvider } from '@/lib/realtime-context'
import { WorkspaceProvider } from '@/lib/workspace-context'
import { useInboxStore } from '@/stores/inbox-store'
import { useUiStore } from '@/stores/ui-store'

const EMPTY_COUNTS: InboxViewCountsDto = {
  my_inbox: 0,
  unassigned: 0,
  pending_ai: 0,
  snoozed: 0,
  all_open: 0,
  resolved: 0
}

export function AppShell() {
  const { userName, userEmail, onSignedOut } = useAppAuth()
  const { activeWorkspaceId, setActiveWorkspaceId } = useUiStore()
  const searchQuery = useInboxStore((state) => state.searchQuery)
  const matchRoute = useMatchRoute()
  useGlobalShortcuts()

  const inboxMatch = matchRoute({
    to: '/inbox/$view/{-$conversationId}',
    fuzzy: true
  })
  const inboxView =
    inboxMatch && isInboxView(inboxMatch.view) ? inboxMatch.view : DEFAULT_INBOX_VIEW
  const selectedConversationId = inboxMatch ? (inboxMatch.conversationId ?? null) : null

  const workspacesQuery = useQuery({
    queryKey: ['workspaces'],
    queryFn: fetchWorkspaces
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
    await authClient.signOut()
    onSignedOut()
  }

  return (
    <WorkspaceProvider value={workspaceContextValue}>
      <div className="flex h-screen w-full overflow-hidden bg-background text-foreground">
        <LeftRail
          workspaces={workspaces}
          currentWorkspace={currentWorkspace}
          counts={inboxCountsQuery.data?.counts ?? EMPTY_COUNTS}
          teamsCount={teamsQuery.data?.teams.length ?? 0}
          userName={userName}
          userEmail={userEmail}
          onSignedOut={handleSignOut}
        />
        <RealtimeProvider value={realtimeContextValue}>
          <Outlet />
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
      </div>
    </WorkspaceProvider>
  )
}

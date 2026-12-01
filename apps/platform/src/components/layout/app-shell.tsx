import type { InboxViewCountsDto } from '@subiza/shared'
import { useQuery } from '@tanstack/react-query'
import { useCallback, useEffect } from 'react'
import { CommandPalette } from '@/components/command-palette/command-palette'
import { ConversationList } from '@/components/inbox/conversation-list'
import { LeftRail } from '@/components/inbox/left-rail'
import { ShortcutsModal } from '@/components/inbox/shortcuts-modal'
import { TeamsPanel } from '@/components/inbox/teams-panel'
import { TimelinePane } from '@/components/inbox/timeline-pane'
import { EmailChannelsPanel } from '@/components/settings/email-channels-panel'
import { ContactInspector } from '@/components/sidebar/contact-inspector'
import {
  useSendMessageMutation,
  useUpdateConversationMutation
} from '@/hooks/use-conversation-mutations'
import { useInboxShortcuts } from '@/hooks/use-inbox-shortcuts'
import { useRealtimeSync } from '@/hooks/use-realtime'
import {
  fetchConversationDetail,
  fetchConversations,
  fetchTeams,
  fetchWorkspaceMembers,
  fetchWorkspaces
} from '@/lib/api'
import { authClient } from '@/lib/auth-client'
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

export function AppShell({
  userId,
  userEmail,
  userName,
  onSignedOut
}: {
  userId: string
  userEmail: string
  userName: string
  onSignedOut: () => void
}) {
  const { activeWorkspaceId, setActiveWorkspaceId } = useUiStore()
  const {
    activeView,
    activeSection,
    searchQuery,
    selectedConversationId,
    isInspectorOpen,
    setSelectedConversationId,
    setLastSeq
  } = useInboxStore()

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

  const membersQuery = useQuery({
    queryKey: ['members', workspaceId],
    queryFn: () => fetchWorkspaceMembers(workspaceId ?? ''),
    enabled: Boolean(workspaceId)
  })

  const conversationsQuery = useQuery({
    queryKey: ['conversations', workspaceId, activeView, searchQuery],
    queryFn: () =>
      fetchConversations({
        workspaceId: workspaceId ?? '',
        view: activeView,
        search: searchQuery
      }),
    enabled: Boolean(workspaceId)
  })

  useEffect(() => {
    if (conversationsQuery.data?.lastSeq) {
      setLastSeq(conversationsQuery.data.lastSeq)
    }
  }, [conversationsQuery.data?.lastSeq, setLastSeq])

  const conversations = conversationsQuery.data?.conversations ?? []
  const selectedConversation = conversations.find((c) => c.id === selectedConversationId) ?? null

  const detailQuery = useQuery({
    queryKey: ['conversation', workspaceId, selectedConversationId],
    queryFn: () =>
      fetchConversationDetail({
        workspaceId: workspaceId ?? '',
        conversationId: selectedConversationId ?? ''
      }),
    enabled: Boolean(workspaceId && selectedConversationId)
  })

  const activeConversation = detailQuery.data?.conversation ?? selectedConversation
  const { sendTyping } = useRealtimeSync(workspaceId)

  const sendMessageMutation = useSendMessageMutation({
    workspaceId: workspaceId ?? '',
    conversationId: selectedConversationId ?? '',
    currentUserName: userName
  })

  const updateConversationMutation = useUpdateConversationMutation({
    workspaceId: workspaceId ?? ''
  })

  const handleResolveSelected = useCallback(
    (conversationId: string) => {
      updateConversationMutation.mutate({
        conversationId,
        data: { status: 'resolved', snoozedUntil: null }
      })
    },
    [updateConversationMutation]
  )

  const handleSnoozeSelected = useCallback(
    (conversationId: string) => {
      updateConversationMutation.mutate({
        conversationId,
        data: {
          status: 'snoozed',
          snoozedUntil: new Date(Date.now() + 60 * 60 * 1000).toISOString()
        }
      })
    },
    [updateConversationMutation]
  )

  useInboxShortcuts({
    conversations,
    onResolveSelected: handleResolveSelected,
    onSnoozeSelected: handleSnoozeSelected
  })

  // Auto-select first conversation when current list updates and nothing is selected
  useEffect(() => {
    if (!selectedConversationId && conversations[0]) {
      setSelectedConversationId(conversations[0].id)
    }
  }, [conversations, selectedConversationId, setSelectedConversationId])

  async function handleSignOut() {
    await authClient.signOut()
    onSignedOut()
  }

  return (
    <div className="flex h-screen w-full overflow-hidden bg-bg-canvas text-text-primary">
      <LeftRail
        workspaces={workspaces}
        currentWorkspace={currentWorkspace}
        counts={conversationsQuery.data?.counts ?? EMPTY_COUNTS}
        teamsCount={teamsQuery.data?.teams.length ?? 0}
        userName={userName}
        userEmail={userEmail}
        onSignedOut={handleSignOut}
      />

      {activeSection === 'teams' ? (
        <TeamsPanel workspaceId={workspaceId} teams={teamsQuery.data?.teams ?? []} />
      ) : activeSection === 'channels' ? (
        <EmailChannelsPanel workspaceId={workspaceId} />
      ) : (
        <>
          <ConversationList
            conversations={conversations}
            isLoading={conversationsQuery.isLoading}
          />
          <TimelinePane
            workspaceId={workspaceId ?? ''}
            conversation={activeConversation}
            events={detailQuery.data?.events ?? []}
            members={membersQuery.data?.members ?? []}
            currentUserId={userId}
            isLoading={detailQuery.isLoading}
            isSending={sendMessageMutation.isPending}
            onSendMessage={async (input) => {
              if (!selectedConversationId || !workspaceId) return
              await sendMessageMutation.mutateAsync(input)
            }}
            onUpdateConversation={(data) => {
              if (!activeConversation || !workspaceId) return
              updateConversationMutation.mutate({
                conversationId: activeConversation.id,
                data
              })
            }}
            onTypingChange={(isTyping) => {
              if (selectedConversationId) sendTyping(selectedConversationId, isTyping)
            }}
          />
          {isInspectorOpen && workspaceId ? (
            <ContactInspector
              workspaceId={workspaceId}
              conversation={activeConversation}
              contact={detailQuery.data?.contact ?? null}
              onUpdateTags={(tags) => {
                if (!activeConversation) return
                updateConversationMutation.mutate({
                  conversationId: activeConversation.id,
                  data: { tags }
                })
              }}
            />
          ) : null}
        </>
      )}

      <CommandPalette
        conversations={conversations}
        selectedConversation={activeConversation}
        onUpdateStatus={(conversationId, status, snoozedUntil) =>
          updateConversationMutation.mutate({
            conversationId,
            data: { status, ...(snoozedUntil !== undefined ? { snoozedUntil } : {}) }
          })
        }
      />
      <ShortcutsModal />
    </div>
  )
}

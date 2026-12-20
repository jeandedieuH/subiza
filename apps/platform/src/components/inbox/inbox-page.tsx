import { Trans } from '@lingui/react/macro'
import type { InboxView } from '@subiza/shared'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useCallback, useEffect } from 'react'
import { ConversationList } from '@/components/inbox/conversation-list'
import { TimelinePane } from '@/components/inbox/timeline-pane'
import { ContactInspector } from '@/components/sidebar/contact-inspector'
import { CopilotTab } from '@/components/sidebar/copilot-tab'
import {
  useSendMessageMutation,
  useUpdateConversationMutation
} from '@/hooks/use-conversation-mutations'
import { useConversationsQuery } from '@/hooks/use-conversations-query'
import { useInboxShortcuts } from '@/hooks/use-inbox-shortcuts'
import {
  fetchConversationDetail,
  fetchWorkspaceLabels,
  fetchWorkspaceMembers,
  markConversationRead
} from '@/lib/api'
import { useAppAuth } from '@/lib/app-auth-context'
import { useRealtime } from '@/lib/realtime-context'
import { useWorkspace } from '@/lib/workspace-context'
import { useInboxStore } from '@/stores/inbox-store'

export function InboxPage({
  view,
  conversationId
}: {
  view: InboxView
  conversationId?: string | undefined
}) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { workspaceId, teams } = useWorkspace()
  const { userId, userName } = useAppAuth()
  const {
    searchQuery,
    activeFilters,
    sortBy,
    sortDir,
    isInspectorOpen,
    rightSidebarTab,
    setRightSidebarTab,
    setLastSeq,
    setAssignMenuOpen,
    setSnoozeMenuOpen
  } = useInboxStore()

  const membersQuery = useQuery({
    queryKey: ['members', workspaceId],
    queryFn: () => fetchWorkspaceMembers(workspaceId ?? ''),
    enabled: Boolean(workspaceId)
  })

  const labelsQuery = useQuery({
    queryKey: ['workspace-labels', workspaceId],
    queryFn: () => fetchWorkspaceLabels(workspaceId ?? ''),
    enabled: Boolean(workspaceId)
  })

  const conversationsQuery = useConversationsQuery({
    workspaceId,
    view,
    searchQuery,
    filters: activeFilters,
    sortBy,
    sortDir
  })

  useEffect(() => {
    if (workspaceId && conversationsQuery.data?.lastSeq) {
      setLastSeq(workspaceId, conversationsQuery.data.lastSeq)
    }
  }, [conversationsQuery.data?.lastSeq, setLastSeq, workspaceId])

  const conversations = conversationsQuery.data?.conversations ?? []
  const selectedConversation = conversations.find((c) => c.id === conversationId) ?? null

  const detailQuery = useQuery({
    queryKey: ['conversation', workspaceId, conversationId],
    queryFn: () =>
      fetchConversationDetail({
        workspaceId: workspaceId ?? '',
        conversationId: conversationId ?? ''
      }),
    enabled: Boolean(workspaceId && conversationId)
  })

  const activeConversation = detailQuery.data?.conversation ?? selectedConversation
  const { sendTyping } = useRealtime()

  const sendMessageMutation = useSendMessageMutation({
    workspaceId: workspaceId ?? '',
    conversationId: conversationId ?? '',
    currentUserName: userName
  })

  const updateConversationMutation = useUpdateConversationMutation({
    workspaceId: workspaceId ?? ''
  })

  const handleResolveSelected = useCallback(
    (selectedId: string) => {
      updateConversationMutation.mutate({
        conversationId: selectedId,
        data: { status: 'resolved', snoozedUntil: null }
      })
    },
    [updateConversationMutation]
  )

  const handleSnoozeSelected = useCallback(
    (selectedId: string) => {
      updateConversationMutation.mutate({
        conversationId: selectedId,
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
    activeView: view,
    selectedConversationId: conversationId ?? null,
    onResolveSelected: handleResolveSelected,
    onSnoozeSelected: handleSnoozeSelected
  })

  useEffect(() => {
    if (!workspaceId || !conversationId || !detailQuery.data?.conversation) return
    const latestSeq = detailQuery.data.events.at(-1)?.seqNum
    void markConversationRead(workspaceId, conversationId, latestSeq)
      .then(() => {
        void queryClient.invalidateQueries({ queryKey: ['inbox-unread-counts', workspaceId] })
      })
      .catch(() => undefined)
  }, [
    conversationId,
    detailQuery.data?.conversation,
    detailQuery.data?.events,
    queryClient,
    workspaceId
  ])

  // Keep conversation menus scoped to the conversation they were opened for.
  useEffect(() => {
    if (!conversationId) return
    setAssignMenuOpen(false)
    setSnoozeMenuOpen(false)
  }, [conversationId, setAssignMenuOpen, setSnoozeMenuOpen])

  // Auto-select the top thread on desktop split-view so the timeline is immediately useful;
  // skip on narrow screens so mobile users can browse the list and tap back cleanly.
  useEffect(() => {
    if (conversationId || !conversations[0]) return
    if (typeof window !== 'undefined' && window.innerWidth < 768) return

    void navigate({
      to: '/inbox/$view/{-$conversationId}',
      params: { view, conversationId: conversations[0].id },
      replace: true
    })
  }, [conversationId, conversations, navigate, view])

  return (
    <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
      <ConversationList
        workspaceId={workspaceId ?? ''}
        conversations={conversations}
        isLoading={conversationsQuery.isLoading}
        activeView={view}
        selectedConversationId={conversationId ?? null}
        members={membersQuery.data?.members ?? []}
        teams={teams}
        labels={labelsQuery.data?.labels ?? []}
      />
      <TimelinePane
        workspaceId={workspaceId ?? ''}
        activeView={view}
        conversation={activeConversation}
        contactLocale={detailQuery.data?.contact?.locale ?? 'en'}
        events={detailQuery.data?.events ?? []}
        members={membersQuery.data?.members ?? []}
        currentUserId={userId}
        isLoading={detailQuery.isLoading}
        isSending={sendMessageMutation.isPending}
        onSendMessage={async (input) => {
          if (!conversationId || !workspaceId) return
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
          if (conversationId) sendTyping(conversationId, isTyping)
        }}
      />
      {isInspectorOpen && workspaceId ? (
        <div className="hidden xl:flex w-78 shrink-0 flex-col border-s border-border/80 bg-card/55">
          <div className="flex h-11 shrink-0 items-center gap-1 border-b border-border/80 px-3">
            <button
              type="button"
              onClick={() => setRightSidebarTab('inspector')}
              className={`flex-1 cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                rightSidebarTab === 'inspector'
                  ? 'bg-accent text-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Trans comment="Right sidebar tab showing contact and thread details">Details</Trans>
            </button>
            <button
              type="button"
              data-testid="copilot-tab-trigger"
              onClick={() => setRightSidebarTab('copilot')}
              className={`flex-1 cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                rightSidebarTab === 'copilot'
                  ? 'bg-accent text-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Trans comment="Right sidebar tab for AI Copilot assistant">Copilot</Trans>
            </button>
          </div>
          {rightSidebarTab === 'copilot' ? (
            <CopilotTab workspaceId={workspaceId} conversationId={activeConversation?.id ?? null} />
          ) : (
            <ContactInspector
              workspaceId={workspaceId}
              conversation={activeConversation}
              contact={detailQuery.data?.contact ?? null}
              embedded
              onUpdateConversation={(data) => {
                if (!activeConversation) return
                updateConversationMutation.mutate({
                  conversationId: activeConversation.id,
                  data
                })
              }}
              onUpdateTags={(tags) => {
                if (!activeConversation) return
                updateConversationMutation.mutate({
                  conversationId: activeConversation.id,
                  data: { tags }
                })
              }}
            />
          )}
        </div>
      ) : null}
    </div>
  )
}

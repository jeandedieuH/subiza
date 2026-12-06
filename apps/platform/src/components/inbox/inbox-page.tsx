import type { InboxView } from '@subiza/shared'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useCallback, useEffect } from 'react'
import { ConversationList } from '@/components/inbox/conversation-list'
import { TimelinePane } from '@/components/inbox/timeline-pane'
import { ContactInspector } from '@/components/sidebar/contact-inspector'
import {
  useSendMessageMutation,
  useUpdateConversationMutation
} from '@/hooks/use-conversation-mutations'
import { useConversationsQuery } from '@/hooks/use-conversations-query'
import { useInboxShortcuts } from '@/hooks/use-inbox-shortcuts'
import { fetchConversationDetail, fetchWorkspaceMembers } from '@/lib/api'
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
  const { workspaceId } = useWorkspace()
  const { userId, userName } = useAppAuth()
  const { searchQuery, isInspectorOpen, setLastSeq, setAssignMenuOpen, setSnoozeMenuOpen } =
    useInboxStore()

  const membersQuery = useQuery({
    queryKey: ['members', workspaceId],
    queryFn: () => fetchWorkspaceMembers(workspaceId ?? ''),
    enabled: Boolean(workspaceId)
  })

  const conversationsQuery = useConversationsQuery({
    workspaceId,
    view,
    searchQuery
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
        conversations={conversations}
        isLoading={conversationsQuery.isLoading}
        activeView={view}
        selectedConversationId={conversationId ?? null}
      />
      <TimelinePane
        workspaceId={workspaceId ?? ''}
        activeView={view}
        conversation={activeConversation}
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
    </div>
  )
}

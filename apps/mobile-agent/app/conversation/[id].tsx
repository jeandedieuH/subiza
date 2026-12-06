import type { UpdateConversationInput } from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Stack, useLocalSearchParams, useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { KeyboardAvoidingView } from 'react-native-keyboard-controller'
import { ConversationActionsSheet } from '../../src/components/conversation/conversation-actions-sheet'
import { ConversationComposer } from '../../src/components/conversation/conversation-composer'
import { MessageTimeline } from '../../src/components/conversation/message-timeline'
import { AppIcon } from '../../src/components/ui/icon'
import { ErrorState, SkeletonRows } from '../../src/components/ui/state-view'
import {
  approveMcpTool,
  type ConversationDetailResponse,
  fetchConversationDetail,
  fetchLabels,
  fetchMacros,
  fetchMcpApprovals,
  fetchTeams,
  fetchWorkspaceMembers,
  generateCopilotDraft,
  markConversationRead,
  rejectMcpTool,
  runMacro,
  sendConversationMessage,
  updateConversation
} from '../../src/lib/api-client'
import { useAgentRealtime } from '../../src/lib/realtime'
import { useThemeColors } from '../../src/lib/theme'
import { useInboxStore } from '../../src/stores/inbox-store'
import { useSessionStore } from '../../src/stores/session-store'

export default function ConversationDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const conversationId = Array.isArray(id) ? (id[0] ?? '') : (id ?? '')
  const router = useRouter()
  const colors = useThemeColors()
  const queryClient = useQueryClient()

  const activeWorkspaceId = useSessionStore((s) => s.activeWorkspaceId)
  const typers = useInboxStore((s) => s.typersByConversation[conversationId] ?? [])
  const replyTarget = useInboxStore((s) => s.replyingToByConversation[conversationId] ?? null)
  const setReplyingTo = useInboxStore((s) => s.setReplyingTo)
  const draftText = useInboxStore((s) => s.draftsByConversation[conversationId] ?? '')
  const setDraft = useInboxStore((s) => s.setDraft)

  const [actionsOpen, setActionsOpen] = useState(false)
  const [busyApprovalId, setBusyApprovalId] = useState<string | null>(null)
  const [headerHeight, setHeaderHeight] = useState(92)

  // Publish `presence.viewing` for this active conversation over `/ws/agent`.
  useAgentRealtime(conversationId)

  const detailQuery = useQuery({
    queryKey: ['conversation', activeWorkspaceId, conversationId],
    queryFn: () => fetchConversationDetail(activeWorkspaceId as string, conversationId),
    enabled: Boolean(activeWorkspaceId && conversationId)
  })

  const approvalsQuery = useQuery({
    queryKey: ['mcp-approvals', activeWorkspaceId, conversationId],
    queryFn: () => fetchMcpApprovals(activeWorkspaceId as string, conversationId),
    enabled: Boolean(activeWorkspaceId && conversationId)
  })

  const membersQuery = useQuery({
    queryKey: ['members', activeWorkspaceId],
    queryFn: () => fetchWorkspaceMembers(activeWorkspaceId as string),
    enabled: Boolean(activeWorkspaceId)
  })

  const teamsQuery = useQuery({
    queryKey: ['teams', activeWorkspaceId],
    queryFn: () => fetchTeams(activeWorkspaceId as string),
    enabled: Boolean(activeWorkspaceId)
  })

  const labelsQuery = useQuery({
    queryKey: ['labels', activeWorkspaceId],
    queryFn: () => fetchLabels(activeWorkspaceId as string),
    enabled: Boolean(activeWorkspaceId)
  })

  const macrosQuery = useQuery({
    queryKey: ['macros', activeWorkspaceId],
    queryFn: () => fetchMacros(activeWorkspaceId as string),
    enabled: Boolean(activeWorkspaceId)
  })

  // Mark conversation read whenever the latest sequence advances while open.
  const lastSeq = detailQuery.data?.lastSeq
  useEffect(() => {
    if (!activeWorkspaceId || !conversationId || lastSeq === undefined) return
    void markConversationRead(activeWorkspaceId, conversationId, lastSeq).catch(() => {})
  }, [activeWorkspaceId, conversationId, lastSeq])

  const sendMutation = useMutation({
    mutationFn: (payload: {
      bodyMarkdown: string
      visibility: 'public' | 'internal'
      attachmentIds: string[]
      replyToEventId?: string
    }) => sendConversationMessage(activeWorkspaceId as string, conversationId, payload),
    onSuccess: ({ event, conversation }) => {
      queryClient.setQueryData<ConversationDetailResponse>(
        ['conversation', activeWorkspaceId, conversationId],
        (prev) => {
          if (!prev) return prev
          const hasEvent = prev.events.some((e) => e.id === event.id)
          return {
            ...prev,
            conversation,
            events: hasEvent ? prev.events : [...prev.events, event],
            lastSeq: Math.max(prev.lastSeq, event.seqNum)
          }
        }
      )
      void queryClient.invalidateQueries({ queryKey: ['conversations', activeWorkspaceId] })
    }
  })

  const updateMutation = useMutation({
    mutationFn: (patch: UpdateConversationInput) =>
      updateConversation(activeWorkspaceId as string, conversationId, patch),
    onSuccess: ({ conversation }) => {
      queryClient.setQueryData<ConversationDetailResponse>(
        ['conversation', activeWorkspaceId, conversationId],
        (prev) => (prev ? { ...prev, conversation } : prev)
      )
      void queryClient.invalidateQueries({ queryKey: ['conversations', activeWorkspaceId] })
    }
  })

  const copilotMutation = useMutation({
    mutationFn: () => generateCopilotDraft(activeWorkspaceId as string, conversationId),
    onSuccess: (draft) => {
      setDraft(conversationId, draft.draftMarkdown)
    }
  })

  const macroMutation = useMutation({
    mutationFn: (macroId: string) => runMacro(activeWorkspaceId as string, macroId, conversationId),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ['conversation', activeWorkspaceId, conversationId]
      })
      void queryClient.invalidateQueries({ queryKey: ['conversations', activeWorkspaceId] })
    }
  })

  const handleMcpDecision = async (approvalId: string, decision: 'approve' | 'reject') => {
    if (!activeWorkspaceId) return
    setBusyApprovalId(approvalId)
    try {
      if (decision === 'approve') {
        await approveMcpTool(activeWorkspaceId, approvalId)
      } else {
        await rejectMcpTool(activeWorkspaceId, approvalId)
      }
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ['mcp-approvals', activeWorkspaceId, conversationId]
        }),
        queryClient.invalidateQueries({
          queryKey: ['conversation', activeWorkspaceId, conversationId]
        })
      ])
    } finally {
      setBusyApprovalId(null)
    }
  }

  const conversation = detailQuery.data?.conversation
  const contact = detailQuery.data?.contact
  const contactName =
    contact?.name ?? conversation?.contactName ?? contact?.primaryEmail ?? 'Conversation'
  const isResolved = conversation?.status === 'resolved'

  return (
    <View
      className="flex-1 bg-background"
      onLayout={(evt) => {
        // Track top offset for accurate KeyboardAvoidingView padding when navigation header height varies.
        if (evt.nativeEvent.layout.y > 0) {
          setHeaderHeight(evt.nativeEvent.layout.y)
        }
      }}
    >
      <Stack.Screen
        options={{
          headerTitle: () => (
            <Pressable
              onPress={() => {
                if (contact?.id) router.push(`/contact/${contact.id}`)
              }}
              className="items-center max-w-52"
            >
              <Text numberOfLines={1} className="text-[15px] font-semibold text-foreground">
                {contactName}
              </Text>
              <Text numberOfLines={1} className="text-[11px] text-muted-foreground">
                {typers.length > 0
                  ? `${typers[0]?.name ?? 'Someone'} is typing...`
                  : conversation?.subject || contact?.primaryEmail || conversation?.channel || ''}
              </Text>
            </Pressable>
          ),
          headerRight: () =>
            conversation ? (
              <View className="flex-row items-center gap-2">
                <Pressable
                  onPress={() =>
                    void updateMutation.mutateAsync({
                      status: isResolved ? 'open' : 'resolved'
                    })
                  }
                  hitSlop={8}
                  accessibilityLabel={isResolved ? 'Reopen conversation' : 'Resolve conversation'}
                  className="h-8 w-8 items-center justify-center rounded-full bg-muted"
                >
                  <AppIcon
                    sf={isResolved ? 'arrow.uturn.backward' : 'checkmark'}
                    android={isResolved ? 'refresh' : 'checkmark'}
                    size={16}
                    color={isResolved ? colors.foreground : colors.success}
                  />
                </Pressable>
                <Pressable
                  onPress={() => setActionsOpen(true)}
                  hitSlop={8}
                  accessibilityLabel="Conversation actions"
                  className="h-8 w-8 items-center justify-center rounded-full bg-muted"
                >
                  <AppIcon
                    sf="ellipsis"
                    android="ellipsis-horizontal"
                    size={16}
                    color={colors.foreground}
                  />
                </Pressable>
              </View>
            ) : null
        }}
      />

      {detailQuery.isLoading ? (
        <SkeletonRows count={5} />
      ) : detailQuery.isError || !detailQuery.data || !conversation ? (
        <ErrorState
          message={
            detailQuery.error instanceof Error
              ? detailQuery.error.message
              : 'Could not load conversation.'
          }
          onRetry={() => void detailQuery.refetch()}
        />
      ) : (
        <KeyboardAvoidingView
          behavior="padding"
          keyboardVerticalOffset={headerHeight}
          style={{ flex: 1 }}
        >
          <MessageTimeline
            events={detailQuery.data.events}
            approvals={approvalsQuery.data?.approvals ?? []}
            busyApprovalId={busyApprovalId}
            onQuoteReply={(event) =>
              setReplyingTo(conversationId, {
                eventId: event.id,
                authorName: event.actorName || 'Message',
                previewText: event.bodyMarkdown || 'Attachment'
              })
            }
            onApproveMcp={(approvalId) => void handleMcpDecision(approvalId, 'approve')}
            onRejectMcp={(approvalId) => void handleMcpDecision(approvalId, 'reject')}
          />

          <ConversationComposer
            workspaceId={activeWorkspaceId as string}
            value={draftText}
            onChangeText={(text) => setDraft(conversationId, text)}
            replyTarget={replyTarget}
            onClearReplyTarget={() => setReplyingTo(conversationId, null)}
            macros={macrosQuery.data?.macros ?? []}
            members={membersQuery.data?.members ?? []}
            isSending={sendMutation.isPending}
            isGeneratingCopilot={copilotMutation.isPending}
            onSend={async (payload) => {
              await sendMutation.mutateAsync(payload)
            }}
            onRunMacro={async (macro) => {
              await macroMutation.mutateAsync(macro.id)
            }}
            onGenerateCopilot={async () => {
              await copilotMutation.mutateAsync()
            }}
          />
        </KeyboardAvoidingView>
      )}

      {conversation ? (
        <ConversationActionsSheet
          visible={actionsOpen}
          conversation={conversation}
          members={membersQuery.data?.members ?? []}
          teams={teamsQuery.data?.teams ?? []}
          labels={labelsQuery.data?.labels ?? []}
          isUpdating={updateMutation.isPending}
          onClose={() => setActionsOpen(false)}
          onUpdate={async (patch) => {
            await updateMutation.mutateAsync(patch)
          }}
          onOpenContact={() => {
            if (contact?.id) router.push(`/contact/${contact.id}`)
          }}
        />
      ) : null}
    </View>
  )
}

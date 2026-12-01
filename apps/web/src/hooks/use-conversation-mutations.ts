import type { CreateMessageInput, TimelineEventDto, UpdateConversationInput } from '@subiza/shared'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  type ConversationDetailResponse,
  type ConversationListResponse,
  sendConversationMessage,
  updateConversation
} from '@/lib/api'

export function useSendMessageMutation({
  workspaceId,
  conversationId,
  currentUserName
}: {
  workspaceId: string
  conversationId: string
  currentUserName: string
}) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (data: CreateMessageInput) =>
      sendConversationMessage({ workspaceId, conversationId, data }),

    onMutate: async (data) => {
      const detailKey = ['conversation', workspaceId, conversationId]
      await queryClient.cancelQueries({ queryKey: detailKey })
      const previous = queryClient.getQueryData<ConversationDetailResponse>(detailKey)

      if (previous) {
        const optimisticEvent: TimelineEventDto = {
          id: `optimistic-${Date.now()}`,
          workspaceId,
          conversationId,
          seqNum: previous.lastSeq + 0.1,
          actorType: 'agent',
          actorId: null,
          actorName: currentUserName,
          eventType: data.visibility === 'internal' ? 'internal_note' : 'message',
          visibility: data.visibility ?? 'public',
          bodyMarkdown: data.bodyMarkdown,
          attachments: [],
          channelMeta: {},
          createdAt: new Date().toISOString()
        }

        queryClient.setQueryData<ConversationDetailResponse>(detailKey, {
          ...previous,
          events: [...previous.events, optimisticEvent]
        })
      }

      return { previous }
    },

    onError: (_err, _vars, context) => {
      if (context?.previous) {
        queryClient.setQueryData(['conversation', workspaceId, conversationId], context.previous)
      }
    },

    onSuccess: (result) => {
      queryClient.setQueryData<ConversationDetailResponse>(
        ['conversation', workspaceId, conversationId],
        (prev) => {
          if (!prev) return prev
          const withoutOptimistic = prev.events.filter((e) => !e.id.startsWith('optimistic-'))
          const exists = withoutOptimistic.some((e) => e.id === result.event.id)
          return {
            ...prev,
            conversation: result.conversation,
            events: exists ? withoutOptimistic : [...withoutOptimistic, result.event],
            lastSeq: Math.max(prev.lastSeq, result.event.seqNum)
          }
        }
      )
    },

    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['conversations', workspaceId] })
    }
  })
}

export function useUpdateConversationMutation({ workspaceId }: { workspaceId: string }) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (input: { conversationId: string; data: UpdateConversationInput }) =>
      updateConversation({ workspaceId, conversationId: input.conversationId, data: input.data }),

    onMutate: async ({ conversationId, data }) => {
      const detailKey = ['conversation', workspaceId, conversationId]
      await queryClient.cancelQueries({ queryKey: detailKey })
      await queryClient.cancelQueries({ queryKey: ['conversations', workspaceId] })

      const prevDetail = queryClient.getQueryData<ConversationDetailResponse>(detailKey)
      const prevLists = queryClient.getQueriesData<ConversationListResponse>({
        queryKey: ['conversations', workspaceId]
      })

      if (prevDetail) {
        queryClient.setQueryData<ConversationDetailResponse>(detailKey, {
          ...prevDetail,
          conversation: {
            ...prevDetail.conversation,
            ...(data.status !== undefined ? { status: data.status } : {}),
            ...(data.priority !== undefined ? { priority: data.priority } : {}),
            ...(data.assigneeId !== undefined ? { assigneeId: data.assigneeId } : {}),
            ...(data.tags !== undefined ? { tags: data.tags } : {}),
            ...(data.snoozedUntil !== undefined ? { snoozedUntil: data.snoozedUntil } : {})
          }
        })
      }

      queryClient.setQueriesData<ConversationListResponse>(
        { queryKey: ['conversations', workspaceId] },
        (old) => {
          if (!old) return old
          return {
            ...old,
            conversations: old.conversations.map((conv) =>
              conv.id === conversationId
                ? {
                    ...conv,
                    ...(data.status !== undefined ? { status: data.status } : {}),
                    ...(data.priority !== undefined ? { priority: data.priority } : {}),
                    ...(data.assigneeId !== undefined ? { assigneeId: data.assigneeId } : {}),
                    ...(data.tags !== undefined ? { tags: data.tags } : {}),
                    ...(data.snoozedUntil !== undefined ? { snoozedUntil: data.snoozedUntil } : {})
                  }
                : conv
            )
          }
        }
      )

      return { prevDetail, prevLists, conversationId }
    },

    onError: (_err, _vars, context) => {
      if (context?.prevDetail) {
        queryClient.setQueryData(
          ['conversation', workspaceId, context.conversationId],
          context.prevDetail
        )
      }
      if (context?.prevLists) {
        for (const [key, data] of context.prevLists) {
          queryClient.setQueryData(key, data)
        }
      }
    },

    onSuccess: (result, vars) => {
      queryClient.setQueryData<ConversationDetailResponse>(
        ['conversation', workspaceId, vars.conversationId],
        (prev) => {
          if (!prev) return prev
          const seen = new Set(prev.events.map((e) => e.id))
          const merged = [...prev.events]
          for (const evt of result.events) {
            if (!seen.has(evt.id)) merged.push(evt)
          }
          return {
            ...prev,
            conversation: result.conversation,
            events: merged.sort((a, b) => a.seqNum - b.seqNum)
          }
        }
      )
    },

    onSettled: (_data, _err, vars) => {
      void queryClient.invalidateQueries({ queryKey: ['conversations', workspaceId] })
      void queryClient.invalidateQueries({
        queryKey: ['conversation', workspaceId, vars.conversationId]
      })
    }
  })
}

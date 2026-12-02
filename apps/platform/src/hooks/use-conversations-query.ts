import type { InboxView } from '@subiza/shared'
import { useQuery } from '@tanstack/react-query'
import { fetchConversations } from '@/lib/api'

export function useConversationsQuery({
  workspaceId,
  view,
  searchQuery
}: {
  workspaceId: string | null
  view: InboxView
  searchQuery: string
}) {
  return useQuery({
    queryKey: ['conversations', workspaceId, view, searchQuery],
    queryFn: () =>
      fetchConversations({
        workspaceId: workspaceId ?? '',
        view,
        search: searchQuery
      }),
    enabled: Boolean(workspaceId)
  })
}

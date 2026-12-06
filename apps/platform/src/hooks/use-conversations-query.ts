import type { InboxView, SavedViewFilters } from '@subiza/shared'
import { useQuery } from '@tanstack/react-query'
import { fetchConversations } from '@/lib/api'

export function useConversationsQuery({
  workspaceId,
  view,
  searchQuery,
  filters,
  sortBy,
  sortDir
}: {
  workspaceId: string | null
  view: InboxView
  searchQuery: string
  filters?: SavedViewFilters | undefined
  sortBy?: 'last_event_at' | 'created_at' | 'priority' | undefined
  sortDir?: 'asc' | 'desc' | undefined
}) {
  return useQuery({
    queryKey: ['conversations', workspaceId, view, searchQuery, filters ?? {}, sortBy, sortDir],
    queryFn: () =>
      fetchConversations({
        workspaceId: workspaceId ?? '',
        view,
        search: searchQuery,
        filters,
        sortBy,
        sortDir
      }),
    enabled: Boolean(workspaceId)
  })
}

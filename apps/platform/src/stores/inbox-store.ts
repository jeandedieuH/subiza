import type { PresenceUserDto, SavedViewFilters } from '@subiza/shared'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type ComposerMode = 'reply' | 'note'
export type WsConnectionStatus = 'connecting' | 'connected' | 'disconnected'

export interface ConversationPresenceState {
  viewers: PresenceUserDto[]
  typers: PresenceUserDto[]
}

const MAX_DRAFT_CONVERSATIONS = 50

function pruneDrafts(
  drafts: Record<string, { replyHtml: string; noteHtml: string }>
): Record<string, { replyHtml: string; noteHtml: string }> {
  const keys = Object.keys(drafts)
  if (keys.length <= MAX_DRAFT_CONVERSATIONS) return drafts
  const next: Record<string, { replyHtml: string; noteHtml: string }> = {}
  for (const key of keys.slice(-MAX_DRAFT_CONVERSATIONS)) {
    const val = drafts[key]
    if (val) next[key] = val
  }
  return next
}

interface InboxState {
  searchQuery: string
  activeFilters: SavedViewFilters
  sortBy: 'last_event_at' | 'created_at' | 'priority'
  sortDir: 'asc' | 'desc'
  selectedConversationIds: string[]
  isInspectorOpen: boolean
  rightSidebarTab: 'inspector' | 'copilot'
  pendingComposerInsert: { text: string; tick: number } | null
  isCommandPaletteOpen: boolean
  isShortcutsModalOpen: boolean
  isAssignMenuOpen: boolean
  isSnoozeMenuOpen: boolean
  composerMode: ComposerMode
  composerFocusTick: number
  lastSeqByWorkspace: Record<string, number>
  wsStatus: WsConnectionStatus
  draftsByConversation: Record<string, { replyHtml: string; noteHtml: string }>
  presenceByConversation: Record<string, ConversationPresenceState>

  setSearchQuery: (query: string) => void
  setActiveFilters: (filters: SavedViewFilters) => void
  clearActiveFilters: () => void
  setSorting: (sortBy: 'last_event_at' | 'created_at' | 'priority', sortDir: 'asc' | 'desc') => void
  toggleConversationSelection: (id: string) => void
  setSelectedConversationIds: (ids: string[]) => void
  clearConversationSelection: () => void
  toggleInspector: () => void
  setRightSidebarTab: (tab: 'inspector' | 'copilot') => void
  requestComposerInsert: (text: string) => void
  clearPendingComposerInsert: () => void
  setCommandPaletteOpen: (open: boolean) => void
  setShortcutsModalOpen: (open: boolean) => void
  setAssignMenuOpen: (open: boolean) => void
  setSnoozeMenuOpen: (open: boolean) => void
  setComposerMode: (mode: ComposerMode) => void
  focusComposer: (mode: ComposerMode) => void
  setLastSeq: (workspaceId: string, seq: number) => void
  setWsStatus: (status: WsConnectionStatus) => void
  setDraft: (conversationId: string, mode: ComposerMode, html: string) => void
  clearDraft: (conversationId: string, mode: ComposerMode) => void
  setViewers: (conversationId: string, viewers: PresenceUserDto[]) => void
  setTypers: (conversationId: string, typers: PresenceUserDto[]) => void
  resetStore: () => void
}

export const useInboxStore = create<InboxState>()(
  persist(
    (set) => ({
      searchQuery: '',
      activeFilters: {},
      sortBy: 'last_event_at',
      sortDir: 'desc',
      selectedConversationIds: [],
      isInspectorOpen: true,
      rightSidebarTab: 'inspector',
      pendingComposerInsert: null,
      isCommandPaletteOpen: false,
      isShortcutsModalOpen: false,
      isAssignMenuOpen: false,
      isSnoozeMenuOpen: false,
      composerMode: 'reply',
      composerFocusTick: 0,
      lastSeqByWorkspace: {},
      wsStatus: 'disconnected',
      draftsByConversation: {},
      presenceByConversation: {},

      setSearchQuery: (searchQuery) => set({ searchQuery }),
      setActiveFilters: (activeFilters) => set({ activeFilters }),
      clearActiveFilters: () => set({ activeFilters: {} }),
      setSorting: (sortBy, sortDir) => set({ sortBy, sortDir }),
      toggleConversationSelection: (id) =>
        set((s) => ({
          selectedConversationIds: s.selectedConversationIds.includes(id)
            ? s.selectedConversationIds.filter((item) => item !== id)
            : [...s.selectedConversationIds, id]
        })),
      setSelectedConversationIds: (selectedConversationIds) => set({ selectedConversationIds }),
      clearConversationSelection: () => set({ selectedConversationIds: [] }),
      toggleInspector: () => set((s) => ({ isInspectorOpen: !s.isInspectorOpen })),
      setRightSidebarTab: (rightSidebarTab) => set({ rightSidebarTab }),
      requestComposerInsert: (text) =>
        set((s) => ({
          composerMode: 'reply',
          pendingComposerInsert: { text, tick: (s.pendingComposerInsert?.tick ?? 0) + 1 }
        })),
      clearPendingComposerInsert: () => set({ pendingComposerInsert: null }),
      setCommandPaletteOpen: (isCommandPaletteOpen) => set({ isCommandPaletteOpen }),
      setShortcutsModalOpen: (isShortcutsModalOpen) => set({ isShortcutsModalOpen }),
      setAssignMenuOpen: (isAssignMenuOpen) => set({ isAssignMenuOpen }),
      setSnoozeMenuOpen: (isSnoozeMenuOpen) => set({ isSnoozeMenuOpen }),
      setComposerMode: (composerMode) => set({ composerMode }),
      focusComposer: (composerMode) =>
        set((s) => ({ composerMode, composerFocusTick: s.composerFocusTick + 1 })),
      setLastSeq: (workspaceId, seq) =>
        set((s) => {
          const prev = s.lastSeqByWorkspace[workspaceId] ?? 0
          return {
            lastSeqByWorkspace: {
              ...s.lastSeqByWorkspace,
              [workspaceId]: Math.max(prev, seq)
            }
          }
        }),
      setWsStatus: (wsStatus) => set({ wsStatus }),
      setDraft: (conversationId, mode, html) =>
        set((s) => {
          const prev = s.draftsByConversation[conversationId] ?? { replyHtml: '', noteHtml: '' }
          const nextEntry =
            mode === 'reply' ? { ...prev, replyHtml: html } : { ...prev, noteHtml: html }
          // Re-insert at the tail so LRU bounds keep actively edited drafts.
          const { [conversationId]: _removed, ...rest } = s.draftsByConversation
          return {
            draftsByConversation: pruneDrafts({
              ...rest,
              [conversationId]: nextEntry
            })
          }
        }),
      clearDraft: (conversationId, mode) =>
        set((s) => {
          const prev = s.draftsByConversation[conversationId]
          if (!prev) return s
          const nextEntry =
            mode === 'reply' ? { ...prev, replyHtml: '' } : { ...prev, noteHtml: '' }
          if (!nextEntry.replyHtml && !nextEntry.noteHtml) {
            const { [conversationId]: _removed, ...rest } = s.draftsByConversation
            return { draftsByConversation: rest }
          }
          return {
            draftsByConversation: {
              ...s.draftsByConversation,
              [conversationId]: nextEntry
            }
          }
        }),
      setViewers: (conversationId, viewers) =>
        set((s) => {
          const prev = s.presenceByConversation[conversationId] ?? { viewers: [], typers: [] }
          return {
            presenceByConversation: {
              ...s.presenceByConversation,
              [conversationId]: { ...prev, viewers }
            }
          }
        }),
      setTypers: (conversationId, typers) =>
        set((s) => {
          const prev = s.presenceByConversation[conversationId] ?? { viewers: [], typers: [] }
          return {
            presenceByConversation: {
              ...s.presenceByConversation,
              [conversationId]: { ...prev, typers }
            }
          }
        }),
      resetStore: () =>
        set({
          searchQuery: '',
          activeFilters: {},
          sortBy: 'last_event_at',
          sortDir: 'desc',
          selectedConversationIds: [],
          isCommandPaletteOpen: false,
          isShortcutsModalOpen: false,
          isAssignMenuOpen: false,
          isSnoozeMenuOpen: false,
          lastSeqByWorkspace: {},
          wsStatus: 'disconnected',
          draftsByConversation: {},
          presenceByConversation: {}
        })
    }),
    {
      name: 'subiza-inbox-state',
      partialize: (state) => ({
        isInspectorOpen: state.isInspectorOpen,
        draftsByConversation: pruneDrafts(state.draftsByConversation)
      })
    }
  )
)

import type { InboxView, PresenceUserDto } from '@subiza/shared'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type ComposerMode = 'reply' | 'note'
export type WsConnectionStatus = 'connecting' | 'connected' | 'disconnected'

export interface ConversationPresenceState {
  viewers: PresenceUserDto[]
  typers: PresenceUserDto[]
}

interface InboxState {
  activeView: InboxView
  activeSection: 'inbox' | 'teams' | 'channels'
  searchQuery: string
  selectedConversationId: string | null
  isInspectorOpen: boolean
  isCommandPaletteOpen: boolean
  isShortcutsModalOpen: boolean
  isAssignMenuOpen: boolean
  isSnoozeMenuOpen: boolean
  composerMode: ComposerMode
  composerFocusTick: number
  lastSeq: number
  wsStatus: WsConnectionStatus
  draftsByConversation: Record<string, { replyHtml: string; noteHtml: string }>
  presenceByConversation: Record<string, ConversationPresenceState>

  setActiveView: (view: InboxView) => void
  setActiveSection: (section: 'inbox' | 'teams' | 'channels') => void
  setSearchQuery: (query: string) => void
  setSelectedConversationId: (id: string | null) => void
  toggleInspector: () => void
  setCommandPaletteOpen: (open: boolean) => void
  setShortcutsModalOpen: (open: boolean) => void
  setAssignMenuOpen: (open: boolean) => void
  setSnoozeMenuOpen: (open: boolean) => void
  setComposerMode: (mode: ComposerMode) => void
  focusComposer: (mode: ComposerMode) => void
  setLastSeq: (seq: number) => void
  setWsStatus: (status: WsConnectionStatus) => void
  setDraft: (conversationId: string, mode: ComposerMode, html: string) => void
  clearDraft: (conversationId: string, mode: ComposerMode) => void
  setViewers: (conversationId: string, viewers: PresenceUserDto[]) => void
  setTypers: (conversationId: string, typers: PresenceUserDto[]) => void
}

export const useInboxStore = create<InboxState>()(
  persist(
    (set) => ({
      activeView: 'all_open',
      activeSection: 'inbox',
      searchQuery: '',
      selectedConversationId: null,
      isInspectorOpen: true,
      isCommandPaletteOpen: false,
      isShortcutsModalOpen: false,
      isAssignMenuOpen: false,
      isSnoozeMenuOpen: false,
      composerMode: 'reply',
      composerFocusTick: 0,
      lastSeq: 0,
      wsStatus: 'disconnected',
      draftsByConversation: {},
      presenceByConversation: {},

      setActiveView: (activeView) => set({ activeView, activeSection: 'inbox' }),
      setActiveSection: (activeSection) => set({ activeSection }),
      setSearchQuery: (searchQuery) => set({ searchQuery }),
      setSelectedConversationId: (selectedConversationId) =>
        set({ selectedConversationId, isAssignMenuOpen: false, isSnoozeMenuOpen: false }),
      toggleInspector: () => set((s) => ({ isInspectorOpen: !s.isInspectorOpen })),
      setCommandPaletteOpen: (isCommandPaletteOpen) => set({ isCommandPaletteOpen }),
      setShortcutsModalOpen: (isShortcutsModalOpen) => set({ isShortcutsModalOpen }),
      setAssignMenuOpen: (isAssignMenuOpen) => set({ isAssignMenuOpen }),
      setSnoozeMenuOpen: (isSnoozeMenuOpen) => set({ isSnoozeMenuOpen }),
      setComposerMode: (composerMode) => set({ composerMode }),
      focusComposer: (composerMode) =>
        set((s) => ({ composerMode, composerFocusTick: s.composerFocusTick + 1 })),
      setLastSeq: (seq) => set((s) => ({ lastSeq: Math.max(s.lastSeq, seq) })),
      setWsStatus: (wsStatus) => set({ wsStatus }),
      setDraft: (conversationId, mode, html) =>
        set((s) => {
          const prev = s.draftsByConversation[conversationId] ?? { replyHtml: '', noteHtml: '' }
          return {
            draftsByConversation: {
              ...s.draftsByConversation,
              [conversationId]:
                mode === 'reply' ? { ...prev, replyHtml: html } : { ...prev, noteHtml: html }
            }
          }
        }),
      clearDraft: (conversationId, mode) =>
        set((s) => {
          const prev = s.draftsByConversation[conversationId] ?? { replyHtml: '', noteHtml: '' }
          return {
            draftsByConversation: {
              ...s.draftsByConversation,
              [conversationId]:
                mode === 'reply' ? { ...prev, replyHtml: '' } : { ...prev, noteHtml: '' }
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
        })
    }),
    {
      name: 'subiza-inbox-state',
      partialize: (state) => ({
        activeView: state.activeView,
        isInspectorOpen: state.isInspectorOpen,
        draftsByConversation: state.draftsByConversation
      })
    }
  )
)

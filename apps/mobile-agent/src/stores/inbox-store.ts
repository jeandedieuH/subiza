import type { InboxView } from '@subiza/shared'
import { create } from 'zustand'

export type WsStatus = 'connecting' | 'connected' | 'disconnected'

export interface ActiveUserPresence {
  userId: string
  name: string
  actorType: 'agent' | 'contact'
  updatedAt: number
}

export interface ReplyTarget {
  eventId: string
  authorName: string
  previewText: string
}

interface InboxStoreState {
  activeView: InboxView
  wsStatus: WsStatus
  lastSeqByWorkspace: Record<string, number>
  viewersByConversation: Record<string, ActiveUserPresence[]>
  typersByConversation: Record<string, ActiveUserPresence[]>
  replyingToByConversation: Record<string, ReplyTarget | null>
  draftsByConversation: Record<string, string>
  setActiveView: (view: InboxView) => void
  setWsStatus: (status: WsStatus) => void
  setLastSeq: (workspaceId: string, seq: number) => void
  setViewers: (conversationId: string, viewers: ActiveUserPresence[]) => void
  setTypers: (conversationId: string, typers: ActiveUserPresence[]) => void
  setReplyingTo: (conversationId: string, target: ReplyTarget | null) => void
  setDraft: (conversationId: string, draft: string) => void
  reset: () => void
}

export const useInboxStore = create<InboxStoreState>((set) => ({
  activeView: 'my_inbox',
  wsStatus: 'disconnected',
  lastSeqByWorkspace: {},
  viewersByConversation: {},
  typersByConversation: {},
  replyingToByConversation: {},
  draftsByConversation: {},
  setActiveView: (activeView) => set({ activeView }),
  setWsStatus: (wsStatus) => set({ wsStatus }),
  setLastSeq: (workspaceId, seq) =>
    set((state) => ({
      lastSeqByWorkspace: {
        ...state.lastSeqByWorkspace,
        [workspaceId]: Math.max(state.lastSeqByWorkspace[workspaceId] ?? 0, seq)
      }
    })),
  setViewers: (conversationId, viewers) =>
    set((state) => ({
      viewersByConversation: {
        ...state.viewersByConversation,
        [conversationId]: viewers
      }
    })),
  setTypers: (conversationId, typers) =>
    set((state) => ({
      typersByConversation: {
        ...state.typersByConversation,
        [conversationId]: typers
      }
    })),
  setReplyingTo: (conversationId, target) =>
    set((state) => ({
      replyingToByConversation: {
        ...state.replyingToByConversation,
        [conversationId]: target
      }
    })),
  setDraft: (conversationId, draft) =>
    set((state) => ({
      draftsByConversation: {
        ...state.draftsByConversation,
        [conversationId]: draft
      }
    })),
  reset: () =>
    set({
      wsStatus: 'disconnected',
      lastSeqByWorkspace: {},
      viewersByConversation: {},
      typersByConversation: {},
      replyingToByConversation: {},
      draftsByConversation: {}
    })
}))

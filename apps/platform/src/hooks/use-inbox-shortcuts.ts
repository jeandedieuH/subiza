import type { ConversationSummaryDto, InboxView } from '@subiza/shared'
import { useNavigate } from '@tanstack/react-router'
import { useCallback, useEffect, useRef } from 'react'
import { useInboxStore } from '@/stores/inbox-store'

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (target.isContentEditable || target.closest('[contenteditable="true"]')) return true
  return false
}

export function useInboxShortcuts({
  conversations,
  activeView,
  selectedConversationId,
  onResolveSelected,
  onSnoozeSelected
}: {
  conversations: ConversationSummaryDto[]
  activeView: InboxView
  selectedConversationId: string | null
  onResolveSelected: (conversationId: string) => void
  onSnoozeSelected: (conversationId: string) => void
}) {
  const gPressedAtRef = useRef<number>(0)
  const navigate = useNavigate()
  const setAssignMenuOpen = useInboxStore((s) => s.setAssignMenuOpen)
  const focusComposer = useInboxStore((s) => s.focusComposer)

  const selectConversation = useCallback(
    (conversationId: string) => {
      void navigate({
        to: '/inbox/$view/{-$conversationId}',
        params: { view: activeView, conversationId }
      })
    },
    [activeView, navigate]
  )

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      const state = useInboxStore.getState()
      if (e.key === 'Escape') {
        if (state.isAssignMenuOpen) state.setAssignMenuOpen(false)
        if (state.isSnoozeMenuOpen) state.setSnoozeMenuOpen(false)
        return
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (
        isEditableElement(e.target) ||
        state.isCommandPaletteOpen ||
        state.isShortcutsModalOpen ||
        document.querySelector('[role="dialog"]') !== null
      ) {
        return
      }

      const key = e.key.toLowerCase()
      const now = Date.now()

      if (key === 'g') {
        gPressedAtRef.current = now
        return
      }

      if (key === 'i' && now - gPressedAtRef.current < 900) {
        e.preventDefault()
        gPressedAtRef.current = 0
        void navigate({
          to: '/inbox/$view/{-$conversationId}',
          params: { view: 'my_inbox', conversationId: undefined }
        })
        return
      }

      if (key === 'j' || key === 'k') {
        if (conversations.length === 0) return
        e.preventDefault()
        const currentIdx = conversations.findIndex((c) => c.id === selectedConversationId)
        const nextIdx =
          key === 'j'
            ? Math.min(conversations.length - 1, currentIdx + 1)
            : Math.max(0, currentIdx <= 0 ? 0 : currentIdx - 1)
        const nextConv = conversations[nextIdx]
        if (nextConv) selectConversation(nextConv.id)
        return
      }

      if (!selectedConversationId) return

      if (key === 'r') {
        e.preventDefault()
        focusComposer('reply')
      } else if (key === 'n') {
        e.preventDefault()
        focusComposer('note')
      } else if (key === 'e') {
        e.preventDefault()
        onResolveSelected(selectedConversationId)
      } else if (key === 'h') {
        e.preventDefault()
        onSnoozeSelected(selectedConversationId)
      } else if (key === 'a') {
        e.preventDefault()
        setAssignMenuOpen(!state.isAssignMenuOpen)
      } else if (key === 'l') {
        e.preventDefault()
        if (!state.isInspectorOpen) state.toggleInspector()
        window.dispatchEvent(new CustomEvent('subiza:focus-label'))
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [
    conversations,
    focusComposer,
    navigate,
    onResolveSelected,
    onSnoozeSelected,
    selectConversation,
    selectedConversationId,
    setAssignMenuOpen
  ])
}

import type { ConversationSummaryDto } from '@subiza/shared'
import { useEffect, useRef } from 'react'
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
  onResolveSelected,
  onSnoozeSelected
}: {
  conversations: ConversationSummaryDto[]
  onResolveSelected: (conversationId: string) => void
  onSnoozeSelected: (conversationId: string) => void
}) {
  const gPressedAtRef = useRef<number>(0)
  const selectedId = useInboxStore((s) => s.selectedConversationId)
  const setSelectedId = useInboxStore((s) => s.setSelectedConversationId)
  const setActiveView = useInboxStore((s) => s.setActiveView)
  const toggleInspector = useInboxStore((s) => s.toggleInspector)
  const setCommandPaletteOpen = useInboxStore((s) => s.setCommandPaletteOpen)
  const setShortcutsModalOpen = useInboxStore((s) => s.setShortcutsModalOpen)
  const setAssignMenuOpen = useInboxStore((s) => s.setAssignMenuOpen)
  const focusComposer = useInboxStore((s) => s.focusComposer)

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      const mod = e.metaKey || e.ctrlKey

      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setCommandPaletteOpen(!useInboxStore.getState().isCommandPaletteOpen)
        return
      }

      if (mod && e.key === '.') {
        e.preventDefault()
        toggleInspector()
        return
      }

      if (isEditableElement(e.target) || useInboxStore.getState().isCommandPaletteOpen) {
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
        setActiveView('my_inbox')
        return
      }

      if (e.key === '?' || (e.shiftKey && key === '/')) {
        e.preventDefault()
        setShortcutsModalOpen(!useInboxStore.getState().isShortcutsModalOpen)
        return
      }

      if (key === 'j' || key === 'k') {
        if (conversations.length === 0) return
        e.preventDefault()
        const currentIdx = conversations.findIndex((c) => c.id === selectedId)
        const nextIdx =
          key === 'j'
            ? Math.min(conversations.length - 1, currentIdx + 1)
            : Math.max(0, currentIdx <= 0 ? 0 : currentIdx - 1)
        const nextConv = conversations[nextIdx]
        if (nextConv) setSelectedId(nextConv.id)
        return
      }

      if (!selectedId) return

      if (key === 'r') {
        e.preventDefault()
        focusComposer('reply')
      } else if (key === 'n') {
        e.preventDefault()
        focusComposer('note')
      } else if (key === 'e') {
        e.preventDefault()
        onResolveSelected(selectedId)
      } else if (key === 'h') {
        e.preventDefault()
        onSnoozeSelected(selectedId)
      } else if (key === 'a') {
        e.preventDefault()
        setAssignMenuOpen(!useInboxStore.getState().isAssignMenuOpen)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [
    conversations,
    focusComposer,
    onResolveSelected,
    onSnoozeSelected,
    selectedId,
    setActiveView,
    setAssignMenuOpen,
    setCommandPaletteOpen,
    setSelectedId,
    setShortcutsModalOpen,
    toggleInspector
  ])
}

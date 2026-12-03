import { useEffect } from 'react'
import { useInboxStore } from '@/stores/inbox-store'
import { useUiStore } from '@/stores/ui-store'

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (target.isContentEditable || target.closest('[contenteditable="true"]')) return true
  return false
}

export function useGlobalShortcuts() {
  const setCommandPaletteOpen = useInboxStore((s) => s.setCommandPaletteOpen)
  const setShortcutsModalOpen = useInboxStore((s) => s.setShortcutsModalOpen)
  const toggleInspector = useInboxStore((s) => s.toggleInspector)
  const toggleSidebar = useUiStore((s) => s.toggleSidebar)

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      const mod = e.metaKey || e.ctrlKey

      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setCommandPaletteOpen(!useInboxStore.getState().isCommandPaletteOpen)
        return
      }

      if (mod && e.key.toLowerCase() === 'b') {
        e.preventDefault()
        toggleSidebar()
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

      if (e.key === '?' || (e.shiftKey && e.key.toLowerCase() === '/')) {
        e.preventDefault()
        setShortcutsModalOpen(!useInboxStore.getState().isShortcutsModalOpen)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [setCommandPaletteOpen, setShortcutsModalOpen, toggleInspector, toggleSidebar])
}

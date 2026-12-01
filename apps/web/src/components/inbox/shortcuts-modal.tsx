import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useInboxStore } from '@/stores/inbox-store'

const SHORTCUTS: ReadonlyArray<{ keys: string; label: string }> = [
  { keys: 'Cmd/Ctrl + K', label: 'Open Command Palette' },
  { keys: 'J / K', label: 'Next / Previous conversation' },
  { keys: 'R', label: 'Focus Public Reply composer' },
  { keys: 'N', label: 'Focus Internal Note composer' },
  { keys: 'Cmd/Ctrl + Enter', label: 'Send reply or internal note' },
  { keys: 'Shift + Cmd/Ctrl + Enter', label: 'Send reply and resolve' },
  { keys: 'E', label: 'Resolve selected conversation' },
  { keys: 'H', label: 'Snooze selected conversation (1h)' },
  { keys: 'A', label: 'Open Assign menu' },
  { keys: 'G then I', label: 'Jump to My Inbox' },
  { keys: 'Cmd/Ctrl + .', label: 'Toggle Customer Context Inspector' },
  { keys: '?', label: 'Show / hide this shortcut cheat sheet' }
]

export function ShortcutsModal() {
  const { isShortcutsModalOpen, setShortcutsModalOpen } = useInboxStore()
  if (!isShortcutsModalOpen) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="Close keyboard shortcuts"
        onClick={() => setShortcutsModalOpen(false)}
        className="fixed inset-0 bg-black/50"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        className="relative z-10 w-full max-w-md rounded-lg border border-border-hairline bg-bg-surface p-4 shadow-2xl"
      >
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold">Keyboard Shortcuts</h3>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setShortcutsModalOpen(false)}
            className="h-7 w-7 p-0"
          >
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>

        <div className="divide-y divide-border-hairline rounded-md border border-border-hairline">
          {SHORTCUTS.map((item) => (
            <div key={item.keys} className="flex items-center justify-between px-3 py-2 text-xs">
              <span className="text-text-secondary">{item.label}</span>
              <kbd className="rounded border border-border-hairline bg-bg-elevated px-1.5 py-0.5 font-mono text-[10px]">
                {item.keys}
              </kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

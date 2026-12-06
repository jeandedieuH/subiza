import { Dialog } from '@/components/ui/dialog'
import { useInboxStore } from '@/stores/inbox-store'

const SHORTCUT_GROUPS: ReadonlyArray<{
  title: string
  items: ReadonlyArray<{ keys: string[]; label: string }>
}> = [
  {
    title: 'Navigation & Layout',
    items: [
      { keys: ['⌘/Ctrl', 'K'], label: 'Open Command Palette' },
      { keys: ['⌘/Ctrl', 'B'], label: 'Toggle Secondary Sidebar' },
      { keys: ['⌘/Ctrl', '.'], label: 'Toggle Contact Inspector' },
      { keys: ['G', 'I'], label: 'Jump to My Inbox' },
      { keys: ['J', 'K'], label: 'Next / Previous conversation' },
      { keys: ['?'], label: 'Show / hide shortcuts' }
    ]
  },
  {
    title: 'Conversation Triage & Composer',
    items: [
      { keys: ['R'], label: 'Focus Public Reply composer' },
      { keys: ['N'], label: 'Focus Internal Note composer' },
      { keys: ['⌘/Ctrl', '↵'], label: 'Send reply or internal note' },
      { keys: ['⇧', '⌘/Ctrl', '↵'], label: 'Send reply and resolve' },
      { keys: ['E'], label: 'Resolve selected conversation' },
      { keys: ['H'], label: 'Snooze selected conversation (1h)' },
      { keys: ['A'], label: 'Open Assign menu' },
      { keys: ['L'], label: 'Add label to conversation' },
      { keys: ['Esc'], label: 'Close active menu or modal' }
    ]
  }
]

export function ShortcutsModal() {
  const { isShortcutsModalOpen, setShortcutsModalOpen } = useInboxStore()

  return (
    <Dialog
      open={isShortcutsModalOpen}
      onClose={() => setShortcutsModalOpen(false)}
      title="Keyboard Shortcuts"
      description="Navigate and triage conversations at zero latency without leaving the keyboard."
      maxWidth="md"
    >
      <div className="space-y-4">
        {SHORTCUT_GROUPS.map((group) => (
          <div key={group.title} className="space-y-2">
            <p className="type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
              {group.title}
            </p>
            <div className="divide-y divide-border/70 rounded-xl border border-border/80 bg-background/60">
              {group.items.map((item) => (
                <div
                  key={item.label}
                  className="flex items-center justify-between gap-3 px-3.5 py-2 text-xs"
                >
                  <span className="text-muted-foreground">{item.label}</span>
                  <span className="flex items-center gap-1">
                    {item.keys.map((key) => (
                      <kbd
                        key={key}
                        className="rounded-md border border-border bg-card px-1.5 py-0.5 font-mono type-micro text-foreground shadow-sm"
                      >
                        {key}
                      </kbd>
                    ))}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </Dialog>
  )
}

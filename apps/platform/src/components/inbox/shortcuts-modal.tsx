import type { MessageDescriptor } from '@lingui/core'
import { msg } from '@lingui/core/macro'
import { useLingui } from '@lingui/react/macro'
import { Dialog } from '@/components/ui/dialog'
import { useInboxStore } from '@/stores/inbox-store'

const SHORTCUT_GROUPS: ReadonlyArray<{
  id: string
  title: MessageDescriptor
  items: ReadonlyArray<{ keys: string[]; label: MessageDescriptor }>
}> = [
  {
    id: 'navigation',
    title: msg`Navigation & Layout`,
    items: [
      { keys: ['⌘/Ctrl', 'K'], label: msg`Open Command Palette` },
      { keys: ['⌘/Ctrl', 'B'], label: msg`Toggle Secondary Sidebar` },
      { keys: ['⌘/Ctrl', '.'], label: msg`Toggle Contact Inspector` },
      { keys: ['G', 'I'], label: msg`Jump to My Inbox` },
      { keys: ['J', 'K'], label: msg`Next / Previous conversation` },
      { keys: ['?'], label: msg`Show / hide shortcuts` }
    ]
  },
  {
    id: 'triage',
    title: msg`Conversation Triage & Composer`,
    items: [
      { keys: ['R'], label: msg`Focus Public Reply composer` },
      { keys: ['N'], label: msg`Focus Internal Note composer` },
      { keys: ['⌘/Ctrl', '↵'], label: msg`Send reply or internal note` },
      { keys: ['⇧', '⌘/Ctrl', '↵'], label: msg`Send reply and resolve` },
      { keys: ['E'], label: msg`Resolve selected conversation` },
      { keys: ['H'], label: msg`Snooze selected conversation (1h)` },
      { keys: ['A'], label: msg`Open Assign menu` },
      { keys: ['L'], label: msg`Add label to conversation` },
      { keys: ['Esc'], label: msg`Close active menu or modal` }
    ]
  }
]

export function ShortcutsModal() {
  const { t } = useLingui()
  const { isShortcutsModalOpen, setShortcutsModalOpen } = useInboxStore()

  return (
    <Dialog
      open={isShortcutsModalOpen}
      onClose={() => setShortcutsModalOpen(false)}
      title={t`Keyboard Shortcuts`}
      description={t`Navigate and triage conversations at zero latency without leaving the keyboard.`}
      maxWidth="md"
    >
      <div className="space-y-4">
        {SHORTCUT_GROUPS.map((group) => (
          <div key={group.id} className="space-y-2">
            <p className="type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
              {t(group.title)}
            </p>
            <div className="divide-y divide-border/70 rounded-xl border border-border/80 bg-background/60">
              {group.items.map((item) => {
                const label = t(item.label)
                return (
                  <div
                    key={item.keys.join('+')}
                    className="flex items-center justify-between gap-3 px-3.5 py-2 text-xs"
                  >
                    <span className="text-muted-foreground">{label}</span>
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
                )
              })}
            </div>
          </div>
        ))}
      </div>
    </Dialog>
  )
}

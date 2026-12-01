import type { InboxView, InboxViewCountsDto, WorkspaceSummary } from '@subiza/shared'
import {
  Bot,
  CheckCircle2,
  Clock,
  Inbox,
  Keyboard,
  Layers,
  LogOut,
  Mail,
  Moon,
  Search,
  Shield,
  Sun,
  UserCheck,
  Users
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useInboxStore } from '@/stores/inbox-store'
import { useUiStore } from '@/stores/ui-store'

interface LeftRailProps {
  workspaces: WorkspaceSummary[]
  currentWorkspace: WorkspaceSummary | null
  counts: InboxViewCountsDto
  teamsCount: number
  userName: string
  userEmail: string
  onSignedOut: () => void
}

const VIEW_ITEMS: ReadonlyArray<{
  id: InboxView
  label: string
  icon: typeof Inbox
}> = [
  { id: 'my_inbox', label: 'My Inbox', icon: UserCheck },
  { id: 'unassigned', label: 'Unassigned', icon: Inbox },
  { id: 'pending_ai', label: 'Pending AI', icon: Bot },
  { id: 'snoozed', label: 'Snoozed', icon: Clock },
  { id: 'all_open', label: 'All Open', icon: Layers },
  { id: 'resolved', label: 'Resolved', icon: CheckCircle2 }
]

export function LeftRail({
  workspaces,
  currentWorkspace,
  counts,
  teamsCount,
  userName,
  userEmail,
  onSignedOut
}: LeftRailProps) {
  const { theme, toggleTheme, setActiveWorkspaceId } = useUiStore()
  const {
    activeView,
    activeSection,
    wsStatus,
    setActiveView,
    setActiveSection,
    setCommandPaletteOpen,
    setShortcutsModalOpen
  } = useInboxStore()

  return (
    <aside className="flex w-60 shrink-0 flex-col border-r border-border-hairline bg-bg-surface">
      <div className="flex h-12 items-center justify-between border-b border-border-hairline px-3">
        <div className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-sm bg-accent-primary" />
          <span className="text-sm font-semibold tracking-tight">Subiza</span>
          <Badge tone="accent">M2</Badge>
        </div>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setCommandPaletteOpen(true)}
            aria-label="Open command palette"
            title="Command Palette (Cmd/Ctrl+K)"
            className="h-7 w-7 p-0"
          >
            <Search className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={toggleTheme}
            aria-label="Toggle color theme"
            className="h-7 w-7 p-0"
          >
            {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </Button>
        </div>
      </div>

      <div className="border-b border-border-hairline p-3">
        <div className="flex items-center justify-between">
          <p className="text-[11px] font-medium uppercase tracking-wider text-text-muted">
            Workspace
          </p>
          <span
            className="inline-flex items-center gap-1 text-[10px] text-text-muted"
            title={`Realtime WebSocket: ${wsStatus}`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                wsStatus === 'connected'
                  ? 'bg-emerald-500'
                  : wsStatus === 'connecting'
                    ? 'bg-amber-500'
                    : 'bg-zinc-500'
              }`}
            />
            {wsStatus === 'connected' ? 'Live' : wsStatus === 'connecting' ? 'Sync' : 'Offline'}
          </span>
        </div>

        {currentWorkspace ? (
          workspaces.length > 1 ? (
            <select
              aria-label="Select workspace"
              value={currentWorkspace.id}
              onChange={(e) => setActiveWorkspaceId(e.target.value)}
              className="mt-1.5 w-full rounded-md border border-border-hairline bg-bg-elevated px-2.5 py-1.5 text-xs font-medium text-text-primary focus:outline-none"
            >
              {workspaces.map((ws) => (
                <option key={ws.id} value={ws.id}>
                  {ws.name} ({ws.role})
                </option>
              ))}
            </select>
          ) : (
            <div className="mt-1.5 flex items-center justify-between rounded-md border border-border-hairline bg-bg-elevated px-2.5 py-1.5">
              <div className="min-w-0">
                <p className="truncate text-xs font-medium">{currentWorkspace.name}</p>
                <p className="truncate font-mono text-[10px] text-text-muted">
                  {currentWorkspace.id}
                </p>
              </div>
              <Badge>{currentWorkspace.role}</Badge>
            </div>
          )
        ) : (
          <p className="mt-1 text-xs text-text-muted">Loading workspace...</p>
        )}
      </div>

      <nav className="flex-1 space-y-4 overflow-y-auto p-2">
        <div>
          <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-text-muted">
            Inbox Views
          </p>
          <div className="space-y-0.5">
            {VIEW_ITEMS.map((item) => {
              const Icon = item.icon
              const isActive = activeSection === 'inbox' && activeView === item.id
              const count = counts[item.id]
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveView(item.id)}
                  className={`flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-xs transition-colors ${
                    isActive
                      ? 'bg-bg-elevated font-medium text-text-primary'
                      : 'text-text-secondary hover:bg-bg-elevated/60 hover:text-text-primary'
                  }`}
                >
                  <Icon
                    className={`h-3.5 w-3.5 ${isActive ? 'text-accent-primary' : 'text-text-muted'}`}
                  />
                  <span>{item.label}</span>
                  <span className="ml-auto font-mono text-[11px] tabular-nums text-text-muted">
                    {count}
                  </span>
                </button>
              )
            })}
          </div>
        </div>

        <div>
          <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-text-muted">
            Workspace
          </p>
          <div className="space-y-0.5">
            <button
              type="button"
              onClick={() => setActiveSection('teams')}
              className={`flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-xs transition-colors ${
                activeSection === 'teams'
                  ? 'bg-bg-elevated font-medium text-text-primary'
                  : 'text-text-secondary hover:bg-bg-elevated/60 hover:text-text-primary'
              }`}
            >
              <Users className="h-3.5 w-3.5 text-text-muted" />
              <span>Teams</span>
              <span className="ml-auto font-mono text-[11px] tabular-nums text-text-muted">
                {teamsCount}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSection('channels')}
              className={`flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-xs transition-colors ${
                activeSection === 'channels'
                  ? 'bg-bg-elevated font-medium text-text-primary'
                  : 'text-text-secondary hover:bg-bg-elevated/60 hover:text-text-primary'
              }`}
            >
              <Mail className="h-3.5 w-3.5 text-text-muted" />
              <span>Email Channels</span>
            </button>
            <div className="flex items-center gap-2 rounded-md px-2.5 py-1.5 text-xs text-text-muted">
              <Shield className="h-3.5 w-3.5" />
              <span>RLS Isolation Active</span>
            </div>
          </div>
        </div>
      </nav>

      <div className="border-t border-border-hairline p-2">
        <button
          type="button"
          onClick={() => setShortcutsModalOpen(true)}
          className="mb-2 flex w-full items-center justify-between rounded-md px-2.5 py-1 text-[11px] text-text-muted hover:bg-bg-elevated hover:text-text-primary"
        >
          <span className="inline-flex items-center gap-1.5">
            <Keyboard className="h-3 w-3" />
            Shortcuts
          </span>
          <kbd className="rounded border border-border-hairline px-1 font-mono text-[10px]">?</kbd>
        </button>

        <div className="flex items-center justify-between px-1 py-1">
          <div className="min-w-0">
            <p className="truncate text-xs font-medium">{userName}</p>
            <p className="truncate text-[11px] text-text-muted">{userEmail}</p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={onSignedOut}
            aria-label="Sign out"
            className="h-7 w-7 p-0"
          >
            <LogOut className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
    </aside>
  )
}

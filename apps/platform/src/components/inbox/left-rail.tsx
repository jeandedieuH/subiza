import type { InboxView, InboxViewCountsDto, WorkspaceSummary } from '@subiza/shared'
import { Link, useMatchRoute } from '@tanstack/react-router'
import {
  BookOpen,
  Bot,
  CheckCircle2,
  Clock,
  Code2,
  GitBranch,
  Inbox,
  Keyboard,
  Layers,
  LogOut,
  Mail,
  Moon,
  Plug,
  Plus,
  Search,
  Shield,
  Sun,
  UserCheck,
  Users,
  Workflow
} from 'lucide-react'
import { BrandLogo } from '@/components/brand/brand-logo'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { isInboxView } from '@/lib/inbox-views'
import { useInboxStore } from '@/stores/inbox-store'
import { useUiStore } from '@/stores/ui-store'

interface LeftRailProps {
  workspaces: WorkspaceSummary[]
  currentWorkspace: WorkspaceSummary | null
  counts: InboxViewCountsDto
  teamsCount: number
  userName: string
  userEmail: string
  canCreateWorkspace: boolean
  onCreateWorkspaceClick: () => void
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
  canCreateWorkspace,
  onCreateWorkspaceClick,
  onSignedOut
}: LeftRailProps) {
  const { theme, toggleTheme, setActiveWorkspaceId } = useUiStore()
  const { wsStatus, setCommandPaletteOpen, setShortcutsModalOpen } = useInboxStore()
  const matchRoute = useMatchRoute()
  const inboxMatch = matchRoute({
    to: '/inbox/$view/{-$conversationId}',
    fuzzy: true
  })
  const activeView = inboxMatch && isInboxView(inboxMatch.view) ? inboxMatch.view : null
  const isTeamsActive = Boolean(matchRoute({ to: '/teams', fuzzy: true }))
  const isChannelsActive = Boolean(matchRoute({ to: '/channels', fuzzy: true }))
  const isProactiveActive = Boolean(matchRoute({ to: '/proactive', fuzzy: true }))
  const isPrivacyActive = Boolean(matchRoute({ to: '/privacy', fuzzy: true }))
  const isAnalyticsActive = Boolean(matchRoute({ to: '/analytics', fuzzy: true }))
  const isKnowledgeActive = Boolean(matchRoute({ to: '/knowledge', fuzzy: true }))
  const isAiActive = Boolean(matchRoute({ to: '/ai', fuzzy: true }))
  const isMcpActive = Boolean(matchRoute({ to: '/mcp', fuzzy: true }))
  const isDeveloperActive = Boolean(matchRoute({ to: '/developer', fuzzy: true }))
  const isWorkflowsActive = Boolean(matchRoute({ to: '/workflows', fuzzy: true }))
  const isIntegrationsActive = Boolean(matchRoute({ to: '/integrations', fuzzy: true }))

  return (
    <aside className="flex w-60 shrink-0 flex-col border-r border-border bg-card">
      <div className="flex h-12 items-center justify-between border-b border-border px-3">
        <div className="flex items-center gap-2">
          <BrandLogo className="h-6" />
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

      <div className="border-b border-border p-3">
        <div className="flex items-center justify-between">
          <p className="type-caption font-medium uppercase tracking-wider text-subtle-foreground">
            Workspace
          </p>
          <span
            className="inline-flex items-center gap-1 type-micro text-subtle-foreground"
            title={`Realtime WebSocket: ${wsStatus}`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                wsStatus === 'connected'
                  ? 'bg-success'
                  : wsStatus === 'connecting'
                    ? 'bg-warning'
                    : 'bg-muted-foreground'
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
              className="mt-1.5 w-full rounded-md border border-border bg-muted px-2.5 py-1.5 text-xs font-medium text-foreground focus:outline-none"
            >
              {workspaces.map((ws) => (
                <option key={ws.id} value={ws.id}>
                  {ws.name} ({ws.role})
                </option>
              ))}
            </select>
          ) : (
            <div className="mt-1.5 flex items-center justify-between rounded-md border border-border bg-muted px-2.5 py-1.5">
              <div className="min-w-0">
                <p className="truncate text-xs font-medium">{currentWorkspace.name}</p>
                <p className="truncate font-mono type-micro text-subtle-foreground">
                  {currentWorkspace.id}
                </p>
              </div>
              <Badge>{currentWorkspace.role}</Badge>
            </div>
          )
        ) : (
          <p className="mt-1 text-xs text-subtle-foreground">Loading workspace...</p>
        )}

        {canCreateWorkspace && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="mt-1.5 h-7 w-full justify-start px-2 text-xs"
            onClick={onCreateWorkspaceClick}
          >
            <Plus className="h-3.5 w-3.5" />
            New Workspace
          </Button>
        )}
      </div>

      <nav className="flex-1 space-y-4 overflow-y-auto p-2">
        <div>
          <p className="px-2 pb-1 type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
            Inbox Views
          </p>
          <div className="space-y-0.5">
            {VIEW_ITEMS.map((item) => {
              const Icon = item.icon
              const isActive = activeView === item.id
              const count = counts[item.id]
              return (
                <Link
                  key={item.id}
                  to="/inbox/$view/{-$conversationId}"
                  params={{ view: item.id, conversationId: undefined }}
                  className={`flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-xs transition-colors ${
                    isActive
                      ? 'bg-accent font-medium text-accent-foreground'
                      : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
                  }`}
                >
                  <Icon
                    className={`h-3.5 w-3.5 ${isActive ? 'text-primary-text' : 'text-subtle-foreground'}`}
                  />
                  <span>{item.label}</span>
                  <span className="ml-auto font-mono type-caption tabular-nums text-subtle-foreground">
                    {count}
                  </span>
                </Link>
              )
            })}
          </div>
        </div>

        <div>
          <p className="px-2 pb-1 type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
            Workspace
          </p>
          <div className="space-y-0.5">
            <Link
              to="/teams"
              className={`flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-xs transition-colors ${
                isTeamsActive
                  ? 'bg-accent font-medium text-accent-foreground'
                  : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
              }`}
            >
              <Users className="h-3.5 w-3.5 text-subtle-foreground" />
              <span>Teams</span>
              <span className="ml-auto font-mono type-caption tabular-nums text-subtle-foreground">
                {teamsCount}
              </span>
            </Link>
            <Link
              to="/channels"
              className={`flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-xs transition-colors ${
                isChannelsActive
                  ? 'bg-accent font-medium text-accent-foreground'
                  : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
              }`}
            >
              <Mail className="h-3.5 w-3.5 text-subtle-foreground" />
              <span>Email Channels</span>
            </Link>
            <Link
              to="/proactive"
              className={`flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-xs transition-colors ${isProactiveActive ? 'bg-accent font-medium text-accent-foreground' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'}`}
            >
              <Bot className="h-3.5 w-3.5 text-subtle-foreground" />
              <span>Proactive</span>
            </Link>
            <Link
              to="/privacy"
              className={`flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-xs transition-colors ${isPrivacyActive ? 'bg-accent font-medium text-accent-foreground' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'}`}
            >
              <Bot className="h-3.5 w-3.5 text-subtle-foreground" />
              <span>Privacy</span>
            </Link>
            <Link
              to="/analytics"
              className={`flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-xs transition-colors ${isAnalyticsActive ? 'bg-accent font-medium text-accent-foreground' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'}`}
            >
              <Shield className="h-3.5 w-3.5 text-subtle-foreground" />
              <span>Analytics</span>
            </Link>
            <Link
              to="/knowledge"
              className={`flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-xs transition-colors ${
                isKnowledgeActive
                  ? 'bg-accent font-medium text-accent-foreground'
                  : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
              }`}
            >
              <BookOpen className="h-3.5 w-3.5 text-subtle-foreground" />
              <span>Knowledge Base</span>
            </Link>
            <Link
              to="/ai"
              className={`flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-xs transition-colors ${
                isAiActive
                  ? 'bg-accent font-medium text-accent-foreground'
                  : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
              }`}
            >
              <Bot className="h-3.5 w-3.5 text-subtle-foreground" />
              <span>AI Engine</span>
            </Link>
            <Link
              to="/mcp"
              className={`flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-xs transition-colors ${
                isMcpActive
                  ? 'bg-accent font-medium text-accent-foreground'
                  : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
              }`}
            >
              <Plug className="h-3.5 w-3.5 text-subtle-foreground" />
              <span>MCP Tools</span>
            </Link>
            <Link
              to="/workflows"
              className={`flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-xs transition-colors ${isWorkflowsActive ? 'bg-accent font-medium text-accent-foreground' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'}`}
            >
              <Workflow className="h-3.5 w-3.5 text-subtle-foreground" />
              <span>Workflows</span>
            </Link>
            <Link
              to="/integrations"
              className={`flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-xs transition-colors ${isIntegrationsActive ? 'bg-accent font-medium text-accent-foreground' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'}`}
            >
              <GitBranch className="h-3.5 w-3.5 text-subtle-foreground" />
              <span>Integrations</span>
            </Link>
            <Link
              to="/developer"
              className={`flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-xs transition-colors ${isDeveloperActive ? 'bg-accent font-medium text-accent-foreground' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'}`}
            >
              <Code2 className="h-3.5 w-3.5 text-subtle-foreground" />
              <span>Developer</span>
            </Link>
            <div className="flex items-center gap-2 rounded-md px-2.5 py-1.5 text-xs text-subtle-foreground">
              <Shield className="h-3.5 w-3.5" />
              <span>RLS Isolation Active</span>
            </div>
          </div>
        </div>
      </nav>

      <div className="border-t border-border p-2">
        <button
          type="button"
          onClick={() => setShortcutsModalOpen(true)}
          className="mb-2 flex w-full items-center justify-between rounded-md px-2.5 py-1 type-caption text-subtle-foreground hover:bg-accent hover:text-foreground"
        >
          <span className="inline-flex items-center gap-1.5">
            <Keyboard className="h-3 w-3" />
            Shortcuts
          </span>
          <kbd className="rounded border border-border px-1 font-mono type-micro">?</kbd>
        </button>

        <div className="flex items-center justify-between px-1 py-1">
          <div className="min-w-0">
            <p className="truncate text-xs font-medium">{userName}</p>
            <p className="truncate type-caption text-subtle-foreground">{userEmail}</p>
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

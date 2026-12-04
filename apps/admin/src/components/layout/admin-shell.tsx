import { useQuery } from '@tanstack/react-query'
import { Link, Outlet, useMatchRoute } from '@tanstack/react-router'
import {
  Activity,
  Bot,
  Building2,
  Command as CommandIcon,
  FileText,
  Gauge,
  LayoutDashboard,
  LogOut,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  ShieldAlert,
  Sun,
  Users
} from 'lucide-react'
import { BrandIcon, BrandLogo } from '@/components/brand/brand-logo'
import { CommandPalette } from '@/components/layout/command-palette'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { fetchAdminSettings } from '@/lib/admin-api'
import { useAdminAuth } from '@/lib/admin-auth-context'
import { cn } from '@/lib/utils'
import { useUiStore } from '@/stores/ui-store'

const NAV_ITEMS = [
  { label: 'Command Center', to: '/', icon: LayoutDashboard, exact: true },
  { label: 'AI Engine Studio', to: '/ai', icon: Bot, exact: false },
  { label: 'Workspaces', to: '/workspaces', icon: Building2, exact: false },
  { label: 'Users & Access', to: '/users', icon: Users, exact: false },
  { label: 'Analytics & Economics', to: '/analytics', icon: Gauge, exact: false },
  { label: 'System Ops', to: '/system', icon: Activity, exact: false },
  { label: 'Global Settings', to: '/settings', icon: Settings, exact: false },
  { label: 'Audit Logs', to: '/audit-logs', icon: FileText, exact: false }
] as const

export function AdminShell() {
  const { me, onSignedOut } = useAdminAuth()
  const matchRoute = useMatchRoute()
  const theme = useUiStore((s) => s.theme)
  const isCollapsed = useUiStore((s) => s.isSidebarCollapsed)
  const toggleTheme = useUiStore((s) => s.toggleTheme)
  const toggleSidebar = useUiStore((s) => s.toggleSidebar)
  const setCommandPaletteOpen = useUiStore((s) => s.setCommandPaletteOpen)

  const settingsQuery = useQuery({
    queryKey: ['admin-settings'],
    queryFn: fetchAdminSettings
  })
  const killSwitchMode = settingsQuery.data?.killSwitch.mode ?? 'active'

  return (
    <div className="flex h-screen w-full overflow-hidden bg-background text-foreground">
      <aside
        className={cn(
          'flex shrink-0 flex-col border-r border-border/80 bg-card/60 transition-[width] duration-200',
          isCollapsed ? 'w-16' : 'w-64'
        )}
      >
        <div className="flex h-14 items-center justify-between border-b border-border/80 px-3.5">
          {isCollapsed ? (
            <Link to="/" className="mx-auto">
              <BrandIcon className="h-6 w-6" />
            </Link>
          ) : (
            <Link to="/" className="flex items-center gap-2 min-w-0">
              <BrandLogo className="h-5" />
              <Badge pill tone="accent" className="type-micro">
                ADMIN
              </Badge>
            </Link>
          )}
          {!isCollapsed ? (
            <Button
              variant="ghost"
              size="icon"
              onClick={toggleSidebar}
              aria-label="Collapse sidebar"
              className="h-7 w-7"
            >
              <PanelLeftClose className="h-3.5 w-3.5" />
            </Button>
          ) : null}
        </div>

        {isCollapsed ? (
          <div className="flex justify-center border-b border-border/70 py-2">
            <Button
              variant="ghost"
              size="icon"
              onClick={toggleSidebar}
              aria-label="Expand sidebar"
              className="h-7 w-7"
            >
              <PanelLeftOpen className="h-3.5 w-3.5" />
            </Button>
          </div>
        ) : (
          <div className="border-b border-border/70 px-3 py-2.5 space-y-2">
            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              className="flex w-full cursor-pointer items-center justify-between rounded-lg border border-border/80 bg-background/70 px-2.5 py-1.5 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
            >
              <span className="flex items-center gap-1.5">
                <CommandIcon className="h-3 w-3" /> Quick jump...
              </span>
              <kbd className="font-mono type-micro text-subtle-foreground">⌘K</kbd>
            </button>
            <div className="flex items-center justify-between gap-1.5 px-0.5">
              <Badge dot pill tone={me.deploymentMode === 'cloud' ? 'info' : 'neutral'}>
                {me.deploymentMode}
              </Badge>
              <Badge
                dot
                pill
                tone={
                  killSwitchMode === 'active'
                    ? 'success'
                    : killSwitchMode === 'copilot_only'
                      ? 'warning'
                      : 'destructive'
                }
              >
                AI: {killSwitchMode === 'active' ? 'Live' : killSwitchMode}
              </Badge>
            </div>
          </div>
        )}

        <nav className="flex-1 space-y-0.5 overflow-y-auto p-2">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon
            const active = Boolean(matchRoute({ to: item.to, fuzzy: !item.exact }))
            return (
              <Link
                key={item.to}
                to={item.to}
                title={isCollapsed ? item.label : undefined}
                className={cn(
                  'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors',
                  active
                    ? 'bg-primary-subtle/80 text-primary-text border border-primary/25'
                    : 'text-muted-foreground hover:bg-accent/70 hover:text-foreground border border-transparent',
                  isCollapsed && 'justify-center px-0'
                )}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {!isCollapsed ? <span className="truncate">{item.label}</span> : null}
              </Link>
            )
          })}
        </nav>

        <div className="border-t border-border/80 p-2.5 space-y-2">
          {!isCollapsed ? (
            <div className="rounded-lg border border-border/70 bg-background/60 px-2.5 py-2">
              <p className="truncate text-xs font-medium text-foreground">{me.user.name}</p>
              <p className="truncate font-mono type-micro text-muted-foreground">{me.user.email}</p>
              <div className="mt-1.5 flex items-center gap-1.5">
                <Badge pill tone="accent" className="type-micro">
                  {me.user.platformRole}
                </Badge>
              </div>
            </div>
          ) : null}

          <div
            className={cn('flex items-center gap-1', isCollapsed ? 'flex-col' : 'justify-between')}
          >
            <Button
              variant="ghost"
              size="sm"
              onClick={toggleTheme}
              className={cn('text-xs', isCollapsed ? 'w-9 px-0' : 'flex-1 justify-start')}
            >
              {theme === 'dark' ? (
                <Sun className="h-3.5 w-3.5" />
              ) : (
                <Moon className="h-3.5 w-3.5" />
              )}
              {!isCollapsed ? <span>{theme === 'dark' ? 'Light' : 'Dark'}</span> : null}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={onSignedOut}
              title="Sign out"
              className={cn('text-xs text-muted-foreground', isCollapsed ? 'w-9 px-0' : '')}
            >
              <LogOut className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </aside>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {killSwitchMode !== 'active' ? (
          <div className="flex items-center justify-between gap-3 border-b border-warning/40 bg-warning-subtle/70 px-6 py-2 text-xs text-warning">
            <div className="flex items-center gap-2 font-medium">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              <span>
                Global AI Kill Switch is active ({killSwitchMode})
                {settingsQuery.data?.killSwitch.reason
                  ? ` — ${settingsQuery.data.killSwitch.reason}`
                  : ''}
              </span>
            </div>
            <Link to="/ai" className="underline hover:opacity-80">
              Manage in AI Studio
            </Link>
          </div>
        ) : null}

        <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
          <Outlet />
        </div>
      </div>

      <CommandPalette />
    </div>
  )
}

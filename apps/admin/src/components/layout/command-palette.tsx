import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { Command } from 'cmdk'
import {
  Activity,
  Bot,
  Building2,
  Cpu,
  FileText,
  Gauge,
  LayoutDashboard,
  RefreshCw,
  Search,
  Settings,
  Users
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { fetchAdminWorkspaces, syncGatewayModels } from '@/lib/admin-api'
import { toast } from '@/stores/toast-store'
import { useUiStore } from '@/stores/ui-store'

const NAV_ROUTES = [
  { label: 'Command Center', to: '/', icon: LayoutDashboard, keywords: 'overview home kpis' },
  {
    label: 'AI Engine Studio',
    to: '/ai',
    icon: Bot,
    keywords: 'models gateway routing playground'
  },
  { label: 'Workspaces Directory', to: '/workspaces', icon: Building2, keywords: 'tenants plans' },
  { label: 'Users & Platform Access', to: '/users', icon: Users, keywords: 'roles 2fa sessions' },
  { label: 'Analytics & AI Economics', to: '/analytics', icon: Gauge, keywords: 'spend latency' },
  { label: 'System Operations', to: '/system', icon: Activity, keywords: 'pgboss queues jobs' },
  { label: 'Global Settings & Banners', to: '/settings', icon: Settings, keywords: 'flags signup' },
  { label: 'Audit Logs', to: '/audit-logs', icon: FileText, keywords: 'history security' }
] as const

export function CommandPalette() {
  const navigate = useNavigate()
  const open = useUiStore((s) => s.isCommandPaletteOpen)
  const setOpen = useUiStore((s) => s.setCommandPaletteOpen)
  const [search, setSearch] = useState('')

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setOpen(!open)
      } else if (event.key === 'Escape' && open) {
        setOpen(false)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, setOpen])

  const workspacesQuery = useQuery({
    queryKey: ['admin-cmd-workspaces'],
    queryFn: () => fetchAdminWorkspaces({ limit: 40 }),
    enabled: open
  })

  if (!open) return null

  function go(to: string) {
    setOpen(false)
    setSearch('')
    void navigate({ to: to as never })
  }

  async function handleSyncGateway() {
    setOpen(false)
    try {
      const res = await syncGatewayModels()
      toast.success('Gateway models synced', `${res.created} added, ${res.updated} updated`)
    } catch (err) {
      toast.error('Gateway sync failed', err instanceof Error ? err.message : 'Unknown error')
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-[14vh] p-4">
      <button
        type="button"
        aria-label="Close command palette"
        onClick={() => setOpen(false)}
        className="fixed inset-0 bg-black/60 backdrop-blur-xs"
      />
      <div className="dialog-enter relative z-10 w-full max-w-xl overflow-hidden rounded-2xl border border-border/90 bg-popover text-popover-foreground shadow-overlay">
        <Command label="Admin command palette" className="flex flex-col">
          <div className="flex items-center gap-2 border-b border-border/80 px-3.5 py-2.5">
            <Search className="h-4 w-4 text-subtle-foreground" />
            <Command.Input
              value={search}
              onValueChange={setSearch}
              placeholder="Jump to view, workspace slug, or run action..."
              className="w-full bg-transparent text-xs text-foreground placeholder:text-subtle-foreground focus:outline-none"
              autoFocus
            />
            <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono type-micro text-subtle-foreground">
              ESC
            </kbd>
          </div>

          <Command.List className="max-h-80 overflow-y-auto p-2 text-xs">
            <Command.Empty className="py-8 text-center text-muted-foreground">
              No matching command or workspace.
            </Command.Empty>

            <Command.Group
              heading="Navigation"
              className="px-2 py-1 text-[11px] font-medium text-subtle-foreground"
            >
              {NAV_ROUTES.map((item) => {
                const Icon = item.icon
                return (
                  <Command.Item
                    key={item.to}
                    value={`${item.label} ${item.keywords}`}
                    onSelect={() => go(item.to)}
                    className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-foreground aria-selected:bg-accent"
                  >
                    <Icon className="h-3.5 w-3.5 text-primary-text" />
                    <span>{item.label}</span>
                  </Command.Item>
                )
              })}
            </Command.Group>

            <Command.Group
              heading="Quick Actions"
              className="mt-1 px-2 py-1 text-[11px] font-medium text-subtle-foreground"
            >
              <Command.Item
                value="Sync Vercel AI Gateway Models"
                onSelect={() => void handleSyncGateway()}
                className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-foreground aria-selected:bg-accent"
              >
                <RefreshCw className="h-3.5 w-3.5 text-primary-text" />
                <span>Sync Models from Vercel AI Gateway</span>
              </Command.Item>
              <Command.Item
                value="Test Models in AI Playground"
                onSelect={() => go('/ai')}
                className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-foreground aria-selected:bg-accent"
              >
                <Cpu className="h-3.5 w-3.5 text-primary-text" />
                <span>Open AI Engine Studio</span>
              </Command.Item>
            </Command.Group>

            {(workspacesQuery.data?.workspaces.length ?? 0) > 0 ? (
              <Command.Group
                heading="Workspaces"
                className="mt-1 px-2 py-1 text-[11px] font-medium text-subtle-foreground"
              >
                {workspacesQuery.data?.workspaces.map((ws) => (
                  <Command.Item
                    key={ws.id}
                    value={`${ws.name} ${ws.slug} ${ws.planTier}`}
                    onSelect={() => go(`/workspaces/${ws.id}`)}
                    className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-foreground aria-selected:bg-accent"
                  >
                    <div className="flex items-center gap-2 truncate">
                      <Building2 className="h-3.5 w-3.5 shrink-0 text-subtle-foreground" />
                      <span className="truncate font-medium">{ws.name}</span>
                      <span className="font-mono type-micro text-muted-foreground">/{ws.slug}</span>
                    </div>
                    <span className="rounded bg-muted px-1.5 py-0.5 font-mono type-micro uppercase text-muted-foreground">
                      {ws.planTier}
                    </span>
                  </Command.Item>
                ))}
              </Command.Group>
            ) : null}
          </Command.List>
        </Command>
      </div>
    </div>
  )
}

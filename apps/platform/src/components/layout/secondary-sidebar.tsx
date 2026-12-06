import type {
  InboxUnreadCountsDto,
  InboxView,
  InboxViewCountsDto,
  SavedViewDto,
  WorkspaceSummary
} from '@subiza/shared'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useMatchRoute, useNavigate } from '@tanstack/react-router'
import { Bookmark, PanelLeftClose, Search, ShieldCheck, Trash2, Users } from 'lucide-react'
import {
  INBOX_VIEW_ITEMS,
  type NavDomainId,
  PRIMARY_DOMAINS
} from '@/components/layout/navigation-config'
import { deleteSavedView } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useInboxStore } from '@/stores/inbox-store'
import { useUiStore } from '@/stores/ui-store'

interface SecondarySidebarProps {
  activeDomain: NavDomainId
  activeInboxView: InboxView | null
  currentWorkspace: WorkspaceSummary | null
  counts: InboxViewCountsDto
  unreadByView?: InboxUnreadCountsDto['byView'] | undefined
  savedViews?: SavedViewDto[] | undefined
  teamsCount: number
}

export function SecondarySidebar({
  activeDomain,
  activeInboxView,
  currentWorkspace,
  counts,
  unreadByView,
  savedViews = [],
  teamsCount
}: SecondarySidebarProps) {
  const { isSidebarCollapsed, toggleSidebar } = useUiStore()
  const { setCommandPaletteOpen, wsStatus, setActiveFilters, setSorting } = useInboxStore()
  const matchRoute = useMatchRoute()
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const deleteViewMutation = useMutation({
    mutationFn: (viewId: string) => deleteSavedView(currentWorkspace?.id ?? '', viewId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['saved-views', currentWorkspace?.id] })
    }
  })

  const domainConfig = PRIMARY_DOMAINS.find((d) => d.id === activeDomain)
  const hasSubItems = activeDomain === 'inbox' || Boolean(domainConfig?.subItems?.length)

  if (!hasSubItems || isSidebarCollapsed) return null

  return (
    <aside
      aria-label="Section navigation"
      className="hidden lg:flex w-56 shrink-0 flex-col border-r border-border/80 bg-card/55 select-none"
    >
      <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border/80 px-3.5">
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold tracking-tight text-foreground">
            {activeDomain === 'inbox'
              ? (currentWorkspace?.name ?? 'Workspace')
              : domainConfig?.label}
          </p>
          <p className="flex items-center gap-1.5 type-micro text-subtle-foreground">
            <span
              className={cn(
                'h-1.5 w-1.5 rounded-full',
                wsStatus === 'connected'
                  ? 'bg-success'
                  : wsStatus === 'connecting'
                    ? 'bg-warning'
                    : 'bg-subtle-foreground'
              )}
            />
            {activeDomain === 'inbox'
              ? wsStatus === 'connected'
                ? 'Realtime sync'
                : wsStatus === 'connecting'
                  ? 'Connecting...'
                  : 'Offline'
              : 'Workspace section'}
          </p>
        </div>

        <button
          type="button"
          onClick={toggleSidebar}
          aria-label="Collapse sidebar"
          title="Collapse sidebar (Cmd/Ctrl+B)"
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-subtle-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          <PanelLeftClose className="h-3.5 w-3.5" />
        </button>
      </div>

      {activeDomain === 'inbox' ? (
        <div className="flex flex-1 flex-col justify-between overflow-y-auto p-2.5">
          <div className="space-y-4">
            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              className="flex w-full cursor-pointer items-center justify-between rounded-lg border border-border/80 bg-background/70 px-2.5 py-1.5 text-xs text-subtle-foreground transition-colors hover:border-border hover:text-foreground"
            >
              <span className="inline-flex items-center gap-2">
                <Search className="h-3.5 w-3.5" />
                <span>Quick jump...</span>
              </span>
              <kbd className="rounded border border-border bg-muted px-1 font-mono type-micro text-muted-foreground">
                ⌘K
              </kbd>
            </button>

            <div>
              <p className="px-2 pb-1.5 type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
                Views
              </p>
              <div className="space-y-0.5">
                {INBOX_VIEW_ITEMS.map((item) => {
                  const Icon = item.icon
                  const isActive = activeInboxView === item.id
                  const count = counts[item.id]
                  return (
                    <Link
                      key={item.id}
                      to="/inbox/$view/{-$conversationId}"
                      params={{ view: item.id, conversationId: undefined }}
                      className={cn(
                        'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs transition-colors',
                        isActive
                          ? 'bg-accent font-medium text-foreground shadow-[inset_0_1px_0_rgb(255_255_255/0.04)]'
                          : 'text-muted-foreground hover:bg-accent/55 hover:text-foreground'
                      )}
                    >
                      <Icon
                        className={cn(
                          'h-3.5 w-3.5 shrink-0',
                          isActive ? 'text-primary-text' : 'text-subtle-foreground'
                        )}
                      />
                      <span className="truncate">{item.label}</span>
                      <span className="ml-auto flex items-center gap-1">
                        {(unreadByView?.[item.id] ?? 0) > 0 ? (
                          <span
                            title={`${unreadByView?.[item.id]} unread`}
                            className="h-1.5 w-1.5 rounded-full bg-primary"
                          />
                        ) : null}
                        <span
                          className={cn(
                            'rounded-md px-1.5 py-0.5 font-mono type-micro tabular-nums',
                            isActive
                              ? 'bg-primary-subtle text-primary-text'
                              : 'text-subtle-foreground'
                          )}
                        >
                          {count}
                        </span>
                      </span>
                    </Link>
                  )
                })}
              </div>
            </div>

            <div>
              <p className="px-2 pb-1.5 type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
                Queues
              </p>
              <Link
                to="/teams"
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs text-muted-foreground transition-colors hover:bg-accent/55 hover:text-foreground"
              >
                <Users className="h-3.5 w-3.5 shrink-0 text-subtle-foreground" />
                <span className="truncate">Teams</span>
                <span className="ml-auto font-mono type-micro tabular-nums text-subtle-foreground">
                  {teamsCount}
                </span>
              </Link>
            </div>

            {savedViews.length > 0 ? (
              <div>
                <p className="px-2 pb-1.5 type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
                  Saved Views
                </p>
                <div className="space-y-0.5">
                  {savedViews.map((sv) => (
                    <div
                      key={sv.id}
                      className="group flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs text-muted-foreground hover:bg-accent/55 hover:text-foreground"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setActiveFilters(sv.filters)
                          setSorting(sv.sortBy, sv.sortDir)
                          void navigate({
                            to: '/inbox/$view/{-$conversationId}',
                            params: { view: 'all_open', conversationId: undefined }
                          })
                        }}
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
                      >
                        <Bookmark className="h-3 w-3 shrink-0 text-primary-text" />
                        <span className="truncate">{sv.name}</span>
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete view ${sv.name}`}
                        onClick={() => deleteViewMutation.mutate(sv.id)}
                        className="hidden cursor-pointer rounded p-0.5 text-subtle-foreground hover:text-destructive group-hover:inline-flex"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          <div className="mt-4 rounded-xl border border-border/70 bg-background/50 px-3 py-2.5">
            <div className="flex items-center gap-2 text-xs font-medium text-foreground">
              <ShieldCheck className="h-3.5 w-3.5 text-success" />
              <span>Workspace Isolated</span>
            </div>
            <p className="mt-0.5 type-micro leading-relaxed text-subtle-foreground">
              Tenant RLS policies enforce workspace data isolation.
            </p>
          </div>
        </div>
      ) : (
        <nav className="flex-1 space-y-1 overflow-y-auto p-2.5">
          {domainConfig?.subItems?.map((item) => {
            const Icon = item.icon
            const isActive = Boolean(matchRoute({ to: item.to, fuzzy: true }))
            return (
              <Link
                key={item.to}
                to={item.to}
                className={cn(
                  'flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2.5 text-left transition-colors',
                  isActive
                    ? 'bg-accent text-foreground shadow-[inset_0_1px_0_rgb(255_255_255/0.04)]'
                    : 'text-muted-foreground hover:bg-accent/55 hover:text-foreground'
                )}
              >
                <Icon
                  className={cn(
                    'mt-0.5 h-3.5 w-3.5 shrink-0',
                    isActive ? 'text-primary-text' : 'text-subtle-foreground'
                  )}
                />
                <div className="min-w-0">
                  <p className={cn('truncate text-xs', isActive ? 'font-semibold' : 'font-medium')}>
                    {item.label}
                  </p>
                  <p className="mt-0.5 truncate type-micro text-subtle-foreground">
                    {item.description}
                  </p>
                </div>
              </Link>
            )
          })}
        </nav>
      )}
    </aside>
  )
}

import { Trans, useLingui } from '@lingui/react/macro'
import type { InboxView, InboxViewCountsDto, WorkspaceSummary } from '@subiza/shared'
import { Link, useMatchRoute } from '@tanstack/react-router'
import { LogOut, Menu, Moon, Plus, Search, Sun, X } from 'lucide-react'
import { useState } from 'react'
import { BrandLogo } from '@/components/brand/brand-logo'
import { INBOX_VIEW_ITEMS, PRIMARY_DOMAINS } from '@/components/layout/navigation-config'
import { NotificationBell } from '@/components/notifications/notification-bell'
import { Avatar } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/select'
import { cn } from '@/lib/utils'
import { useInboxStore } from '@/stores/inbox-store'
import { useUiStore } from '@/stores/ui-store'

interface MobileNavBarProps {
  activeInboxView: InboxView | null
  workspaces: WorkspaceSummary[]
  currentWorkspace: WorkspaceSummary | null
  counts: InboxViewCountsDto
  userName: string
  userEmail: string
  canCreateWorkspace: boolean
  onCreateWorkspaceClick: () => void
  onSignedOut: () => void
}

export function MobileNavBar({
  activeInboxView,
  workspaces,
  currentWorkspace,
  counts,
  userName,
  userEmail,
  canCreateWorkspace,
  onCreateWorkspaceClick,
  onSignedOut
}: MobileNavBarProps) {
  const [drawerOpen, setDrawerOpen] = useState(false)
  const { theme, toggleTheme, setActiveWorkspaceId } = useUiStore()
  const { setCommandPaletteOpen, wsStatus } = useInboxStore()
  const { t, i18n } = useLingui()
  const matchRoute = useMatchRoute()

  return (
    <>
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-border/80 bg-card px-3 lg:hidden">
        <div className="flex items-center gap-2.5">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => setDrawerOpen(true)}
            aria-label={t`Open navigation menu`}
            className="h-8 w-8"
          >
            <Menu className="h-4 w-4" />
          </Button>
          <BrandLogo className="h-5" />
          {currentWorkspace ? (
            <Badge
              dot
              tone={wsStatus === 'connected' ? 'success' : 'neutral'}
              className="hidden sm:inline-flex"
            >
              {currentWorkspace.name}
            </Badge>
          ) : null}
        </div>

        <div className="flex items-center gap-1">
          <NotificationBell workspaceId={currentWorkspace?.id ?? null} side="bottom" align="end" />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => setCommandPaletteOpen(true)}
            aria-label={t`Open command palette`}
            className="h-8 w-8"
          >
            <Search className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={toggleTheme}
            aria-label={t`Toggle color theme`}
            className="h-8 w-8"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </Button>
        </div>
      </header>

      {drawerOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <button
            type="button"
            aria-label={t`Close navigation menu`}
            onClick={() => setDrawerOpen(false)}
            className="fixed inset-0 bg-black/60 backdrop-blur-xs"
          />
          <aside className="drawer-enter relative z-10 flex h-full w-72 flex-col border-e border-border bg-card">
            <div className="flex h-12 items-center justify-between border-b border-border px-4">
              <BrandLogo className="h-5" />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setDrawerOpen(false)}
                aria-label={t({
                  message: 'Close menu',
                  comment: 'Aria label for mobile navigation drawer close button'
                })}
                className="h-7 w-7"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>

            <div className="border-b border-border p-3 space-y-2">
              <p className="type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
                <Trans comment="Section heading for workspace switcher in mobile nav">
                  Workspace
                </Trans>
              </p>
              {currentWorkspace ? (
                <Select
                  aria-label={t`Select workspace`}
                  value={currentWorkspace.id}
                  onChange={(e) => setActiveWorkspaceId(e.target.value)}
                >
                  {workspaces.map((ws) => (
                    <option key={ws.id} value={ws.id}>
                      {ws.name} ({ws.role})
                    </option>
                  ))}
                </Select>
              ) : null}
              {canCreateWorkspace ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  className="w-full justify-start"
                  onClick={() => {
                    setDrawerOpen(false)
                    onCreateWorkspaceClick()
                  }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  <Trans>New Workspace</Trans>
                </Button>
              ) : null}
            </div>

            <nav className="flex-1 space-y-5 overflow-y-auto p-3">
              <div>
                <p className="px-2 pb-1.5 type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
                  <Trans>Inbox Views</Trans>
                </p>
                <div className="space-y-0.5">
                  {INBOX_VIEW_ITEMS.map((item) => {
                    const Icon = item.icon
                    const isActive = activeInboxView === item.id
                    return (
                      <Link
                        key={item.id}
                        to="/inbox/$view/{-$conversationId}"
                        params={{ view: item.id, conversationId: undefined }}
                        onClick={() => setDrawerOpen(false)}
                        className={cn(
                          'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs',
                          isActive
                            ? 'bg-accent font-medium text-foreground'
                            : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
                        )}
                      >
                        <Icon className={cn('h-3.5 w-3.5', isActive && 'text-primary-text')} />
                        <span>{i18n._(item.label)}</span>
                        <span className="ms-auto font-mono type-micro tabular-nums text-subtle-foreground">
                          {counts[item.id]}
                        </span>
                      </Link>
                    )
                  })}
                </div>
              </div>

              {PRIMARY_DOMAINS.filter((d) => d.id !== 'inbox').map((domain) => (
                <div key={domain.id}>
                  <p className="px-2 pb-1.5 type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
                    {i18n._(domain.label)}
                  </p>
                  <div className="space-y-0.5">
                    {domain.subItems ? (
                      domain.subItems.map((sub) => {
                        const SubIcon = sub.icon
                        const isActive = Boolean(matchRoute({ to: sub.to, fuzzy: true }))
                        return (
                          <Link
                            key={sub.to}
                            to={sub.to}
                            onClick={() => setDrawerOpen(false)}
                            className={cn(
                              'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs',
                              isActive
                                ? 'bg-accent font-medium text-foreground'
                                : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
                            )}
                          >
                            <SubIcon
                              className={cn('h-3.5 w-3.5', isActive && 'text-primary-text')}
                            />
                            <span>{i18n._(sub.label)}</span>
                          </Link>
                        )
                      })
                    ) : domain.defaultRoute !== '/inbox/$view/{-$conversationId}' ? (
                      <Link
                        to={domain.defaultRoute}
                        onClick={() => setDrawerOpen(false)}
                        className={cn(
                          'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs',
                          matchRoute({ to: domain.defaultRoute, fuzzy: true })
                            ? 'bg-accent font-medium text-foreground'
                            : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
                        )}
                      >
                        <domain.icon className="h-3.5 w-3.5" />
                        <span>{i18n._(domain.label)}</span>
                      </Link>
                    ) : null}
                  </div>
                </div>
              ))}
            </nav>

            <div className="flex items-center justify-between border-t border-border p-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <Avatar name={userName} size="sm" tone="gold" />
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium">{userName}</p>
                  <p className="truncate type-micro text-subtle-foreground">{userEmail}</p>
                </div>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={onSignedOut}
                aria-label={t`Sign out`}
              >
                <LogOut className="h-3.5 w-3.5" />
              </Button>
            </div>
          </aside>
        </div>
      ) : null}
    </>
  )
}

import { Trans, useLingui } from '@lingui/react/macro'
import type { WorkspaceSummary } from '@subiza/shared'
import { Link, useNavigate } from '@tanstack/react-router'
import {
  Check,
  ChevronsUpDown,
  Keyboard,
  KeyRound,
  LogOut,
  Moon,
  PanelLeftOpen,
  Plus,
  Search,
  Settings,
  Sun
} from 'lucide-react'
import { useState } from 'react'
import { BrandIcon } from '@/components/brand/brand-logo'
import { type NavDomainId, PRIMARY_DOMAINS } from '@/components/layout/navigation-config'
import { NotificationBell } from '@/components/notifications/notification-bell'
import { Avatar } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { MenuItem, MenuLabel, MenuSeparator, PopoverMenu } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { useInboxStore, type WsConnectionStatus } from '@/stores/inbox-store'
import { useUiStore } from '@/stores/ui-store'

interface PrimaryRailProps {
  activeDomain: NavDomainId
  hasSecondarySidebar: boolean
  openInboxCount: number
  workspaces: WorkspaceSummary[]
  currentWorkspace: WorkspaceSummary | null
  wsStatus: WsConnectionStatus
  userName: string
  userEmail: string
  canCreateWorkspace: boolean
  onCreateWorkspaceClick: () => void
  onSignedOut: () => void
}

export function PrimaryRail({
  activeDomain,
  hasSecondarySidebar,
  openInboxCount,
  workspaces,
  currentWorkspace,
  wsStatus,
  userName,
  userEmail,
  canCreateWorkspace,
  onCreateWorkspaceClick,
  onSignedOut
}: PrimaryRailProps) {
  const { theme, toggleTheme, isSidebarCollapsed, toggleSidebar, setActiveWorkspaceId } =
    useUiStore()
  const { setCommandPaletteOpen, setShortcutsModalOpen } = useInboxStore()
  const { t, i18n } = useLingui()
  const navigate = useNavigate()
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false)
  const [accountMenuOpen, setAccountMenuOpen] = useState(false)

  const wsBadgeText =
    wsStatus === 'connected' ? t`Live` : wsStatus === 'connecting' ? t`Syncing` : t`Offline`

  return (
    <aside
      aria-label={t`Primary navigation`}
      className="hidden lg:flex w-[60px] shrink-0 flex-col items-center justify-between border-e border-border/80 bg-card py-2.5 select-none"
    >
      <div className="flex w-full flex-col items-center gap-3">
        {/* Workspace switcher anchored on Subiza brand mark */}
        <PopoverMenu
          open={workspaceMenuOpen}
          onOpenChange={setWorkspaceMenuOpen}
          side="right"
          align="start"
          offset={10}
          menuClassName="w-64"
          trigger={
            <button
              type="button"
              aria-label={t`Switch workspace`}
              title={
                currentWorkspace ? `${currentWorkspace.name} (${wsBadgeText})` : t`Switch workspace`
              }
              className="group relative flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl border border-border/80 bg-muted/60 transition-[border-color,background-color,transform] duration-150 hover:border-primary/45 hover:bg-accent active:scale-[0.97]"
            >
              <BrandIcon className="h-5 w-5" />
              <span
                aria-hidden="true"
                className={cn(
                  'absolute -bottom-0.5 -end-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-card',
                  wsStatus === 'connected'
                    ? 'bg-success'
                    : wsStatus === 'connecting'
                      ? 'bg-warning'
                      : 'bg-subtle-foreground'
                )}
              />
            </button>
          }
        >
          <div className="flex items-center justify-between px-2.5 py-1.5">
            <span className="type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
              <Trans>Workspaces</Trans>
            </span>
            <Badge
              dot
              pill
              tone={
                wsStatus === 'connected'
                  ? 'success'
                  : wsStatus === 'connecting'
                    ? 'warning'
                    : 'neutral'
              }
            >
              {wsBadgeText}
            </Badge>
          </div>
          <MenuSeparator />
          <div className="max-h-56 overflow-y-auto">
            {workspaces.map((ws) => {
              const isSelected = ws.id === currentWorkspace?.id
              return (
                <MenuItem
                  key={ws.id}
                  selected={isSelected}
                  onSelect={() => {
                    setActiveWorkspaceId(ws.id)
                    setWorkspaceMenuOpen(false)
                  }}
                  icon={
                    isSelected ? (
                      <Check className="h-3.5 w-3.5 text-primary-text" />
                    ) : (
                      <ChevronsUpDown className="h-3.5 w-3.5 opacity-40" />
                    )
                  }
                  rightSlot={<Badge>{ws.role}</Badge>}
                >
                  <span className={cn(isSelected && 'font-semibold')}>{ws.name}</span>
                </MenuItem>
              )
            })}
          </div>
          {currentWorkspace ? (
            <>
              <MenuSeparator />
              <MenuItem
                icon={<Settings className="h-3.5 w-3.5 text-subtle-foreground" />}
                onSelect={() => {
                  setWorkspaceMenuOpen(false)
                  void navigate({ to: '/settings' })
                }}
              >
                <Trans>Workspace Settings</Trans>
              </MenuItem>
            </>
          ) : null}
          {canCreateWorkspace ? (
            <>
              {!currentWorkspace ? <MenuSeparator /> : null}
              <MenuItem
                icon={<Plus className="h-3.5 w-3.5 text-primary-text" />}
                onSelect={() => {
                  setWorkspaceMenuOpen(false)
                  onCreateWorkspaceClick()
                }}
              >
                <Trans>New Workspace</Trans>
              </MenuItem>
            </>
          ) : null}
        </PopoverMenu>

        <div className="h-px w-7 bg-border/80" />

        {/* 7 core product domains */}
        <nav className="flex w-full flex-col items-center gap-1 px-1.5">
          {PRIMARY_DOMAINS.map((domain) => {
            const Icon = domain.icon
            const isActive = activeDomain === domain.id
            const domainLabel = i18n._(domain.label)

            const content = (
              <>
                {isActive ? (
                  <span
                    aria-hidden="true"
                    className="absolute start-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-e-full bg-primary"
                  />
                ) : null}
                <Icon
                  className={cn(
                    'h-[18px] w-[18px] transition-colors',
                    isActive
                      ? 'text-primary-text'
                      : 'text-muted-foreground group-hover:text-foreground'
                  )}
                />
                {domain.id === 'inbox' && openInboxCount > 0 ? (
                  <span className="absolute -end-0.5 top-0.5 min-w-[16px] rounded-full bg-primary px-1 text-center font-mono text-[9px] font-semibold leading-[15px] text-primary-foreground shadow-sm">
                    {openInboxCount > 99 ? '99+' : openInboxCount}
                  </span>
                ) : null}
              </>
            )

            const itemClasses = cn(
              'group relative flex h-10 w-10 items-center justify-center rounded-xl transition-[background-color,color] duration-150',
              isActive
                ? 'bg-primary-subtle/80 text-primary-text shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--primary)_25%,transparent)]'
                : 'text-muted-foreground hover:bg-accent/70 hover:text-foreground'
            )

            if (domain.defaultRoute === '/inbox/$view/{-$conversationId}') {
              return (
                <Link
                  key={domain.id}
                  to="/inbox/$view/{-$conversationId}"
                  params={{ view: 'my_inbox', conversationId: undefined }}
                  aria-label={domainLabel}
                  title={domainLabel}
                  className={itemClasses}
                >
                  {content}
                </Link>
              )
            }

            return (
              <Link
                key={domain.id}
                to={domain.defaultRoute}
                aria-label={domainLabel}
                title={domainLabel}
                className={itemClasses}
              >
                {content}
              </Link>
            )
          })}
        </nav>
      </div>

      {/* Bottom utilities + profile popover */}
      <div className="flex w-full flex-col items-center gap-1.5 px-1.5">
        {hasSecondarySidebar && isSidebarCollapsed ? (
          <button
            type="button"
            onClick={toggleSidebar}
            aria-label={t`Expand sidebar`}
            title={t`Expand sidebar (Cmd/Ctrl+B)`}
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-accent/70 hover:text-foreground"
          >
            <PanelLeftOpen className="h-4 w-4" />
          </button>
        ) : null}

        <button
          type="button"
          onClick={() => setCommandPaletteOpen(true)}
          aria-label={t`Open command palette`}
          title={t`Command Palette (Cmd/Ctrl+K)`}
          className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-accent/70 hover:text-foreground"
        >
          <Search className="h-4 w-4" />
        </button>

        <NotificationBell workspaceId={currentWorkspace?.id ?? null} side="right" align="end" />

        <button
          type="button"
          onClick={toggleTheme}
          aria-label={t`Toggle color theme`}
          title={theme === 'dark' ? t`Switch to light mode` : t`Switch to dark mode`}
          className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-accent/70 hover:text-foreground"
        >
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>

        <button
          type="button"
          onClick={() => setShortcutsModalOpen(true)}
          aria-label={t`Keyboard shortcuts`}
          title={t`Keyboard Shortcuts (?)`}
          className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-accent/70 hover:text-foreground"
        >
          <Keyboard className="h-4 w-4" />
        </button>

        <div className="my-0.5 h-px w-7 bg-border/80" />

        <PopoverMenu
          open={accountMenuOpen}
          onOpenChange={setAccountMenuOpen}
          side="right"
          align="end"
          offset={10}
          menuClassName="w-60"
          trigger={
            <button
              type="button"
              aria-label={t`Account menu`}
              title={`${userName} (${userEmail})`}
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full transition-transform duration-150 hover:scale-105 active:scale-95"
            >
              <Avatar name={userName} size="md" tone="gold" status="online" />
            </button>
          }
        >
          <div className="px-2.5 py-2">
            <p className="truncate text-xs font-semibold text-foreground">{userName}</p>
            <p className="truncate type-caption text-muted-foreground">{userEmail}</p>
          </div>
          <MenuSeparator />
          <MenuLabel>
            <Trans>Session</Trans>
          </MenuLabel>
          <MenuItem
            icon={<KeyRound className="h-3.5 w-3.5" />}
            onSelect={() => {
              setAccountMenuOpen(false)
              void navigate({ to: '/settings/security' })
            }}
          >
            <Trans>Account security & language</Trans>
          </MenuItem>
          <MenuItem
            icon={<Keyboard className="h-3.5 w-3.5" />}
            rightSlot={<kbd className="font-mono type-micro text-subtle-foreground">?</kbd>}
            onSelect={() => {
              setAccountMenuOpen(false)
              setShortcutsModalOpen(true)
            }}
          >
            <Trans>Keyboard shortcuts</Trans>
          </MenuItem>
          <MenuItem
            icon={
              theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />
            }
            onSelect={() => {
              toggleTheme()
              setAccountMenuOpen(false)
            }}
          >
            {theme === 'dark' ? t`Light theme` : t`Dark theme`}
          </MenuItem>
          <MenuSeparator />
          <MenuItem
            tone="destructive"
            icon={<LogOut className="h-3.5 w-3.5" />}
            onSelect={() => {
              setAccountMenuOpen(false)
              onSignedOut()
            }}
          >
            <Trans>Sign out</Trans>
          </MenuItem>
        </PopoverMenu>
      </div>
    </aside>
  )
}

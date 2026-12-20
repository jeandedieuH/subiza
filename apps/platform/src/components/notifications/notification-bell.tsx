import { Trans, useLingui } from '@lingui/react/macro'
import type { AgentNotificationDto } from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { Bell, CheckCheck, ExternalLink } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { MenuSeparator, PopoverMenu } from '@/components/ui/dropdown-menu'
import { fetchNotifications, markAllNotificationsRead, markNotificationRead } from '@/lib/api'
import { cn } from '@/lib/utils'

interface NotificationBellProps {
  workspaceId: string | null
  side?: 'right' | 'bottom'
  align?: 'start' | 'end'
}

export function NotificationBell({
  workspaceId,
  side = 'right',
  align = 'end'
}: NotificationBellProps) {
  const { t } = useLingui()
  const [open, setOpen] = useState(false)
  const notificationsLabel = t`Notifications`
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const notificationsQuery = useQuery({
    queryKey: ['notifications', workspaceId],
    queryFn: () => fetchNotifications(workspaceId ?? ''),
    enabled: Boolean(workspaceId)
  })

  const markReadMutation = useMutation({
    mutationFn: (notificationId: string) => markNotificationRead(workspaceId ?? '', notificationId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications', workspaceId] })
      void queryClient.invalidateQueries({ queryKey: ['inbox-unread-counts', workspaceId] })
    }
  })

  const markAllMutation = useMutation({
    mutationFn: () => markAllNotificationsRead(workspaceId ?? ''),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications', workspaceId] })
      void queryClient.invalidateQueries({ queryKey: ['inbox-unread-counts', workspaceId] })
    }
  })

  const unreadCount = notificationsQuery.data?.unreadCount ?? 0
  const items = (notificationsQuery.data?.notifications ?? []).slice(0, 8)

  function handleOpenNotification(item: AgentNotificationDto) {
    if (!item.readAt) {
      markReadMutation.mutate(item.id)
    }
    setOpen(false)
    if (item.conversationId) {
      void navigate({
        to: '/inbox/$view/{-$conversationId}',
        params: { view: 'all_open', conversationId: item.conversationId }
      })
    } else {
      void navigate({ to: '/notifications' })
    }
  }

  return (
    <PopoverMenu
      open={open}
      onOpenChange={setOpen}
      side={side}
      align={align}
      offset={10}
      menuClassName="w-80"
      trigger={
        <button
          type="button"
          aria-label={notificationsLabel}
          title={notificationsLabel}
          className="relative flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-accent/70 hover:text-foreground"
        >
          <Bell className="h-4 w-4" />
          {unreadCount > 0 ? (
            <span className="absolute -right-0.5 top-0.5 min-w-[16px] rounded-full bg-destructive px-1 text-center font-mono text-[9px] font-semibold leading-[15px] text-white shadow-sm">
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          ) : null}
        </button>
      }
    >
      <div className="flex items-center justify-between px-2.5 py-1.5">
        <div className="flex items-center gap-2">
          <span className="type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
            <Trans>Notifications</Trans>
          </span>
          {unreadCount > 0 ? <Badge pill>{unreadCount}</Badge> : null}
        </div>
        {unreadCount > 0 ? (
          <button
            type="button"
            onClick={() => markAllMutation.mutate()}
            className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 type-micro text-primary-text hover:bg-primary-subtle/50"
          >
            <CheckCheck className="h-3 w-3" />
            <Trans>Mark all read</Trans>
          </button>
        ) : null}
      </div>
      <MenuSeparator />
      <div className="max-h-72 space-y-1 overflow-y-auto px-1">
        {items.length === 0 ? (
          <p className="px-2 py-6 text-center text-xs text-subtle-foreground">
            <Trans>You&apos;re all caught up.</Trans>
          </p>
        ) : (
          items.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => handleOpenNotification(item)}
              className={cn(
                'flex w-full cursor-pointer flex-col gap-0.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-accent',
                !item.readAt && 'bg-primary-subtle/35'
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-xs font-medium text-foreground">{item.title}</span>
                {!item.readAt ? (
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                ) : null}
              </div>
              {item.bodyPreview ? (
                <p className="line-clamp-2 type-caption text-muted-foreground">
                  {item.bodyPreview}
                </p>
              ) : null}
            </button>
          ))
        )}
      </div>
      <MenuSeparator />
      <Link
        to="/notifications"
        onClick={() => setOpen(false)}
        className="flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-primary-text hover:bg-accent"
      >
        <span>
          <Trans>Open notification center</Trans>
        </span>
        <ExternalLink className="h-3 w-3" />
      </Link>
    </PopoverMenu>
  )
}

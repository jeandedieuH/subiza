import { Plural, Trans, useLingui } from '@lingui/react/macro'
import {
  type AgentNotificationDto,
  EMAIL_DIGEST_MODE_VALUES,
  type EmailDigestMode,
  NOTIFICATION_KIND_VALUES,
  type NotificationKind
} from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { Bell, CheckCheck, Volume2 } from 'lucide-react'
import { useState } from 'react'
import { playNotificationChime } from '@/components/notifications/notification-sound'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Label } from '@/components/ui/label'
import { PageContent, PageHeader, PageShell } from '@/components/ui/page-shell'
import { Select } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  fetchNotificationPreferences,
  fetchNotifications,
  fetchVapidPublicKey,
  markAllNotificationsRead,
  markNotificationRead,
  registerPushSubscription,
  updateNotificationPreferences
} from '@/lib/api'
import { cn } from '@/lib/utils'
import { useWorkspace } from '@/lib/workspace-context'
import { toast } from '@/stores/toast-store'

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = window.atob(base64)
  const outputArray = new Uint8Array(rawData.length)
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i)
  }
  return outputArray
}

function arrayBufferToBase64Url(buffer: ArrayBuffer | null): string | null {
  if (!buffer) return null
  const bytes = new Uint8Array(buffer)
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return window.btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

export function NotificationsPage() {
  const { t } = useLingui()
  const { workspaceId } = useWorkspace()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [filterTab, setFilterTab] = useState<'all' | 'unread'>('all')
  const [isSubscribingPush, setIsSubscribingPush] = useState(false)

  const notificationsQuery = useQuery({
    queryKey: ['notifications', workspaceId, filterTab],
    queryFn: () => fetchNotifications(workspaceId ?? '', filterTab === 'unread'),
    enabled: Boolean(workspaceId)
  })

  const prefsQuery = useQuery({
    queryKey: ['notification-preferences', workspaceId],
    queryFn: () => fetchNotificationPreferences(workspaceId ?? ''),
    enabled: Boolean(workspaceId)
  })

  const markReadMutation = useMutation({
    mutationFn: (id: string) => markNotificationRead(workspaceId ?? '', id),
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
      toast.success(t`All notifications marked as read`)
    }
  })

  const updatePrefsMutation = useMutation({
    mutationFn: (patch: Parameters<typeof updateNotificationPreferences>[1]) =>
      updateNotificationPreferences(workspaceId ?? '', patch),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notification-preferences', workspaceId] })
      toast.success(t`Notification preferences updated`)
    }
  })

  async function enableBrowserPush() {
    if (!workspaceId) return
    setIsSubscribingPush(true)
    try {
      if (typeof Notification === 'undefined') {
        toast.error(t`Notifications unavailable`, t`This browser does not support notifications.`)
        return
      }
      const permission = await Notification.requestPermission()
      if (permission !== 'granted') {
        toast.warning(t`Permission denied`, t`Allow notifications in your browser settings.`)
        return
      }

      if ('serviceWorker' in navigator && 'PushManager' in window) {
        const { publicKey } = await fetchVapidPublicKey(workspaceId)
        if (publicKey) {
          const registration = await navigator.serviceWorker.ready
          const applicationServerKey = urlBase64ToUint8Array(publicKey)
          const subscription = await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: applicationServerKey.buffer as ArrayBuffer
          })
          await registerPushSubscription(workspaceId, {
            kind: 'web_push',
            endpointOrToken: subscription.endpoint,
            p256dh: arrayBufferToBase64Url(subscription.getKey('p256dh')),
            authSecret: arrayBufferToBase64Url(subscription.getKey('auth')),
            deviceName: navigator.userAgent.slice(0, 80)
          })
          toast.success(t`Web Push enabled`, t`Desktop notifications will arrive even when closed.`)
          return
        }
      }

      toast.success(
        t`Desktop alerts enabled`,
        t`Browser notifications active while workspace is open.`
      )
    } catch (error) {
      toast.error(
        t`Push setup failed`,
        error instanceof Error ? error.message : t`Unable to register push subscription`
      )
    } finally {
      setIsSubscribingPush(false)
    }
  }

  function handleOpen(item: AgentNotificationDto) {
    if (!item.readAt) markReadMutation.mutate(item.id)
    if (item.conversationId) {
      void navigate({
        to: '/inbox/$view/{-$conversationId}',
        params: { view: 'all_open', conversationId: item.conversationId }
      })
    }
  }

  const prefs = prefsQuery.data?.preferences
  const notifications = notificationsQuery.data?.notifications ?? []
  const unreadCount = notificationsQuery.data?.unreadCount ?? 0

  return (
    <PageShell>
      <PageHeader
        title={t`Notification Center`}
        description={t`Stay on top of @mentions, assignments, SLA warnings, and tool approvals.`}
        badge={
          unreadCount > 0 ? (
            <Badge pill>
              <Plural value={unreadCount} one="# unread" other="# unread" />
            </Badge>
          ) : undefined
        }
        actions={
          unreadCount > 0 ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => markAllMutation.mutate()}
            >
              <CheckCheck className="h-3.5 w-3.5" />
              <Trans>Mark all read</Trans>
            </Button>
          ) : null
        }
      />

      <PageContent maxWidth="xl">
        <div className="grid gap-5 lg:grid-cols-[1.35fr_0.65fr]">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-3">
              <div>
                <CardTitle>
                  <Trans>Activity Feed</Trans>
                </CardTitle>
                <CardDescription>
                  <Trans>Real-time alerts across your workspace.</Trans>
                </CardDescription>
              </div>
              <Tabs value={filterTab} onValueChange={(v) => setFilterTab(v as 'all' | 'unread')}>
                <TabsList>
                  <TabsTrigger value="all">
                    <Trans comment="Notification filter tab showing all notifications">All</Trans>
                  </TabsTrigger>
                  <TabsTrigger value="unread">
                    <Trans comment="Notification filter tab showing only unread notifications">
                      Unread
                    </Trans>
                  </TabsTrigger>
                </TabsList>
              </Tabs>
            </CardHeader>
            <CardContent>
              {notifications.length === 0 ? (
                <EmptyState
                  icon={<Bell className="h-4 w-4" />}
                  title={
                    filterTab === 'unread' ? t`No unread notifications` : t`No notifications yet`
                  }
                  description={t`Mentions, assignments, and SLA alerts will show up here.`}
                />
              ) : (
                <div className="divide-y divide-border/70 rounded-xl border border-border/80">
                  {notifications.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleOpen(item)}
                      className={cn(
                        'flex w-full cursor-pointer items-start justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-accent/60',
                        !item.readAt && 'bg-primary-subtle/25'
                      )}
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2">
                          <Badge pill tone={item.readAt ? 'neutral' : 'info'}>
                            {item.kind.replace('_', ' ')}
                          </Badge>
                          <span className="truncate text-xs font-semibold text-foreground">
                            {item.title}
                          </span>
                        </div>
                        {item.bodyPreview ? (
                          <p className="text-xs text-muted-foreground">{item.bodyPreview}</p>
                        ) : null}
                      </div>
                      <span className="shrink-0 font-mono type-micro text-subtle-foreground">
                        {new Date(item.createdAt).toLocaleString()}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="h-fit">
            <CardHeader>
              <CardTitle>
                <Trans>Delivery Preferences</Trans>
              </CardTitle>
              <CardDescription>
                <Trans>Configure desktop push, chimes, and email digests.</Trans>
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="font-medium text-foreground">
                    <Trans>Desktop notifications</Trans>
                  </p>
                  <p className="type-micro text-subtle-foreground">
                    <Trans>Show Web Push &amp; background tab alerts</Trans>
                  </p>
                </div>
                <Switch
                  checked={prefs?.desktopEnabled ?? true}
                  onCheckedChange={(checked) =>
                    updatePrefsMutation.mutate({ desktopEnabled: checked })
                  }
                />
              </div>

              <Button
                type="button"
                variant="secondary"
                size="xs"
                disabled={isSubscribingPush}
                onClick={() => void enableBrowserPush()}
              >
                <Bell className="h-3.5 w-3.5" />
                {isSubscribingPush ? (
                  <Trans comment="Loading state while subscribing to browser push notifications">
                    Subscribing...
                  </Trans>
                ) : (
                  <Trans>Enable browser push</Trans>
                )}
              </Button>

              <div className="flex items-center justify-between gap-2 border-t border-border/70 pt-3">
                <div>
                  <p className="font-medium text-foreground">
                    <Trans>Notification chime</Trans>
                  </p>
                  <p className="type-micro text-subtle-foreground">
                    <Trans>Play subtle audio cue on new alert</Trans>
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => playNotificationChime()}
                    title={t`Test chime`}
                  >
                    <Volume2 className="h-3.5 w-3.5" />
                  </Button>
                  <Switch
                    checked={prefs?.soundEnabled ?? true}
                    onCheckedChange={(checked) =>
                      updatePrefsMutation.mutate({ soundEnabled: checked })
                    }
                  />
                </div>
              </div>

              <div className="space-y-1.5 border-t border-border/70 pt-3">
                <Label htmlFor="digest-mode">
                  <Trans>Email alert mode</Trans>
                </Label>
                <Select
                  id="digest-mode"
                  value={prefs?.emailDigestMode ?? 'off'}
                  onChange={(e) =>
                    updatePrefsMutation.mutate({
                      emailDigestMode: e.target.value as EmailDigestMode
                    })
                  }
                >
                  {EMAIL_DIGEST_MODE_VALUES.map((mode) => (
                    <option key={mode} value={mode}>
                      {mode}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-2 border-t border-border/70 pt-3">
                <Label>
                  <Trans>Subscribed Events</Trans>
                </Label>
                <div className="space-y-1.5">
                  {NOTIFICATION_KIND_VALUES.map((kind: NotificationKind) => {
                    const enabled = (prefs?.subscribedEvents ?? []).includes(kind)
                    const switchId = `notif-event-${kind}`
                    return (
                      <div
                        key={kind}
                        className="flex items-center justify-between rounded-lg border border-border/70 bg-background/60 px-2.5 py-1.5"
                      >
                        <label
                          htmlFor={switchId}
                          className="cursor-pointer capitalize text-foreground"
                        >
                          {kind.replace('_', ' ')}
                        </label>
                        <Switch
                          id={switchId}
                          checked={enabled}
                          onCheckedChange={(checked) => {
                            const current = new Set(prefs?.subscribedEvents ?? [])
                            if (checked) current.add(kind)
                            else current.delete(kind)
                            updatePrefsMutation.mutate({ subscribedEvents: [...current] })
                          }}
                        />
                      </div>
                    )
                  })}
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </PageContent>
    </PageShell>
  )
}

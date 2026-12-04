import type { PlatformFlagsState } from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Megaphone, Save, Settings } from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PageContent, PageHeader, PageShell } from '@/components/ui/page-shell'
import { Select } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { fetchAdminSettings, saveAdminSettings } from '@/lib/admin-api'
import { toast } from '@/stores/toast-store'

export function PlatformSettingsPage() {
  const queryClient = useQueryClient()
  const settingsQuery = useQuery({
    queryKey: ['admin-settings'],
    queryFn: fetchAdminSettings
  })

  const [flags, setFlags] = useState<PlatformFlagsState>({
    signupEnabledOverride: null,
    defaultMaxOwnedWorkspaces: 3,
    maintenanceMode: false,
    announcement: null
  })
  const [bannerEnabled, setBannerEnabled] = useState(false)
  const [bannerMessage, setBannerMessage] = useState('')
  const [bannerTone, setBannerTone] = useState<'info' | 'warning' | 'destructive'>('info')

  useEffect(() => {
    const data = settingsQuery.data?.flags
    if (!data) return
    setFlags(data)
    setBannerEnabled(Boolean(data.announcement))
    setBannerMessage(data.announcement?.message ?? '')
    setBannerTone(data.announcement?.tone ?? 'info')
  }, [settingsQuery.data])

  const saveMutation = useMutation({
    mutationFn: () => {
      const nextFlags: PlatformFlagsState = {
        ...flags,
        announcement:
          bannerEnabled && bannerMessage.trim()
            ? {
                id: `ann-${Date.now()}`,
                message: bannerMessage.trim(),
                tone: bannerTone
              }
            : null
      }
      return saveAdminSettings(nextFlags)
    },
    onSuccess: async () => {
      toast.success('Platform settings saved')
      await queryClient.invalidateQueries({ queryKey: ['admin-settings'] })
    },
    onError: (err) => toast.error('Failed to save settings', err.message)
  })

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    saveMutation.mutate()
  }

  return (
    <PageShell>
      <PageHeader
        title="Global Settings & Banners"
        description="Control self-serve sign-ups, workspace quotas, maintenance flags, and fleet-wide announcement banners."
        badge={<Badge pill>Cloud Control</Badge>}
      />

      <PageContent maxWidth="lg">
        <form onSubmit={handleSubmit} className="space-y-5">
          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <Settings className="h-4 w-4 text-primary-text" />
                <CardTitle>Signup &amp; Fleet Flags</CardTitle>
              </div>
              <CardDescription>
                Overrides runtime registration behavior in Cloud mode without restarting servers.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <Label>Public Signup Policy (Cloud)</Label>
                  <Select
                    value={
                      flags.signupEnabledOverride === null
                        ? 'default'
                        : flags.signupEnabledOverride
                          ? 'enabled'
                          : 'disabled'
                    }
                    onChange={(e) =>
                      setFlags({
                        ...flags,
                        signupEnabledOverride:
                          e.target.value === 'default' ? null : e.target.value === 'enabled'
                      })
                    }
                  >
                    <option value="default">Default (follow deployment mode)</option>
                    <option value="enabled">Force Enable Self-Serve Signup</option>
                    <option value="disabled">Pause Public Signup (Waitlist / Invite Only)</option>
                  </Select>
                </div>
                <div>
                  <Label>Default Max Owned Workspaces</Label>
                  <Input
                    type="number"
                    min={1}
                    max={100}
                    value={flags.defaultMaxOwnedWorkspaces}
                    onChange={(e) =>
                      setFlags({ ...flags, defaultMaxOwnedWorkspaces: Number(e.target.value) })
                    }
                  />
                </div>
              </div>

              <div className="flex items-center justify-between rounded-xl border border-border/80 bg-background/60 px-4 py-3">
                <div>
                  <p className="text-xs font-medium text-foreground">Maintenance Mode Banner</p>
                  <p className="type-caption text-muted-foreground">
                    Signals scheduled maintenance status on `/api/v1/instance`.
                  </p>
                </div>
                <Switch
                  checked={flags.maintenanceMode}
                  onCheckedChange={(checked) => setFlags({ ...flags, maintenanceMode: checked })}
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Megaphone className="h-4 w-4 text-primary-text" />
                  <CardTitle>Platform Announcement Banner</CardTitle>
                </div>
                <Switch checked={bannerEnabled} onCheckedChange={setBannerEnabled} />
              </div>
              <CardDescription>
                Displayed as a dismissible banner inside the Subiza Platform app for all users.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-[1fr_180px]">
                <div>
                  <Label>Banner Message</Label>
                  <Input
                    value={bannerMessage}
                    onChange={(e) => setBannerMessage(e.target.value)}
                    placeholder="Scheduled database maintenance tonight at 02:00 UTC..."
                    disabled={!bannerEnabled}
                  />
                </div>
                <div>
                  <Label>Severity Tone</Label>
                  <Select
                    value={bannerTone}
                    onChange={(e) =>
                      setBannerTone(e.target.value as 'info' | 'warning' | 'destructive')
                    }
                    disabled={!bannerEnabled}
                  >
                    <option value="info">info</option>
                    <option value="warning">warning</option>
                    <option value="destructive">destructive</option>
                  </Select>
                </div>
              </div>
            </CardContent>
          </Card>

          <Button type="submit" disabled={saveMutation.isPending}>
            <Save className="h-3.5 w-3.5" />
            {saveMutation.isPending ? 'Saving...' : 'Save Global Settings'}
          </Button>
        </form>
      </PageContent>
    </PageShell>
  )
}

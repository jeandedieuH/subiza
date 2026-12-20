import { Trans, useLingui } from '@lingui/react/macro'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Globe2 } from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { buildApiUrl, fetchWorkspaceDetail, updateWorkspace } from '@/lib/api'
import { useWorkspaceEntitlements } from '@/lib/use-entitlements'
import { toast } from '@/stores/toast-store'

export function HelpCenterDomainCard({ workspaceId }: { workspaceId: string | null }) {
  const { t } = useLingui()
  const queryClient = useQueryClient()
  const { hasFeature } = useWorkspaceEntitlements(workspaceId)
  const canCustomDomain = hasFeature('customHelpCenterDomain')
  const [domain, setDomain] = useState('')
  const [didHydrate, setDidHydrate] = useState(false)
  const enabled = Boolean(workspaceId)

  const detailQuery = useQuery({
    queryKey: ['workspace-detail', workspaceId],
    queryFn: () => fetchWorkspaceDetail(workspaceId ?? ''),
    enabled
  })

  useEffect(() => {
    const current = detailQuery.data?.workspace.customDomain
    if (didHydrate || current === undefined) return
    setDomain(current ?? '')
    setDidHydrate(true)
  }, [detailQuery.data?.workspace.customDomain, didHydrate])

  const saveMutation = useMutation({
    mutationFn: () =>
      updateWorkspace({
        workspaceId: workspaceId ?? '',
        data: { customDomain: domain.trim() ? domain.trim().toLowerCase() : null }
      }),
    onSuccess: async () => {
      toast.success(t`Help Center domain updated`)
      await queryClient.invalidateQueries({ queryKey: ['workspace-detail', workspaceId] })
    },
    onError: (err) => toast.error(t`Failed to update domain`, err.message)
  })

  const verifyMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(
        buildApiUrl(`/api/v1/workspaces/${workspaceId}/custom-domain/verify`),
        { method: 'POST', credentials: 'include' }
      )
      const body = (await res.json().catch(() => ({}))) as {
        verified?: boolean
        message?: string
        error?: string
      }
      if (!res.ok) throw new Error(body.error ?? t`DNS verification failed`)
      return body
    },
    onSuccess: (result) => {
      if (result.verified) toast.success(t`Domain verified`, result.message ?? '')
      else toast.warning(t`DNS not verified yet`, result.message ?? '')
    },
    onError: (err) => toast.error(t`DNS verification failed`, err.message)
  })

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    saveMutation.mutate()
  }

  const currentDomain = detailQuery.data?.workspace.customDomain ?? null

  return (
    <Card className="h-fit">
      <CardHeader>
        <CardTitle>
          <Trans>Help Center Domain</Trans>
        </CardTitle>
        <CardDescription>
          <Trans>
            Point DNS at your Caddy ingress, then register the hostname for automatic on-demand TLS.
          </Trans>
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <form className="space-y-3" onSubmit={handleSubmit}>
          <div>
            <div className="mb-1 flex items-center gap-2">
              <Label htmlFor="help-center-domain" className="mb-0">
                <Trans>Custom domain</Trans>
              </Label>
              {!canCustomDomain ? <Badge tone="neutral">Growth+</Badge> : null}
            </div>
            <Input
              id="help-center-domain"
              disabled={!canCustomDomain}
              value={domain}
              onChange={(event) => setDomain(event.target.value)}
              placeholder="help.example.com"
            />
          </div>
          {saveMutation.error ? (
            <p className="text-xs text-destructive">{saveMutation.error.message}</p>
          ) : null}
          {detailQuery.error ? (
            <p className="text-xs text-destructive">{detailQuery.error.message}</p>
          ) : null}
          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              type="submit"
              disabled={
                !enabled || !canCustomDomain || saveMutation.isPending || detailQuery.isLoading
              }
            >
              <Globe2 className="h-3.5 w-3.5" />
              {saveMutation.isPending ? (
                <Trans comment="Submit button while saving custom domain">Saving...</Trans>
              ) : (
                <Trans>Save Domain</Trans>
              )}
            </Button>
            {currentDomain && canCustomDomain ? (
              <Button
                type="button"
                variant="outline"
                disabled={verifyMutation.isPending}
                onClick={() => verifyMutation.mutate()}
              >
                <Trans>Verify DNS</Trans>
              </Button>
            ) : null}
            {currentDomain ? (
              <Badge dot pill tone="success">
                {currentDomain}
              </Badge>
            ) : (
              <Badge pill>
                <Trans>No domain configured</Trans>
              </Badge>
            )}
          </div>
        </form>
        <div className="rounded-xl border border-border/70 bg-background/60 p-3 type-caption leading-relaxed text-muted-foreground">
          <Trans>
            Create a CNAME or A record pointing this hostname to the host running the optional{' '}
            <code className="font-mono text-foreground/90">tls</code> Compose profile.
          </Trans>
        </div>
      </CardContent>
    </Card>
  )
}

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Globe2 } from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { fetchWorkspaceDetail, updateWorkspace } from '@/lib/api'
import { toast } from '@/stores/toast-store'

export function HelpCenterDomainCard({ workspaceId }: { workspaceId: string | null }) {
  const queryClient = useQueryClient()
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
      toast.success('Help Center domain updated')
      await queryClient.invalidateQueries({ queryKey: ['workspace-detail', workspaceId] })
    },
    onError: (err) => toast.error('Failed to update domain', err.message)
  })

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    saveMutation.mutate()
  }

  const currentDomain = detailQuery.data?.workspace.customDomain ?? null

  return (
    <Card className="h-fit">
      <CardHeader>
        <CardTitle>Help Center Domain</CardTitle>
        <CardDescription>
          Point DNS at your Caddy ingress, then register the hostname for automatic on-demand TLS.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <form className="space-y-3" onSubmit={handleSubmit}>
          <div>
            <Label htmlFor="help-center-domain">Custom domain</Label>
            <Input
              id="help-center-domain"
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
              disabled={!enabled || saveMutation.isPending || detailQuery.isLoading}
            >
              <Globe2 className="h-3.5 w-3.5" />
              {saveMutation.isPending ? 'Saving...' : 'Save Domain'}
            </Button>
            {currentDomain ? (
              <Badge dot pill tone="success">
                {currentDomain}
              </Badge>
            ) : (
              <Badge pill>No domain configured</Badge>
            )}
          </div>
        </form>
        <div className="rounded-xl border border-border/70 bg-background/60 p-3 type-caption leading-relaxed text-muted-foreground">
          Create a CNAME or A record pointing this hostname to the host running the optional{' '}
          <code className="font-mono text-foreground/90">tls</code> Compose profile.
        </div>
      </CardContent>
    </Card>
  )
}
